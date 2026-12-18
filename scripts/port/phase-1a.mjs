#!/usr/bin/env node
// Phase 1a of the engine port (ENGINE-PORT-PLAN §4.1): the mechanical change that turns the
// kept engine sources from JavaScript into TypeScript without changing what they do.
//
//   node scripts/port/phase-1a.mjs survey      list every specifier and path string it would touch
//   node scripts/port/phase-1a.mjs rename      (a1) git mv *.js -> *.ts, contents unchanged
//   node scripts/port/phase-1a.mjs specifiers  (a2) rewrite the specifiers that name renamed files
//   node scripts/port/phase-1a.mjs format      (b) format the renamed files with `vp fmt`
//   node scripts/port/phase-1a.mjs header      (c) prepend the @ts-nocheck line with the batch id
//
// Each step is one commit. The rename has its own commit so that Git sees every file as a
// 100% rename and `git log --follow` keeps the history (a one-line re-export whose specifier
// changes would otherwise look like a new file). The file list, the batch ids, the files that stay JavaScript and
// the path strings that are not specifiers but must follow the rename all live in
// phase-1a.json next to this script. The equivalence checker is the judge
// (`vp run check:equivalence --mode phase-1a`).
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join, posix, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {CODE, scan} from './specifiers.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const manifestPath = join(root, 'scripts/port/phase-1a.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', maxBuffer: 1 << 28})

