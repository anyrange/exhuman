#!/usr/bin/env node
// Prove that a mechanical change (a move, a reformat, a types-only port) changed no code.
//
//   node scripts/equivalence/run.mjs --commit REF            that commit against its parent
//   node scripts/equivalence/run.mjs --mode NAME             a mode from config.json (see the README)
//   node scripts/equivalence/run.mjs [--base REF] [--head REF] [files...]
//
// Options: --map FILE, --new a,b (files that are expected to have no original),
// --gone a,b (originals that are expected to have no port), --config FILE, --if-changed,
// --json.
//
// The originals come from --base, else the mode's base, else EXH_EQUIV_BASE, else the merge
// base with origin/main. The ports come from --head, else the mode's head, else the working
// tree. With no files given, every code file that differs between the two is checked (within
// the mode's scope). `map` in config.json (or --map, or the mode's map) says where original
// paths moved to; paths it does not name are expected in place.
//
// It fails when a pair differs, a port has no original, an original has no port, or there
// is nothing to compare: a run that checked nothing proves nothing. --if-changed turns the
// last case into a pass when nothing at all differs within the scope (for CI on changes that
// do not touch the ported files).
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {createRequire, stripTypeScriptTypes} from 'node:module'
import {tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

process.removeAllListeners('warning') // stripTypeScriptTypes is "experimental" on some Node lines
const here = dirname(fileURLToPath(import.meta.url))
const root = process.env.EXH_EQUIV_ROOT ? resolve(process.env.EXH_EQUIV_ROOT) : resolve(here, '../..')

function fail(message, code = 1) {
  console.error(`equivalence: ${message}`)
  process.exit(code)
}

const {values: options, positionals} = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        base: {type: 'string'},
        head: {type: 'string'},
        commit: {type: 'string'},
        mode: {type: 'string'},
        config: {type: 'string'},
        map: {type: 'string'},
        new: {type: 'string', default: ''},
        gone: {type: 'string', default: ''},
        'if-changed': {type: 'boolean', default: false},
        json: {type: 'boolean', default: false},
      },
    })
  } catch (error) {
    return fail(error.message, 2)
  }
})()
if (options.commit && (options.base || options.head)) fail('use --commit or --base/--head, not both', 2)
if (options.commit && options.mode) fail('use --commit or --mode, not both', 2)

const config = JSON.parse(readFileSync(options.config ? resolve(options.config) : join(here, 'config.json'), 'utf8'))
const mode = options.mode ? config.modes?.[options.mode] : {}
if (!mode)
  fail(`no mode ${options.mode} in the config; modes: ${Object.keys(config.modes ?? {}).join(', ') || 'none'}`, 2)

