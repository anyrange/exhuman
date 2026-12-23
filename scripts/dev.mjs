// `vp run dev`: this checkout's own state (dev-env.mjs), its daemon, and the web UI with live reload on it.
import {spawn, spawnSync} from 'node:child_process'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const step = (command, args, env = process.env) => {
  const {status, error} = spawnSync(command, args, {cwd: root, env, stdio: ['ignore', 'ignore', 'inherit']})
  if (error) throw error
  if (status !== 0) process.exit(status ?? 1)
}

step(process.execPath, [join(root, 'scripts/dev-env.mjs')])
const env = {
  ...process.env,
  EXH_HOME: join(root, '.exh-home'),
  EXH_ASSETS_DIR: process.env.EXH_ASSETS_DIR || join(homedir(), '.exhuman', 'assets'),
}
// Any command starts the daemon when it is not running.
step(process.execPath, [join(root, 'apps/server/bin/exh.mjs'), 'session.list'], env)

const web = spawn('vp', ['run', '--filter', '@exhuman/web', 'dev:daemon'], {cwd: root, env, stdio: 'inherit'})
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => web.kill(signal))
web.on('error', error => {
  throw error
})
web.on('exit', code => process.exit(code ?? 0))
