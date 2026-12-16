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

# Load NPM_TOKEN (npm granular access token) from .env
if [ -f .env ]; then
  set -a; . ./.env; set +a
fi
if [ -z "$NPM_TOKEN" ]; then
  echo "NPM_TOKEN is not set. Add NPM_TOKEN=<npm granular access token> to the .env file."
  exit 1
fi
NPM_REGISTRY="https://registry.npmjs.org/"
NPM_AUTH=(--registry "$NPM_REGISTRY" "--//registry.npmjs.org/:_authToken=$NPM_TOKEN")
if ! npm whoami "${NPM_AUTH[@]}" > /dev/null; then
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

# Run one pre-release check; stop the whole release if it fails.
run_step() {
  local title="$1"
  shift
  echo $'\n' "$title" $'\n'
  if ! "$@"; then
    echo -e $'\n' "${RED} \u2a2f $title failed. ${NC} Nothing was published." $'\n'
    exit 1
  fi
}

run_step "Running Frontend Tests" yarn test
echo -e $'\n' "${GREEN} \u2714 All frontend tests passed ${NC}" $'\n'
run_step "Check docs for missing rules" yarn docs:missing
run_step "Check rules for missing parts" yarn rules:missing
run_step "Run linter" yarn lint
run_step "Run build to generate dist files" yarn build

# The release needs a clean working tree
if [ -n "$(git status --porcelain)" ]; then
  echo -e $'\n' "${RED} \u2a2f Repository is not clean. ${NC} Please commit or stash your changes before running this script." $'\n'
  exit 1
fi

# Collect release notes from commits since the last release
release_notes=$(git log "${last_tag}..HEAD" --pretty="%s" | awk -v prefix="* " '/^(feat|fix|docs|test|chore|refactor|style)/{print prefix $0}')

echo "👉 Publishing the new version to npmjs.com"
# npm version bumps package.json, commits and tags.
# npm requires staged publishing: the token stages the package without 2FA,
# then `npm stage approve` asks the maintainer for 2FA and makes it public.
start_commit=$(git rev-parse HEAD)
if ! npm version "$VERSION_TYPE"; then
  echo -e $'\n' "${RED} \u2a2f npm version failed. ${NC} Nothing was published." $'\n'
  exit 1
fi
new_version=$(node -p "require('./package.json').version")

# Undo the local version commit and tag so the next run bumps from the same version
rollback_version() {
  git tag -d "v$new_version"
  git reset --hard "$start_commit"
}

package_name=$(node -p "require('./package.json').name")

# Print "<id> <status> <shasum>" of the staged package for this version, if there is one
staged_item() {
  npm stage list "$package_name" --json "${NPM_AUTH[@]}" \
    | node -e 'let s = ""; process.stdin.on("data", d => s += d).on("end", () => { const i = JSON.parse(s).find(i => i.version === process.argv[1]); if (i) console.log(i.id, i.status, i.shasum) })' "$new_version"
}

stage_fail() {
  rollback_version
  echo -e $'\n' "${RED} \u2a2f $1 ${NC} The local v$new_version commit and tag were removed; nothing was pushed to git or GitHub." $'\n'
  [ -n "$2" ] && echo "$2"
  exit 1
}

read -r stage_id stage_status stage_shasum <<< "$(staged_item)"
if [ -n "$stage_id" ]; then
  # A previous run already staged this version: reuse it only if it holds exactly this tarball
  local_shasum=$(npm pack --dry-run --json 2>/dev/null | node -e 'let s = ""; process.stdin.on("data", d => s += d).on("end", () => console.log(JSON.parse(s)[0].shasum))')
  if [ "$local_shasum" != "$stage_shasum" ]; then
    stage_fail "v$new_version is already staged on npm with different contents." "Discard it with 'npm stage reject $stage_id', then run this script again."
  fi
  echo "👉 Reusing the already staged v$new_version ($stage_id)"
else
  if ! npm stage publish "${NPM_AUTH[@]}"; then
    stage_fail "Staging the package on npm failed."
  fi
  read -r stage_id stage_status stage_shasum <<< "$(staged_item)"
  [ -z "$stage_id" ] && stage_fail "Could not find the staged v$new_version on npm." "Run 'npm stage list $package_name' to check it."
fi

# npm runs an automated review on staged packages; it can only be approved after that
waited=0
while [ "$stage_status" = "validating" ]; do
  if [ $waited -ge 1200 ]; then
    stage_fail "npm is still reviewing the staged v$new_version after 20 minutes." "Run this script again later: it will reuse the staged package."
  fi
  echo "⏳ npm is reviewing the staged package, waiting..."
  sleep 20
  waited=$((waited + 20))
  read -r stage_id stage_status stage_shasum <<< "$(staged_item)"
done

echo "👉 Approve the staged v$new_version on npm (asks for 2FA)"
if ! npm stage approve "$stage_id" "${NPM_AUTH[@]}"; then
  stage_fail "v$new_version is staged on npm but not approved." "Run this script again to retry the approval: it will reuse the staged package."
fi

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
