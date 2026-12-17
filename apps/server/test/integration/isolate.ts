// Integration tests never touch the default ~/.exhuman daemon or its sessions.
// Without an explicit EXH_HOME each test file gets a temporary home that reads
// the installed assets, and its daemon is stopped and the home removed afterwards.
import {execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {homedir, tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll} from 'vite-plus/test'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))

if (!process.env.EXH_HOME) {
  const home = mkdtempSync(join(tmpdir(), 'exh-itest-home-'))
  process.env.EXH_HOME = home
  const installed = join(homedir(), '.exhuman', 'assets')
  if (!process.env.EXH_ASSETS_DIR && existsSync(installed)) process.env.EXH_ASSETS_DIR = installed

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
}

function daemonPid(home: string): number | undefined {
  try {
    return (JSON.parse(readFileSync(join(home, 'daemon.json'), 'utf8')) as {pid?: number}).pid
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