/** Root-absolute URLs served by the engine's Vite dev server (its root is packages/engine). */
const SERVED = {'/src/': 'packages/engine/src/'}
/** Where specifiers can point at engine sources: the engine itself and everything that imports it. */
const SCOPE = ['packages/engine/', 'packages/setup/', 'apps/', 'scripts/', 'bench/']
const SKIP = [/(^|\/)node_modules\//, /^packages\/engine\/public\/hair-solver\//]

const renamed = new Map(Object.keys(manifest.files).map(js => [js, js.replace(/\.js$/, '.ts')]))
const ported = new Map([...renamed].map(([js, ts]) => [ts, js]))

function fail(message) {
  console.error(`phase-1a: ${message}`)
  process.exit(1)
}

function tracked() {
  return git('ls-files', '-z')
    .split('\0')
    .filter(Boolean)
    .filter(path => SCOPE.some(prefix => path.startsWith(prefix)) && !SKIP.some(re => re.test(path)))
}

/** The repository path a specifier points at, without its query, or null for packages. */
function target(file, value, kind) {
  const path = value.split('?')[0]
  if (path.startsWith('./') || path.startsWith('../')) return posix.normalize(posix.join(posix.dirname(file), path))
  if (!path.startsWith('/')) return null
  // An HTML page's root-absolute URLs are served from its own package; code reaches the engine's server.
  if (kind === 'script') return posix.normalize(posix.join(posix.dirname(file), '.' + path))
  for (const [prefix, to] of Object.entries(SERVED)) if (path.startsWith(prefix)) return to + path.slice(prefix.length)
  return null
}

/** Paths (ending in .js) mentioned inside a string that are, or end like, a renamed file. */
function mentions(value) {
  const found = []
  for (const [token] of value.matchAll(/[\w@./-]*[\w-]\.js\b/g)) {
    const bare = token.replace(/^(?:\.{1,2}\/)+|^\/+/, '')
    if ([...renamed.keys()].some(js => js === bare || js.endsWith('/' + bare))) found.push(token)
  }
  return found
}

/**
 * Every edit the rename makes, per file: specifiers that point at a renamed file, and the
 * declared path strings (manifest.literals). Strings that mention a renamed file and are
 * neither are returned as `unclassified`.
 */
function plan(files) {
  const edits = new Map()
  const unclassified = []
  const declared = manifest.literals ?? {}
  const applied = new Map()
  const stats = {specifiers: 0, byKind: {}, literals: 0}
  for (const file of files) {
    if (!file.endsWith('.html') && !CODE.test(file)) continue
    const code = readFileSync(join(root, file), 'utf8')
    let found
    try {
      found = scan(file, code)
    } catch (error) {
      fail(`cannot parse ${file}: ${error.message}`)
    }
    const list = []
    for (const spec of found.specifiers) {
      const to = target(file, spec.value, spec.kind)
      if (!to || !renamed.has(to)) continue
      const raw = code.slice(spec.start + 1, spec.end - 1)
      if (raw !== spec.value) fail(`${file}: specifier ${JSON.stringify(spec.value)} is not written literally`)
      const [path, query] = [
        spec.value.split('?')[0],
        spec.value.includes('?') ? spec.value.slice(spec.value.indexOf('?')) : '',
      ]
      list.push({
        start: spec.start + 1,
        end: spec.end - 1,
        text: path.replace(/\.js$/, '.ts') + query,
        what: spec.value,
      })
      stats.specifiers++
      stats.byKind[spec.kind] = (stats.byKind[spec.kind] ?? 0) + 1
    }
    // The manifest names files by their original path.
    const key = ported.get(file) ?? file
    const rules = declared[key] ?? []
    for (const string of found.strings) {
      const raw = code.slice(string.start, string.end)
      let covered = false
      const taken = []
      for (const [from, to] of rules) {
        let at = raw.indexOf(from)
        while (at >= 0) {
          if (taken.some(([a, b]) => at < b && at + from.length > a))
            fail(`${file}: overlapping literal rules at ${from}`)
          taken.push([at, at + from.length])
          list.push({start: string.start + at, end: string.start + at + from.length, text: to, what: from})
          applied.set(key + '\0' + from, (applied.get(key + '\0' + from) ?? 0) + 1)
          stats.literals++
          covered = true
          at = raw.indexOf(from, at + from.length)
        }
      }
      const left = mentions(string.value).filter(token => !rules.some(([from]) => from.includes(token)))
      const keep = manifest.keepLiterals?.[key] ?? []
      for (const token of left)
        if (!keep.includes(token) && !covered) unclassified.push({file, token, value: string.value})
    }
    if (list.length)
      edits.set(
        file,
        list.sort((a, b) => a.start - b.start),
      )
  }
  for (const [file, rules] of Object.entries(declared))
    for (const [from] of rules)
      if (!applied.has(file + '\0' + from)) fail(`declared literal rewrite did not apply: ${file}: ${from}`)
  return {edits, unclassified, stats}
}

function apply(file, list) {
  let code = readFileSync(join(root, file), 'utf8')
  for (const {start, end, text} of [...list].reverse()) code = code.slice(0, start) + text + code.slice(end)
  writeFileSync(join(root, file), code)
}

function checkClean() {
  if (git('status', '--porcelain').trim()) fail('the working tree is not clean; commit or set aside your changes first')
}

const step = process.argv[2]
const state = () => {
  const moved = [...renamed].filter(([, ts]) => existsSync(join(root, ts))).length
  const left = [...renamed].filter(([js]) => existsSync(join(root, js))).length
  if (moved === renamed.size && left === 0) return 'renamed'
  if (left === renamed.size && moved === 0) return 'original'
  return fail(`${moved} of ${renamed.size} files are renamed and ${left} are not: a partial rename`)
}
if (step === 'rename') {
  checkClean()
  if (state() !== 'original') fail('the files are already renamed')
  for (const [js, ts] of renamed) git('mv', js, ts)
  console.log(`phase-1a rename: ${renamed.size} files renamed with git mv, contents unchanged`)
} else if (step === 'survey' || step === 'specifiers') {
  if (step === 'specifiers') {
    checkClean()
    if (state() !== 'renamed') fail('run the rename step first')
  } else state()
  const {edits, unclassified, stats} = plan(tracked())
  if (step === 'survey') {
    for (const [file, list] of edits) for (const e of list) console.log(`edit\t${file}\t${e.what}\t-> ${e.text}`)
    for (const u of unclassified) console.log(`string\t${u.file}\t${u.token}\t${JSON.stringify(u.value).slice(0, 160)}`)
  }
  if (unclassified.length)
    fail(
      `${unclassified.length} string(s) mention renamed files and are not classified; add them to literals or keepLiterals in phase-1a.json`,
    )
  if (step === 'specifiers') for (const [file, list] of edits) apply(file, list)
  const touched = [...edits.keys()]
  console.log(
    `phase-1a ${step}: ${stats.specifiers} specifiers (${Object.entries(stats.byKind)
      .map(([k, n]) => `${k} ${n}`)
      .join(', ')}) and ${stats.literals} declared path strings rewritten in ${touched.length} files ` +
      `(${touched.filter(f => renamed.has(f) || ported.has(f)).length} of them renamed)`,
  )
} else if (step === 'format') {
  checkClean()
  const missing = [...ported.keys()].filter(ts => !existsSync(join(root, ts)))
  if (missing.length) fail(`run the rename step first (${missing.length} .ts files missing)`)
  formatConfig()
  // Batches keep vp fmt's argument list short enough for every shell.
  const list = [...ported.keys()]
  for (let i = 0; i < list.length; i += 100)
    execFileSync('vp', ['fmt', '--write', ...list.slice(i, i + 100)], {cwd: root, stdio: 'inherit'})
  const changed = git('diff', '--name-only')
    .split('\n')
    .filter(f => ported.has(f))
  console.log(`phase-1a format: ${changed.length} of ${ported.size} files changed by the formatter`)
} else if (step === 'header') {
  checkClean()
  const counts = {}
  for (const [ts, js] of ported) {
    const batch = manifest.files[js]
    const line = manifest.header.replace('{batch}', batch)
    const code = readFileSync(join(root, ts), 'utf8')
    if (code.includes('@ts-nocheck')) fail(`${ts} already has a @ts-nocheck line`)
    // A shebang must stay the first line; directives ('use strict') may follow comments.
    const shebang = code.startsWith('#!') ? code.slice(0, code.indexOf('\n') + 1) : ''
    writeFileSync(join(root, ts), shebang + line + '\n' + code.slice(shebang.length))
    counts[batch] = (counts[batch] ?? 0) + 1
  }
  console.log(`phase-1a header: ${ported.size} files`)
  for (const [batch, n] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))
    console.log(`  ${batch}\t${n}`)
} else {
  fail('usage: phase-1a.mjs survey|rename|specifiers|format|header')
}

/** Format the ported files from now on: the engine's fmt ignore narrows to what stays upstream. */
function formatConfig() {
  const config = join(root, 'vite.config.ts')
  const text = readFileSync(config, 'utf8')
  const before = "const ENGINE_FMT_IGNORE = ['packages/engine/**']"
  if (!text.includes(before)) fail(`vite.config.ts has no line ${before}`)
  const kept = git('ls-files', 'packages/engine/src')
    .split('\n')
    .filter(f => f.endsWith('.ts') && !ported.has(f))
  const after = [
    'const ENGINE_FMT_IGNORE = [',
    "  'packages/engine/*.*',",
    "  'packages/engine/public/**',",
    "  'packages/engine/test/**',",
    "  'packages/engine/src/**/*.{js,mjs,jsx,tsx,css,json}',",
    '  // TypeScript that was TypeScript upstream already.',
    ...kept.map(f => `  '${f}',`),
    ']',
  ].join('\n')
  writeFileSync(config, text.replace(before, after))
}
