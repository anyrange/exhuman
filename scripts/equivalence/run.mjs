#!/usr/bin/env node
// Run the type-only equivalence checker against originals taken from a git ref.
//
//   node scripts/equivalence/run.mjs [--base REF] [--map FILE] [--json] [port files...]
//
// Defaults come from scripts/equivalence/config.json: `base` (the ref holding the
// originals), `map` (original path prefixes -> port path prefixes, plus exact module
// entries) and `include` (port directories checked when no files are given). Each port
// file's original is found by mapping its path back through `map` and trying the
// original extensions; files with no original at the base are listed and skipped.
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const args = process.argv.slice(2)
const opt = name => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const flag = name => {
  const i = args.indexOf(name)
  if (i >= 0) args.splice(i, 1)
  return i >= 0
}
const config = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'))
const base = opt('--base') ?? config.base
const mapFile = opt('--map')
const map = mapFile ? JSON.parse(readFileSync(resolve(mapFile), 'utf8')) : config.map
const json = flag('--json')
if (!base) throw new Error('No base ref: set "base" in scripts/equivalence/config.json or pass --base.')

const git = (...a) => execFileSync('git', a, {cwd: root, encoding: 'utf8', maxBuffer: 1 << 28})
const CODE = /\.(?:[mc]?js|ts|mts)$/
function walk(dir) {
  return readdirSync(join(root, dir), {withFileTypes: true})
    .filter(e => !['node_modules', 'dist', 'output'].includes(e.name))
    .flatMap(e => {
      const path = dir + '/' + e.name
      return e.isDirectory() ? walk(path) : CODE.test(e.name) && !e.name.endsWith('.d.ts') ? [path] : []
    })
}
const ports = args.length
  ? args.map(f => relative(root, resolve(f)).split('\\').join('/'))
  : config.include.flatMap(walk)

// Port path -> candidate original paths: exact module entries first, then the longest prefix.
const exact = Object.entries(map.modules ?? {}),
  prefixes = Object.entries(map.prefixes ?? {}).sort((a, b) => b[1].length - a[1].length)
function originals(port) {
  const id = port.replace(CODE, '')
  let orig = exact.find(([, to]) => to === id)?.[0]
  if (!orig)
    for (const [from, to] of prefixes)
      if (id.startsWith(to)) {
        orig = from + id.slice(to.length)
        break
      }
  orig ??= id
  return ['.js', '.mjs', '.ts', '.mts'].map(ext => orig + ext)
}

const known = new Set(git('ls-tree', '-r', '--name-only', base).split('\n'))
const work = mkdtempSync(join(tmpdir(), 'exh-equivalence-'))
try {
  const pairs = [],
    missing = []
  for (const port of ports) {
    const orig = originals(port).find(p => known.has(p))
    if (!orig) {
      missing.push(port)
      continue
    }
    const dest = join(work, orig)
    mkdirSync(dirname(dest), {recursive: true})
    writeFileSync(dest, execFileSync('git', ['show', `${base}:${orig}`], {cwd: root, maxBuffer: 1 << 28}))
    pairs.push([orig, port])
  }
  writeFileSync(join(work, '.pairs.json'), JSON.stringify(pairs))
  writeFileSync(join(work, '.map.json'), JSON.stringify(map))
  if (missing.length)
    console.error(
      `equivalence: ${missing.length} file(s) have no original at ${base} and were skipped:\n  ` + missing.join('\n  '),
    )
  console.error(`equivalence: ${pairs.length} pair(s) against ${base}`)
  const out = execFileSync(
    process.execPath,
    [
      join(here, 'check-equivalence.mjs'),
      '--pairs',
      join(work, '.pairs.json'),
      '--map',
      join(work, '.map.json'),
      '--orig-root',
      work,
      '--port-root',
      root,
      ...(json ? ['--json'] : []),
    ],
    {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit']},
  )
  process.stdout.write(out)
} catch (error) {
  if (error.stdout) process.stdout.write(error.stdout)
  process.exitCode = 1
} finally {
  rmSync(work, {recursive: true, force: true})
}
