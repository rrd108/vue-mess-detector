#!/bin/bash

RED='\e[1;41m'
GREEN='\e[1;42m'
NC='\033[0m' # No Color

# Check if jq is installed
if ! command -v jq &> /dev/null
then
    echo "jq could not be found, please install it to continue"
    exit
fi

# Load NPM_TOKEN (npm automation token, no OTP needed) from .env
if [ -f .env ]; then
  set -a; . ./.env; set +a
fi
if [ -z "$NPM_TOKEN" ]; then
  echo "NPM_TOKEN is not set. Add NPM_TOKEN=<npm automation token> to the .env file."
  exit 1
fi
NPM_REGISTRY="https://registry.npmjs.org/"
if ! npm whoami --registry "$NPM_REGISTRY" "--//registry.npmjs.org/:_authToken=$NPM_TOKEN" > /dev/null; then
  echo "npm authentication with NPM_TOKEN failed"
  exit 1
fi

# Decide the version type from conventional commits since the last tag:
# breaking change or feat -> minor, anything else -> patch.
# An explicit "patch" or "minor" argument overrides the detection.
last_tag=$(git describe --tags --abbrev=0)
if [ -n "$1" ]; then
  VERSION_TYPE="$1"
  if [ "$VERSION_TYPE" != "patch" ] && [ "$VERSION_TYPE" != "minor" ]; then
    echo "Invalid version type: $1 (use 'patch' or 'minor', or omit to detect from commits)"
    exit 1
  fi
else
  commits=$(git log "${last_tag}..HEAD" --pretty="%s%n%b")
  if echo "$commits" | grep -qE '^[a-z]+(\([^)]*\))?!:|^BREAKING[ -]CHANGE' \
    || echo "$commits" | grep -qE '^feat(\([^)]*\))?:'; then
    VERSION_TYPE="minor"
  else
    VERSION_TYPE="patch"
  fi
fi
echo "👉 Release type: $VERSION_TYPE (commits since $last_tag)"

echo $'\n' "Running Frontend Tests" $'\n'
yarn test
if [ $? -eq 0 ]; then
  echo -e $'\n' "${GREEN} \u2714 All frontend tests passed ${NC}" $'\n'
  PREV_STEP=1
else
  echo -e $'\n' "${RED} \u2a2f Some frontend tests failed ${NC}" $'\n'
  PREV_STEP=0
fi

if [ $PREV_STEP -eq 1 ];then
  echo $'\n' "Check docs for missing rules" $'\n'
  yarn docs:missing
fi

if [ $PREV_STEP -eq 1 ];then
  echo $'\n' "Check rules for missing parts" $'\n'
  yarn rules:missing
fi

if [ $PREV_STEP -eq 1 ];then
  echo $'\n' "Run linter" $'\n'
  yarn lint
fi

if [ $PREV_STEP -eq 1 ];then
  echo $'\n' "Run build to generate dist files" $'\n'
  yarn build
fi

if [ $PREV_STEP -eq 1 ];then
  # Run git status and capture the output
  git_status=$(git status --porcelain)

  # Check if the repository is clean
  if [ -z "$git_status" ]; then
    # Collect release notes from commits since the last release
    release_notes=$(git log "${last_tag}..HEAD" --pretty="%s" | awk -v prefix="* " '/^(feat|fix|docs|test|chore|refactor|style)/{print prefix $0}')

    echo "👉 Publishing the new version to npmjs.com"
    # npm version bumps package.json, commits and tags; publish uses the token, so no OTP prompt
    if ! npm version "$VERSION_TYPE" || ! npm publish --registry "$NPM_REGISTRY" "--//registry.npmjs.org/:_authToken=$NPM_TOKEN"; then
      echo -e $'\n' "${RED} \u2a2f Publishing to npm failed. ${NC} Nothing was pushed to git or GitHub." $'\n'
      exit 1
    fi

    # Capture the new version number
    new_version=$(node -p "require('./package.json').version")
    
    # Update the version field in jsr.json
    jq ".version = \"$new_version\"" jsr.json > tmp.json && mv tmp.json jsr.json

    echo "👉 jsr.json updated with the new version: $new_version"
    # Commit the changes to Git
    git add jsr.json package.json
    git commit -m "Bump version to $new_version"

    echo "👉 Pushing new version to git: $new_version"
    git push vue-mess-detector main
    git push vue-mess-detector "v$new_version"

    echo "👉 Creating a new release on GitHub"
    gh release create "v$new_version" --notes "$release_notes"

  else
    echo -e $'\n' "${RED} \u2a2f Repository is not clean. ${NC} Please commit or stash your changes before running this script." $'\n'
    exit 1
  fi
fi