const git = (...args) => {
  const result = spawnSync('git', args, {cwd: root, encoding: 'buffer', maxBuffer: 1 << 28})
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString().trim()}`)
  return result.stdout
}
const commit = ref => {
  try {
    return git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).toString().trim()
  } catch {
    return undefined
  }
}
const missing = (ref, what) =>
  fail(
    `no commit ${ref}${what ? ` (${what})` : ''}. ` +
      'A shallow clone has no history: fetch it (git fetch --unshallow, or fetch-depth: 0 in CI)',
    2,
  )

const head = options.commit ?? options.head ?? mode.head
if (head && !commit(head)) missing(head, options.mode && !options.head ? `head of mode ${options.mode}` : '')
let base
if (options.commit) base = commit(`${options.commit}^`) ?? fail(`${options.commit} has no parent`, 2)
else {
  const named = options.base || mode.base || process.env.EXH_EQUIV_BASE
  if (named) base = commit(named) ?? missing(named, options.mode && !options.base ? `base of mode ${options.mode}` : '')
  else {
    if (!commit('origin/main')) fail('there is no origin/main; pass --base REF or --commit REF', 2)
    base = git('merge-base', 'origin/main', head ?? 'HEAD')
      .toString()
      .trim()
  }
}
const label = `${base.slice(0, 9)}..${head ? head.slice(0, 9) : 'working tree'}`

const map = options.map
  ? JSON.parse(readFileSync(resolve(options.map), 'utf8'))
  : {...(mode.map ?? config.map), served: config.served ?? {}}
/** Declared literal rewrites: inline, or the `literals` of a JSON file in the repository. */
const literals =
  typeof mode.literals === 'string'
    ? JSON.parse(readFileSync(join(root, mode.literals), 'utf8')).literals
    : (mode.literals ?? {})
const scope = mode.scope ?? []
const inScope = path => !scope.length || scope.some(prefix => path.startsWith(prefix))
const typesOnlyNew = mode.newTypesOnly ?? []
const list = text => new Set(text.split(',').filter(Boolean))
const expectedNew = list(options.new)
const expectedGone = list(options.gone)

const CODE = /\.(?:[mc]?js|jsx|ts|mts|tsx)$/
const EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.tsx']
const isCode = path => CODE.test(path) && !path.endsWith('.d.ts')
const lines = buffer => buffer.toString().split('\0').filter(Boolean)
const before = new Set(lines(git('ls-tree', '-rz', '--name-only', base)))
// An intentional behaviour change supplies a new original for just that path.
// Always compare it, even if the port reverted to the old tree or was deleted.
const originalsByPath = new Map(Object.entries(options.base ? {} : (mode.originalBlobs ?? {})))
for (const [path, blob] of originalsByPath) {
  if (!inScope(path) || !isCode(path) || !/^[a-f0-9]{40}$/.test(blob)) fail('invalid pinned original for ' + path, 2)
  before.add(path)
}
const after = new Set(
  head
    ? lines(git('ls-tree', '-rz', '--name-only', head))
    : lines(git('ls-files', '-coz', '--exclude-standard')).filter(path => existsSync(join(root, path))),
)

// An id is a path without its extension. Map entries go from original to port.
const id = path => path.replace(CODE, '')
const exact = Object.entries(map.modules ?? {})
const prefixes = Object.entries(map.prefixes ?? {})
const longest = side => (a, b) => b[side].length - a[side].length
const toPrefixes = [...prefixes].sort(longest(1))
const fromPrefixes = [...prefixes].sort(longest(0))
const find = (files, stem, same) =>
  [...(same && files.has(same) ? [same] : []), ...EXTENSIONS.map(ext => stem + ext)].find(path => files.has(path))

/** The original of a port: the mapped path first, then the same path. */
function originalOf(port) {
  const stem = id(port)
  const moved =
    exact.find(([, to]) => to === stem)?.[0] ??
    toPrefixes.filter(([, to]) => stem.startsWith(to)).map(([from, to]) => from + stem.slice(to.length))[0]
  return (moved && find(before, moved)) ?? find(before, stem, port)
}
function portOf(original) {
  const stem = id(original)
  const moved =
    exact.find(([from]) => from === stem)?.[1] ??
    fromPrefixes.filter(([from]) => stem.startsWith(from)).map(([from, to]) => to + stem.slice(from.length))[0]
  return (moved && find(after, moved)) ?? find(after, stem, original)
}

let ports
let gone = []
if (positionals.length) {
  ports = positionals.map(file => relative(root, resolve(file)).split('\\').join('/'))
  for (const port of ports) {
    if (!after.has(port)) fail(`${port} is not in ${head ?? 'the working tree'}`, 2)
    if (!isCode(port)) fail(`${port} is not JavaScript or TypeScript`, 2)
  }
} else {
  const range = head ? [base, head] : [base]
  const changed = new Set(lines(git('diff', '-z', '--no-renames', '--name-only', ...range)).filter(inScope))
  for (const path of originalsByPath.keys()) changed.add(path)
  if (!head) for (const path of after) if (!before.has(path) && inScope(path)) changed.add(path)
  ports = [...after].filter(path => changed.has(path) && isCode(path))
  gone = [...before].filter(path => changed.has(path) && isCode(path) && !after.has(path) && !portOf(path))
  if (!changed.size && options['if-changed']) {
    console.error(`equivalence: PASS, nothing ${scope.length ? `in ${scope.join(', ')} ` : ''}differs in ${label}`)
    process.exit(0)
  }
}

const work = mkdtempSync(join(tmpdir(), 'exh-equivalence-'))
process.on('exit', () => rmSync(work, {recursive: true, force: true}))
const put = (side, path, bytes) => {
  const file = join(work, side, path)
  mkdirSync(dirname(file), {recursive: true})
  writeFileSync(file, bytes)
}
/** The contents of many files at one commit, read by one `git cat-file --batch`. */
function show(ref, paths) {
  const input = paths.map(path => `${ref}:${path}\n`).join('')
  const result = spawnSync('git', ['cat-file', '--batch'], {cwd: root, input, maxBuffer: 1 << 30})
  if (result.status !== 0) throw new Error(`git cat-file: ${result.stderr.toString().trim()}`)
  const out = result.stdout
  const files = new Map()
  let at = 0
  for (const path of paths) {
    const end = out.indexOf(10, at)
    const header = out.subarray(at, end).toString()
    const size = Number(/^\S+ blob (\d+)$/.exec(header)?.[1] ?? NaN)
    if (!Number.isInteger(size)) throw new Error(`git cat-file ${ref}:${path}: ${header}`)
    files.set(path, out.subarray(end + 1, end + 1 + size))
    at = end + 1 + size + 1
  }
  return files
}
const portFiles = head ? show(head, ports) : null
const read = port => (portFiles ? portFiles.get(port) : readFileSync(join(root, port)))

// A new file under newTypesOnly passes when nothing of it survives type stripping
// (declarations, type exports and `import type` only): it adds no code.
const acorn = createRequire(import.meta.url)('acorn')
function typesOnly(port) {
  if (!/\.[mc]?ts$/.test(port) || !typesOnlyNew.some(prefix => port.startsWith(prefix))) return false
  try {
    const js = stripTypeScriptTypes(read(port).toString(), {mode: 'strip'})
    const program = acorn.parse(js, {ecmaVersion: 'latest', sourceType: 'module'})
    return program.body.every(
      node =>
        node.type === 'EmptyStatement' ||
        (node.type === 'ExportNamedDeclaration' && !node.declaration && !node.source && !node.specifiers.length),
    )
  } catch {
    return false
  }
}

const pairs = []
const orphans = []
const declarations = []
for (const port of ports) {
  const original = originalOf(port)
  if (!original) {
    if (typesOnly(port)) declarations.push(port)
    else orphans.push(port)
    continue
  }
  pairs.push([original, port])
}
const originals = show(
  base,
  pairs.map(([original]) => original).filter(path => !originalsByPath.has(path)),
)
for (const [original, port] of pairs) {
  const blob = originalsByPath.get(original)
  put('orig', original, blob ? git('cat-file', 'blob', blob) : originals.get(original))
  put('port', port, read(port))
}

const problems = []
const report = (files, expected, text) => {
  const unexpected = files.filter(path => !expected.has(path))
  const known = files.filter(path => expected.has(path))
  if (known.length) console.error(`equivalence: ${text}, as declared:\n  ${known.join('\n  ')}`)
  if (!unexpected.length) return
  problems.push(`${unexpected.length} file(s): ${text}`)
  console.error(`equivalence: ${text}:\n  ${unexpected.join('\n  ')}`)
}
report(orphans, expectedNew, `no original at ${base.slice(0, 9)}`)
report(gone, expectedGone, `in ${base.slice(0, 9)} but with no port`)
if (declarations.length)
  console.error(`equivalence: ${declarations.length} new file(s) with types only:\n  ${declarations.join('\n  ')}`)

// Every declared literal rewrite must belong to a checked file (the checker then makes sure it applied).
const pairLiterals = {}
for (const [original, port] of pairs) {
  const rules = literals[port] ?? literals[original]
  if (rules) pairLiterals[port] = rules
}
const stale = Object.keys(literals).filter(path => !pairs.some(pair => pair.includes(path)))
if (stale.length && !positionals.length) {
  problems.push(`${stale.length} file(s) with declared literal rewrites were not checked`)
  console.error(`equivalence: declared literal rewrites for files that were not checked:\n  ${stale.join('\n  ')}`)
}

if (!pairs.length) {
  if (!declarations.length && !orphans.length && !gone.length)
    problems.push(
      `nothing to compare in ${label}. Pass --commit REF for one mechanical commit, --base REF for a range, or the files to check`,
    )
} else {
  console.error(`equivalence: ${pairs.length} pair(s) in ${label}${scope.length ? ` within ${scope.join(', ')}` : ''}`)
  writeFileSync(join(work, 'pairs.json'), JSON.stringify(pairs))
  writeFileSync(join(work, 'map.json'), JSON.stringify(map))
  writeFileSync(join(work, 'literals.json'), JSON.stringify(pairLiterals))
  const checker = [join(here, 'check-equivalence.mjs'), '--pairs', join(work, 'pairs.json')]
  checker.push('--map', join(work, 'map.json'), '--literals', join(work, 'literals.json'))
  checker.push('--orig-root', join(work, 'orig'), '--port-root', join(work, 'port'))
  if (options.json) checker.push('--json')
  try {
    process.stdout.write(
      execFileSync(process.execPath, checker, {maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit']}),
    )
  } catch (error) {
    if (error.stdout) process.stdout.write(error.stdout)
    problems.push('some pairs differ')
  }
}
if (problems.length) fail(`FAIL: ${problems.join('; ')}`)
const declared = Object.keys(pairLiterals).length
console.error(
  `equivalence: PASS, ${pairs.length} pair(s) are equivalent` +
    (declared ? `, ${declared} of them with declared literal rewrites` : '') +
    (declarations.length ? `; ${declarations.length} new file(s) hold types only` : ''),
)
