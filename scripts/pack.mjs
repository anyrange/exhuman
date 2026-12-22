// Stage only reviewed source files and the built web UI. Never copy a working tree wholesale.
import {execFileSync} from 'node:child_process'
import {cpSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const pkg = 'packages/npm'
const dist = join(pkg, 'dist')
rmSync(dist, {recursive: true, force: true})
const sources = [
  'apps/server/bin/exh.mjs',
  'apps/server/src',
  'packages/contracts/src',
  'packages/engine/src',
  'packages/engine/public',
  'packages/engine/index.html',
  'packages/engine/shipped',
  'packages/engine/vite.engine.js',
  'packages/engine/package.json',
  'packages/setup',
  'packages/npm/package.json',
  'pnpm-lock.yaml',
  'skills/exhuman',
]
const files = execFileSync('git', ['ls-files', '-z', '--', ...sources], {encoding: 'utf8'})
  .split('\0')
  .filter(Boolean)
for (const file of files) {
  const target = join(dist, file)
  if ((file.startsWith('apps/server/') || file.startsWith('packages/contracts/')) && /\.(ts|mjs)$/.test(file)) {
    // Node cannot strip TypeScript under node_modules. Keep module boundaries and page functions intact.
    const source = readFileSync(file, 'utf8')
    const js = file.endsWith('.ts') ? stripTypeScriptTypes(source) : source
    mkdirSync(dirname(target), {recursive: true})
    writeFileSync(
      target.replace(/\.ts$/, '.js'),
      js.replace(/(['"]\.{1,2}\/[^'"\n]+)\.ts(['"])/g, '$1.js$2').replaceAll("'@exhuman/contracts'", "'#contracts'"),
      {mode: file.endsWith('.mjs') ? 0o755 : 0o644},
    )
  } else cpSync(file, target)
}
cpSync('apps/web/dist', join(dist, 'apps/web/dist'), {recursive: true})
for (const file of ['LICENSE', 'NOTICE', 'LICENSES.md']) cpSync(file, join(pkg, file))
