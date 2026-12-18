#!/usr/bin/env node
// Every relative module specifier in the engine and in the code that imports it must name a
// file that exists. The equivalence checker compares specifiers as module ids without their
// extension (so `./x.js` and `./x.ts` are the same module to it); this check closes that gap:
// Node's type stripping does not map `.js` to `.ts`, so a specifier left behind is a runtime
// failure.
//
//   node scripts/port/check-specifiers.mjs [--json]
//
// A specifier must name the file itself wherever Node resolves it: the engine, the setup package,
// the server, the contracts, the scripts and the benchmarks. Without an extension it resolves
// only where a bundler resolves it:
// - files under a tsconfig.json whose `moduleResolution` is `Bundler` (the web apps, loaded by
//   Vite and Vitest), the way TypeScript resolves them: `.ts`, `.tsx`, `.d.ts`, `/index.ts`,
//   `/index.tsx`. The engine's tsconfig says `Bundler` for Vite too, but its tests load the
//   sources through Node, so the engine stays strict (NODE_LOADED);
// - JSX and TSX files, which only Vite loads.
// A wrong extension is an error everywhere. `new URL(x, import.meta.url)` may also name a folder.
// A root-absolute `<script src>` in an HTML file names a file in that app's root or in its
// `public/` folder, which Vite serves at `/`.
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, statSync} from 'node:fs'
import {dirname, join, posix, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {CODE, scan} from './specifiers.mjs'

// EXH_PORT_ROOT points the check at another checkout (the tests use a scratch repository).
const root = process.env.EXH_PORT_ROOT
  ? resolve(process.env.EXH_PORT_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCOPE = ['packages/engine/', 'packages/setup/', 'packages/contracts/', 'apps/', 'scripts/', 'bench/']
const SKIP = [/(^|\/)node_modules\//, /^packages\/engine\/public\/hair-solver\//, /^scripts\/test\/fixtures\//]
/** Root-absolute URLs served by the engine's Vite dev server (its root is packages/engine). */
const SERVED = {'/src/': 'packages/engine/src/'}
const VITE_EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json']
/** What TypeScript's `Bundler` resolution appends to an extensionless specifier. */
const BUNDLER_SUFFIXES = ['.ts', '.tsx', '.d.ts', '/index.ts', '/index.tsx']
/** Code Node loads even though its tsconfig says `Bundler`: the engine's tests import its sources. */
const NODE_LOADED = ['packages/engine/']

/** `moduleResolution` of a tsconfig, following `extends`; undefined when unset or unreadable. */
function moduleResolution(config, seen = new Set()) {
  if (seen.has(config) || !isFile(config)) return undefined
  seen.add(config)
  let json
  try {
    json = JSON.parse(readFileSync(config, 'utf8'))
  } catch {
    return undefined
  }
  const own = json.compilerOptions?.moduleResolution
  if (own) return String(own).toLowerCase()
  const parent = typeof json.extends === 'string' && json.extends.startsWith('.') ? json.extends : undefined
  if (!parent) return undefined
  return moduleResolution(resolve(dirname(config), parent.endsWith('.json') ? parent : parent + '.json'), seen)
}
const bundlerDirs = new Map()
/** Whether the nearest tsconfig.json above a repository directory resolves like a bundler. */
function bundlerDir(dir) {
  if (!bundlerDirs.has(dir)) {
    const config = join(root, dir, 'tsconfig.json')
    bundlerDirs.set(
      dir,
      isFile(config)
        ? moduleResolution(config) === 'bundler'
        : dir !== '.' && dir !== '' && bundlerDir(posix.dirname(dir)),
    )
  }
  return bundlerDirs.get(dir)
}
const bundlerResolved = file => !NODE_LOADED.some(prefix => file.startsWith(prefix)) && bundlerDir(posix.dirname(file))

const isFile = path => existsSync(path) && statSync(path).isFile()
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\0')
  .filter(path => path && SCOPE.some(prefix => path.startsWith(prefix)) && !SKIP.some(re => re.test(path)))
  .filter(path => (CODE.test(path) || path.endsWith('.html')) && existsSync(join(root, path)))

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
  const bundler = bundlerResolved(file)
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
    if (bundler && BUNDLER_SUFFIXES.some(suffix => isFile(abs + suffix))) continue
    if (kind === 'script' && path.startsWith('/') && isFile(join(root, posix.dirname(file), 'public', path))) continue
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
