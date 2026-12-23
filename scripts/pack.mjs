// Stage only reviewed source files and the built engine page and web UI. Never copy a working tree wholesale.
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
  'packages/engine/public',
  'packages/engine/package.json',
  'packages/setup',
  'packages/npm/package.json',
  'skills/exhuman',
]

/** The engine modules `packages/setup` runs in Node, with everything they import. */
const nodeModules = new Set()
function addNodeModule(file) {
  if (nodeModules.has(file)) return
  nodeModules.add(file)
  for (const [, path] of readFileSync(file, 'utf8').matchAll(
    /^(?:import|export) (?!type )[^'"]*['"](\.[^'"]+\.ts)['"]/gm,
  ))
    addNodeModule(join(dirname(file), path))
}
/** Node cannot strip types under node_modules, so these files import and ship as JavaScript. */
const toJs = source => source.replace(/(['"]\.{1,2}\/[^'"\n]+)\.ts(['"])/g, '$1.js$2')

const files = execFileSync('git', ['ls-files', '-z', '--', ...sources], {encoding: 'utf8'})
  .split('\0')
  .filter(Boolean)
for (const file of files) {
  if (/^packages\/setup\/(test\/|tsconfig|vite\.config)/.test(file)) continue
  const target = join(dist, file)
  if ((file.startsWith('apps/server/') || file.startsWith('packages/contracts/')) && /\.(ts|mjs)$/.test(file)) {
    // Keep module boundaries and page functions intact.
    const source = readFileSync(file, 'utf8')
    const js = file.endsWith('.ts') ? stripTypeScriptTypes(source) : source
    mkdirSync(dirname(target), {recursive: true})
    writeFileSync(
      target.replace(/\.ts$/, '.js'),
      toJs(js).replace(/'@exhuman\/contracts(\/suggest)?'/g, "'#contracts$1'"),
      {
        mode: file.endsWith('.mjs') ? 0o755 : 0o644,
      },
    )
  } else if (file.startsWith('packages/setup/') && file.endsWith('.ts')) {
    const source = stripTypeScriptTypes(readFileSync(file, 'utf8'))
    for (const [, path] of source.matchAll(/['"]((?:\.\.\/)+engine\/src\/[^'"]+\.ts)['"]/g))
      addNodeModule(join(dirname(file), path))
    mkdirSync(dirname(target), {recursive: true})
    writeFileSync(target.replace(/\.ts$/, '.js'), toJs(source))
  } else cpSync(file, target)
}
for (const file of nodeModules) {
  const target = join(dist, file.replace(/\.ts$/, '.js'))
  mkdirSync(dirname(target), {recursive: true})
  writeFileSync(target, toJs(stripTypeScriptTypes(readFileSync(file, 'utf8'))))
}
for (const build of ['packages/engine/dist', 'apps/web/dist']) cpSync(build, join(dist, build), {recursive: true})
for (const file of ['LICENSE', 'NOTICE', 'LICENSES.md']) cpSync(file, join(pkg, file))
