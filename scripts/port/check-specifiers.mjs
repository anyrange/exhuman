#!/usr/bin/env node
// Every relative module specifier in the engine and in the code that imports it must name a
// file that exists. The equivalence checker compares specifiers as module ids without their
// extension (so `./x.js` and `./x.ts` are the same module to it); this check closes that gap:
// Node's type stripping does not map `.js` to `.ts`, so a specifier left behind is a runtime
// failure.
//
//   node scripts/port/check-specifiers.mjs [--json]
//
// Specifiers without an extension (Vite resolves those, Node does not) are allowed only where
// they already were: JSX and TSX files, which only Vite loads. `new URL(x, import.meta.url)`
// may also name a folder.
import {execFileSync} from 'node:child_process'
import {existsSync, statSync} from 'node:fs'
import {dirname, join, posix, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {CODE, scan} from './specifiers.mjs'

// EXH_PORT_ROOT points the check at another checkout (the tests use a scratch repository).
const root = process.env.EXH_PORT_ROOT
  ? resolve(process.env.EXH_PORT_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCOPE = ['packages/engine/', 'packages/setup/', 'apps/', 'scripts/', 'bench/']
const SKIP = [/(^|\/)node_modules\//, /^packages\/engine\/public\/hair-solver\//, /^scripts\/test\/fixtures\//]
/** Root-absolute URLs served by the engine's Vite dev server (its root is packages/engine). */
const SERVED = {'/src/': 'packages/engine/src/'}
const VITE_EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json']

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\0')
  .filter(path => path && SCOPE.some(prefix => path.startsWith(prefix)) && !SKIP.some(re => re.test(path)))
  .filter(path => (CODE.test(path) || path.endsWith('.html')) && existsSync(join(root, path)))

const isFile = path => existsSync(path) && statSync(path).isFile()
const problems = []
let checked = 0
for (const file of files) {
  let found
  try {
    found = scan(join(root, file))
  } catch (error) {
    problems.push(`${file}: cannot parse: ${error.message.split('\n')[0]}`)
    continue
  }
  const viteOnly = /\.[jt]sx$/.test(file)
  for (const {value, kind} of found.specifiers) {
    const path = value.split('?')[0]
    let to
    if (path.startsWith('./') || path.startsWith('../')) to = posix.join(posix.dirname(file), path)
    else if (path.startsWith('/') && kind === 'script') to = posix.join(posix.dirname(file), '.' + path)
    else if (path.startsWith('/'))
      to = Object.entries(SERVED)
        .filter(([prefix]) => path.startsWith(prefix))
        .map(([prefix, dir]) => dir + path.slice(prefix.length))[0]
    if (!to) continue
    checked++
    const abs = join(root, to)
    if (isFile(abs)) continue
    // new URL('../', import.meta.url) names folders too, some of them made later (caches).
    if (kind === 'url' && (existsSync(abs) || !posix.extname(to))) continue
    if (viteOnly && VITE_EXTENSIONS.some(ext => isFile(abs + ext))) continue
    problems.push(`${file}: ${kind} specifier ${JSON.stringify(value)} names no file (${to})`)
  }
}
if (process.argv.includes('--json')) console.log(JSON.stringify({files: files.length, checked, problems}, null, 1))
for (const problem of problems) console.error(problem)
if (problems.length) {
  console.error(
    `specifiers: FAIL, ${problems.length} of ${checked} relative specifiers in ${files.length} files name no file`,
  )
  process.exitCode = 1
} else console.log(`specifiers: PASS, ${checked} relative specifiers in ${files.length} files all name a file`)
