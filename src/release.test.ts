import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { execa } from 'execa'
import { describe, expect, it } from 'vitest'

const repoRoot = process.cwd()

const writeExecutable = async (filePath: string, content: string) => {
  await fs.writeFile(filePath, content, 'utf8')
  await fs.chmod(filePath, 0o755)
}

const createNodeShim = async (binDir: string, name: string, scriptBody: string) => {
  const scriptPath = path.join(binDir, `${name}.cjs`)
  await fs.writeFile(scriptPath, scriptBody, 'utf8')
  const wrapperPath = path.join(binDir, name)
  await writeExecutable(
    wrapperPath,
    `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`,
  )
}

describe('release script and workflow', () => {
  it('passes --title matching the release tag when creating a GitHub release', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vmd-release-test-'))
    const binDir = path.join(tempDir, 'bin')
    const ghLogPath = path.join(tempDir, 'gh-args.json')

    try {
      await fs.mkdir(binDir, { recursive: true })
      await fs.writeFile(
        path.join(tempDir, 'package.json'),
        `${JSON.stringify({ name: 'vue-mess-detector', version: '0.69.0' }, null, 2)}\n`,
        'utf8',
      )
      await fs.writeFile(
        path.join(tempDir, 'jsr.json'),
        `${JSON.stringify({ name: '@rrd/vue-mess-detector', version: '0.69.0' }, null, 2)}\n`,
        'utf8',
      )

      await createNodeShim(
        binDir,
        'yarn',
        `const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'publish' && args[1] === '--new-version' && args[2] === 'patch') {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  pkg.version = '0.69.1'
  fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\\n')
}
`,
      )

      await writeExecutable(
        path.join(binDir, 'git'),
        `#!/bin/sh
case "$1" in
  status)
    exit 0
    ;;
  describe)
    echo "v0.69.0"
    exit 0
    ;;
  log)
    echo "fix: sample commit"
    exit 0
    ;;
  *)
    exit 0
    ;;
esac
`,
      )

      await createNodeShim(
        binDir,
        'jq',
        `const fs = require('node:fs')
const [expr, file] = process.argv.slice(2)
const match = expr.match(/^\\.version\\s*=\\s*"([^"]+)"$/)
if (!match) {
  console.error('Unsupported jq expression:', expr)
  process.exit(1)
}
const data = JSON.parse(fs.readFileSync(file, 'utf8'))
data.version = match[1]
process.stdout.write(JSON.stringify(data, null, 2) + '\\n')
`,
      )

      await createNodeShim(
        binDir,
        'gh',
        `const fs = require('node:fs')
fs.writeFileSync(${JSON.stringify(ghLogPath)}, JSON.stringify(process.argv.slice(2)))
`,
      )

      const releaseScriptPath = path.join(repoRoot, 'release.sh')
      const result = await execa('bash', [releaseScriptPath, 'patch'], {
        cwd: tempDir,
        env: {
          ...process.env,
          PATH: `${binDir}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}`,
        },
      })

      expect(result.exitCode).toBe(0)

      const ghArgs = JSON.parse(await fs.readFile(ghLogPath, 'utf8'))
      expect(ghArgs).toEqual([
        'release',
        'create',
        'v0.69.1',
        '--title',
        'v0.69.1',
        '--notes',
        '* fix: sample commit',
      ])

      const updatedJsr = JSON.parse(await fs.readFile(path.join(tempDir, 'jsr.json'), 'utf8'))
      expect(updatedJsr.version).toBe('0.69.1')
    }
    finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('backfills missing release title from tag_name in the Discord workflow', async () => {
    const workflowPath = path.join(repoRoot, '.github/workflows/github-releases-to-discord.yml')
    const workflow = await fs.readFile(workflowPath, 'utf8')

    const fallbackIndex = workflow.indexOf('Fallback release title to tag name when missing')
    const discordStepIndex = workflow.indexOf('SethCohen/github-releases-to-discord')
    expect(fallbackIndex).toBeGreaterThan(-1)
    expect(discordStepIndex).toBeGreaterThan(fallbackIndex)

    expect(workflow).toContain('if: github.event.release.name == null || github.event.release.name == \'\'')
    expect(workflow).toContain('"$GITHUB_EVENT_PATH"')

    const jqMatch = workflow.match(/jq '([^']+)' "\$GITHUB_EVENT_PATH"/)
    expect(jqMatch).not.toBeNull()
    const jqFilter = jqMatch![1]
    expect(jqFilter).toContain('.release.name = .release.tag_name')

    let hasJq = false
    try {
      const versionCheck = await execa('jq', ['--version'])
      hasJq = versionCheck.exitCode === 0
    }
    catch {
      hasJq = false
    }

    if (hasJq) {
      const cases = [
        { inputName: null, expectedName: 'v0.69.1' },
        { inputName: '', expectedName: 'v0.69.1' },
        { inputName: 'Custom Title', expectedName: 'Custom Title' },
      ]

      for (const { inputName, expectedName } of cases) {
        const payload = {
          release: {
            tag_name: 'v0.69.1',
            name: inputName,
          },
        }
        const { stdout } = await execa('jq', [jqFilter], {
          input: JSON.stringify(payload),
        })
        const updated = JSON.parse(stdout)
        expect(updated.release.name).toBe(expectedName)
      }
    }
  })
})
