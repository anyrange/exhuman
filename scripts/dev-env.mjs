// Isolate this checkout's exh state: `vp run dev:env`, then `source .exh-home/env`.
// (`eval "$(node scripts/dev-env.mjs --print)"` does the same without the file.)
//
// EXH_HOME=<checkout>/.exh-home keeps sessions, renders, exports, daemon.json and
// the daemon log inside this checkout (git-ignored). The daemon then asks the OS for
// free ports and records them in daemon.json, so worktrees never collide with each
// other or with the default daemon on 5880/5890. EXH_ASSETS_DIR points at the
// character assets you already installed with `exh setup`. The daemon only reads them,
// but `exh setup` writes there, so running it in this environment changes the assets
// every checkout shares.
import {existsSync, mkdirSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const home = join(root, '.exh-home')
const assets = resolve(process.env.EXH_ASSETS_DIR || join(homedir(), '.exhuman', 'assets'))
const quote = value => `'${value.replaceAll("'", `'\\''`)}'`

const lines = [`export EXH_HOME=${quote(home)}`]
if (existsSync(join(assets, 'packages'))) lines.push(`export EXH_ASSETS_DIR=${quote(assets)}`)
else lines.push(`# No installed assets at ${assets}: run \`exh setup\` with this EXH_HOME, or set EXH_ASSETS_DIR.`)
const text = lines.join('\n') + '\n'

if (process.argv.includes('--print')) {
  process.stdout.write(text)
} else {
  mkdirSync(home, {recursive: true, mode: 0o700})
  writeFileSync(join(home, 'env'), text, {mode: 0o600})
  process.stdout.write(`${text}\nWrote ${join(home, 'env')}. Load it with:\n  source .exh-home/env\n`)
}
