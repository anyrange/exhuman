#!/usr/bin/env node
// Prove that a mechanical change (a move, a reformat, a types-only port) changed no code.
//
//   node scripts/equivalence/run.mjs --commit REF            that commit against its parent
//   node scripts/equivalence/run.mjs [--base REF] [--head REF] [files...]
//
// Options: --map FILE, --new a,b (files that are expected to have no original),
// --gone a,b (originals that are expected to have no port), --json.
//
// The originals come from --base, else EXH_EQUIV_BASE, else the merge base with
// origin/main. The ports come from --head, else the working tree. With no files given,
// every code file that differs between the two is checked. `map` in config.json (or --map)
// says where original paths moved to; paths it does not name are expected in place.
//
// It fails when a pair differs, a port has no original, an original has no port, or there
// is nothing to compare: a run that checked nothing proves nothing.
import {execFileSync, spawnSync} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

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
        map: {type: 'string'},
        new: {type: 'string', default: ''},
        gone: {type: 'string', default: ''},
        json: {type: 'boolean', default: false},
      },
    })
  } catch (error) {
    return fail(error.message, 2)
  }
})()
if (options.commit && (options.base || options.head)) fail('use --commit or --base/--head, not both', 2)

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

const head = options.commit ?? options.head
if (head && !commit(head)) fail(`no commit ${head}`, 2)
let base
if (options.commit) base = commit(`${options.commit}^`) ?? fail(`${options.commit} has no parent`, 2)
else {
  const named = options.base || process.env.EXH_EQUIV_BASE
  if (named) base = commit(named) ?? fail(`no commit ${named}`, 2)
  else {
    if (!commit('origin/main')) fail('there is no origin/main; pass --base REF or --commit REF', 2)
    base = git('merge-base', 'origin/main', head ?? 'HEAD')
      .toString()
      .trim()
  }
}
const label = `${base.slice(0, 9)}..${head ?? 'working tree'}`

const {map} = options.map ? {map: JSON.parse(readFileSync(resolve(options.map), 'utf8'))} : readConfig()
function readConfig() {
  return JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'))
}
const list = text => new Set(text.split(',').filter(Boolean))
const expectedNew = list(options.new)
const expectedGone = list(options.gone)

const CODE = /\.(?:[mc]?js|jsx|ts|mts|tsx)$/
const EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.tsx']
const isCode = path => CODE.test(path) && !path.endsWith('.d.ts')
const lines = buffer => buffer.toString().split('\0').filter(Boolean)
const before = new Set(lines(git('ls-tree', '-rz', '--name-only', base)))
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
  const changed = new Set(lines(git('diff', '-z', '--no-renames', '--name-only', ...range)))
  if (!head) for (const path of after) if (!before.has(path)) changed.add(path)
  ports = [...after].filter(path => changed.has(path) && isCode(path))
  gone = [...before].filter(path => changed.has(path) && isCode(path) && !after.has(path) && !portOf(path))
}

const work = mkdtempSync(join(tmpdir(), 'exh-equivalence-'))
process.on('exit', () => rmSync(work, {recursive: true, force: true}))
const put = (side, path, bytes) => {
  const file = join(work, side, path)
  mkdirSync(dirname(file), {recursive: true})
  writeFileSync(file, bytes)
}
const pairs = []
const orphans = []
for (const port of ports) {
  const original = originalOf(port)
  if (!original) {
    orphans.push(port)
    continue
  }
  put('orig', original, git('show', `${base}:${original}`))
  put('port', port, head ? git('show', `${head}:${port}`) : readFileSync(join(root, port)))
  pairs.push([original, port])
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

if (!pairs.length) {
  problems.push(
    `nothing to compare in ${label}. Pass --commit REF for one mechanical commit, --base REF for a range, or the files to check`,
  )
} else {
  console.error(`equivalence: ${pairs.length} pair(s) in ${label}`)
  writeFileSync(join(work, 'pairs.json'), JSON.stringify(pairs))
  writeFileSync(join(work, 'map.json'), JSON.stringify(map))
  const checker = [join(here, 'check-equivalence.mjs'), '--pairs', join(work, 'pairs.json')]
  checker.push('--map', join(work, 'map.json'), '--orig-root', join(work, 'orig'), '--port-root', join(work, 'port'))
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
console.error(`equivalence: PASS, ${pairs.length} pair(s) are equivalent`)
