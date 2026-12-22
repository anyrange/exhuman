// Integration tests never touch a daemon that was already running, whatever the shell exports:
// each test file gets its own temporary EXH_HOME on free ports, reads the installed assets, and
// its daemon is stopped and the home removed afterwards. So a stale daemon, with older code or
// someone's sessions, is never what gets tested.
import {execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll} from 'vite-plus/test'
import {assetsDir} from '../../src/paths.ts'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))

// The assets the caller would use: $EXH_ASSETS_DIR, else those of the caller's own home.
const assets = resolve(assetsDir())
if (existsSync(assets)) process.env.EXH_ASSETS_DIR = assets
const home = mkdtempSync(join(tmpdir(), 'exh-itest-home-'))
process.env.EXH_HOME = home
for (const name of ['EXH_PORT', 'EXH_ENGINE_PORT', 'EXH_SESSION']) delete process.env[name]

afterAll(async () => {
  const pid = daemonPid(home)
  try {
    execFileSync(process.execPath, [bin, 'daemon.stop'], {stdio: 'ignore', env: process.env})
  } catch {
    // No daemon was started in this home.
  }
  for (let i = 0; pid && alive(pid) && i < 100; i++) await new Promise(r => setTimeout(r, 100))
  rmSync(home, {recursive: true, force: true})
})

function daemonPid(dir: string): number | undefined {
  try {
    return (JSON.parse(readFileSync(join(dir, 'daemon.json'), 'utf8')) as {pid?: number}).pid
  } catch {
    return undefined
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
