#!/usr/bin/env node
// Runs the engine's node:test suite with or without the private character assets.
//
//   node test/support/run.mjs [--assets=auto|none|required] [--test-* options] [files...]
//
// auto      use the assets when installed, otherwise run only the asset-free tests
// none      run only the asset-free tests (CI, clean clones)
// required  fail when the assets are missing
//
// Assets come from $EXH_EPIC_ROOT when it is already set. Otherwise the runner
// looks in $EXH_ASSETS_DIR, then $EXH_HOME/assets, then ~/.exhuman/assets, and links
// the installed character package into a temporary read-only view. Nothing is
// copied and nothing is written next to the assets.
//
// With assets, a fixed set of upstream tests fails (they need files `exh setup` does not
// install, or hard-code other values). known-failures.json lists them by file and name. The
// run fails on any other failure, and on a listed test that passes or no longer exists, so
// the list can only shrink.
import {spawnSync} from 'node:child_process'
import {existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {homedir, tmpdir} from 'node:os'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parse} from 'acorn'

const engine = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
// The kept engine sources are TypeScript from the port's phase 1a on (ENGINE-PORT-PLAN §4.1).
const tables = ['.ts', '.js'].map(ext => join(engine, 'src/epic/tables' + ext)).find(path => existsSync(path))
const marker = /^\s*\/\/\s*@needs-assets\b/m
const folders = ['Runtime', 'Tables', 'Addons']
const parsed = new Map()

const args = process.argv.slice(2)
const mode = (args.find(a => a.startsWith('--assets='))?.slice(9) ?? 'auto').trim()
if (!['auto', 'none', 'required'].includes(mode)) fail(`unknown --assets=${mode}`)
const nodeArgs = args.filter(a => a.startsWith('--test'))
const picked = args.filter(a => !a.startsWith('--'))
const files = (picked.length ? picked : globSync('test/**/*.test.mjs', {cwd: engine}).sort()).map(f =>
  relative(engine, resolve(engine, f)),
)

const missing = files.filter(f => !existsSync(join(engine, f)))
if (missing.length) fail(`no such test file: ${missing.join(', ')}`)
if (!files.length) fail('no test files match test/**/*.test.mjs')

const temp = []
process.on('exit', () => temp.forEach(dir => rmSync(dir, {recursive: true, force: true})))
process.on('SIGINT', () => process.exit(130))

const env = {...process.env}
const source = mode === 'none' ? null : findAssets()
if (source) {
  env.EXH_EPIC_ROOT = source.epic
  if (source.packages) env.EXH_PACKAGES_ROOT = source.packages
  env.EXH_TEST_ASSETS = '1'
} else {
  if (mode === 'required') fail('the character assets are not installed; run `exh setup` or set EXH_ASSETS_DIR')
  // Point the loaders at empty folders so an installed ~/.exhuman cannot leak in.
  const empty = scratch('exh-no-assets-')
  delete env.EXH_ASSETS_DIR
  env.EXH_HOME = join(empty, 'home')
  env.EXH_EPIC_ROOT = join(empty, 'epic')
  env.EXH_PACKAGES_ROOT = join(empty, 'packages')
  env.EXH_TEST_ASSETS = '0'
}

const needs = files.filter(needsAssets)
const run = source ? files : files.filter(f => !needs.includes(f))
if (source) console.log(`engine tests: ${run.length} files with assets from ${source.label}`)
else {
  console.log(`engine tests: ${run.length} asset-free files; skipping ${needs.length} that need the character assets`)
  for (const f of needs) console.log(`  skip ${f}`)
}
if (!run.length) fail('nothing to run: every selected file needs the character assets')

const results = join(scratch('exh-test-results-'), 'results.jsonl')
const custom = nodeArgs.some(a => a.startsWith('--test-reporter'))
const result = spawnSync(
  process.execPath,
  [
    '--test',
    '--test-concurrency=1',
    ...nodeArgs,
    ...(custom ? [] : ['--test-reporter=spec', '--test-reporter-destination=stdout']),
    '--test-reporter=' + join(engine, 'test/support/reporter.mjs'),
    '--test-reporter-destination=' + results,
    ...run,
  ],
  {cwd: engine, env, stdio: 'inherit'},
)
process.exitCode = judge(result)

