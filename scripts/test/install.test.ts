// install.sh's checks, without the network: each case stops before it would clone.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll, test, vi} from 'vite-plus/test'

// Each test starts a shell and several processes, slow on a busy machine.
vi.setConfig({testTimeout: 60_000})

const script = fileURLToPath(new URL('../../install.sh', import.meta.url))
const temp = mkdtempSync(join(tmpdir(), 'exh-install-'))
afterAll(() => rmSync(temp, {recursive: true, force: true}))

/** Runs install.sh with a fake `node` that reports `version`, and only the system folders on PATH. */
function install(version: string, env: Record<string, string> = {}) {
  const bin = mkdtempSync(join(temp, 'bin-'))
  writeFileSync(join(bin, 'node'), `#!/bin/sh\necho ${version}\n`)
  chmodSync(join(bin, 'node'), 0o755)
  const result = spawnSync('sh', [script], {
    encoding: 'utf8',
    env: {
      HOME: temp,
      PATH: `${bin}:/usr/bin:/bin`,
      EXH_INSTALL_REPO: join(temp, 'no-such-repo'),
      EXH_INSTALL_DIR: join(temp, 'share', 'exhuman'),
      EXH_BIN_DIR: join(temp, 'local-bin'),
      ...env,
    },
  })
  return {code: result.status, output: result.stdout + result.stderr}
}

test('install.sh refuses a Node.js older than 22.18 and names the version', () => {
  for (const version of ['20.11.1', '22.17.0']) {
    const {code, output} = install(version)
    assert.equal(code, 1)
    assert.match(
      output,
      new RegExp(`Node\\.js ${version.replaceAll('.', '\\.')} is too old\\. exhuman needs 22\\.18 or later`),
    )
  }
})

test('install.sh accepts Node.js 22.18 and goes on to clone', () => {
  const {output} = install('22.18.0')
  assert.doesNotMatch(output, /too old/)
  assert.match(output, /Cloning .*no-such-repo/)
})

test('install.sh does not touch a folder that is not a Git checkout', () => {
  const dir = join(temp, 'occupied')
  mkdirSync(dir, {recursive: true})
  const {code, output} = install('24.20.0', {EXH_INSTALL_DIR: dir})
  assert.equal(code, 1)
  assert.match(output, /exists and is not a Git checkout/)
})