function judge({status, signal}) {
  if (signal || !existsSync(results)) return 1
  const tests = readFileSync(results, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  if (!tests.length) {
    console.error('engine tests: FAIL, no test ran')
    return 1
  }
  const key = t => t.file + ' :: ' + t.name
  const failed = new Set(tests.filter(t => !t.ok).map(key))
  const passed = new Set(tests.filter(t => t.ok && !t.skip).map(key))
  // The listed tests need the assets, so the list says nothing about a run without them.
  const listed = source
    ? Object.entries(JSON.parse(readFileSync(join(engine, 'test/support/known-failures.json'), 'utf8')))
        .filter(([file]) => run.includes(file))
        .flatMap(([file, names]) => names.map(name => key({file, name})))
    : []
  const known = new Set(listed)
  const filtered = nodeArgs.some(a => /^--test-(?:name-pattern|skip-pattern|only|shard)/.test(a))
  const problems = [
    ...[...failed].filter(t => !known.has(t)).map(t => 'new failure: ' + t),
    ...listed.filter(t => !failed.has(t) && passed.has(t)).map(t => 'listed as failing but passes, remove it: ' + t),
    ...(filtered ? [] : listed.filter(t => !failed.has(t) && !passed.has(t)).map(t => 'listed as failing but did not run: ' + t)),
  ]
  // A failure the reporter did not attribute (a crash of the runner itself) must not pass.
  if (status && !failed.size) problems.push('node --test exited with ' + status)
  const count = `${failed.size} failed, ${[...failed].filter(t => known.has(t)).length} of them known`
  console.log(problems.length ? `engine tests: FAIL, ${count}\n  ${problems.join('\n  ')}` : `engine tests: PASS, ${count}`)
  return problems.length ? 1 : 0
}

function findAssets() {
  if (process.env.EXH_EPIC_ROOT) {
    const epic = process.env.EXH_EPIC_ROOT
    if (!existsSync(join(epic, 'Runtime'))) return null
    return {epic, packages: process.env.EXH_PACKAGES_ROOT, label: epic}
  }
  const assets =
    process.env.EXH_ASSETS_DIR || join(process.env.EXH_HOME || join(homedir(), '.exhuman'), 'assets')
  const packages = join(assets, 'packages')
  const character = join(packages, 'character-5.9')
  if (!existsSync(character)) return null
  return {epic: linkView(character), packages, label: assets}
}

// The installed package keeps each group in its own folder (body/Runtime/..., rig/Tables/...).
// The engine expects one tree, so link every file into <view>/<Runtime|Tables|Addons>/...
function linkView(character) {
  const view = scratch('exh-pack-view-')
  for (const group of readdirSync(character, {withFileTypes: true})) {
    if (!group.isDirectory()) continue
    for (const folder of folders) {
      const from = join(character, group.name, folder)
      if (!existsSync(from)) continue
      for (const entry of readdirSync(from, {recursive: true, withFileTypes: true})) {
        if (entry.isDirectory()) continue
        const file = join(entry.parentPath, entry.name)
        const to = join(view, folder, relative(from, file))
        if (existsSync(to)) fail(`two character groups provide ${relative(view, to)}`)
        mkdirSync(dirname(to), {recursive: true})
        symlinkSync(file, to)
      }
    }
  }
  return view
}

function needsAssets(file) {
  const path = join(engine, file)
  return marker.test(readFileSync(path, 'utf8')) || reaches(path, tables)
}

// Follows relative static imports and re-exports, through JavaScript and TypeScript.
function reaches(start, target) {
  const visited = new Set([start])
  const stack = [start]
  while (stack.length) {
    for (const dep of imports(stack.pop())) {
      if (dep === target) return true
      if (!visited.has(dep)) visited.add(dep), stack.push(dep)
    }
  }
  return false
}

function imports(file) {
  if (parsed.has(file)) return parsed.get(file)
  const out = []
  parsed.set(file, out)
  let ast
  try {
    const code = readFileSync(file, 'utf8')
    const js = /\.[mc]?ts$/.test(file) ? stripTypeScriptTypes(code, {mode: 'strip'}) : code
    ast = parse(js, {ecmaVersion: 'latest', sourceType: 'module'})
  } catch {
    return out
  }
  for (const node of ast.body) {
    const spec = node.source?.value
    if (typeof spec !== 'string' || !spec.startsWith('.')) continue
    const dep = resolve(dirname(file), spec.split('?')[0])
    if (/\.(?:m?[jt]s|[jt]sx)$/.test(dep) && existsSync(dep)) out.push(dep)
  }
  return out
}

function scratch(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temp.push(dir)
  return dir
}

function fail(message) {
  console.error(`test/support/run.mjs: ${message}`)
  process.exit(2)
}
