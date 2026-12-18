import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll, beforeAll, test, vi} from 'vite-plus/test'

const runner = fileURLToPath(new URL('../equivalence/run.mjs', import.meta.url))
let repo: string
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...args], {
    cwd: repo,
    encoding: 'utf8',
  }).trim()
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(repo, path)), {recursive: true})
  writeFileSync(join(repo, path), text)
}
const commit = (files: Record<string, string | null>) => {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) rmSync(join(repo, path))
    else write(path, text)
  }
  git('add', '-A')
  git('commit', '-qm', 'x', '--no-verify')
  return git('rev-parse', 'HEAD')
}
const run = (...args: string[]) => {
  const env = {...process.env, EXH_EQUIV_ROOT: repo}
  delete (env as NodeJS.ProcessEnv).EXH_EQUIV_BASE
  const r = spawnSync(process.execPath, [runner, ...args], {cwd: repo, env, encoding: 'utf8'})
  return {ok: r.status === 0, text: r.stdout + r.stderr}
}

// Every check starts Node and Git several times.
vi.setConfig({testTimeout: 60_000})

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'exh-equivalence-test-'))
  git('init', '-q')
  commit({
    'src/a.js': 'export const a=1;export const b="x"\n',
    'ui/view.tsx': 'export const V = () => <p>one two three</p>\n',
    'ui/b.ts': 'export const n: number = 1\n',
  })
})
afterAll(() => rmSync(repo, {recursive: true, force: true}))

test('a reformat passes, JSX text included', () => {
  const c = commit({
    'ui/view.tsx': "export const V = () => (\n  <p>\n    one two{' '}\n    three\n  </p>\n)\n",
    'ui/b.ts': 'export const n = 1 as number\n',
  })
  const r = run('--commit', c)
  assert.ok(r.ok, r.text)
  assert.match(r.text, /2 pair/)
})

test('a move through the path map passes', () => {
  const c = commit({'src/a.js': null, 'packages/engine/src/a.js': "export const a = 1\nexport const b = 'x'\n"})
  const r = run('--commit', c)
  assert.ok(r.ok, r.text)
})

test('changed code fails, in JSX too', () => {
  assert.ok(!run('--commit', commit({'ui/b.ts': 'export const n: number = 2\n'})).ok)
  assert.ok(!run('--commit', commit({'ui/view.tsx': 'export const V = () => <p>one twothree</p>\n'})).ok)
})

test('a new file or a file without a port fails unless it is declared', () => {
  const c = commit({'ui/new.ts': 'export {}\n', 'ui/b.ts': 'export const n: number=2\n'})
  assert.match(run('--commit', c).text, /FAIL: 1 file\(s\): no original/)
  assert.match(run('--commit', c, join(repo, 'ui/new.ts')).text, /FAIL/)
  assert.ok(run('--commit', c, '--new', 'ui/new.ts').ok)
  const d = commit({'ui/new.ts': null, 'ui/b.ts': 'export const n: number = 2\n'})
  assert.match(run('--commit', d).text, /FAIL: 1 file\(s\): in \w+ but with no port/)
  assert.ok(run('--commit', d, '--gone', 'ui/new.ts').ok)
})

test('nothing to compare fails and says what to pass', () => {
  const r = run('--commit', commit({'notes.md': 'x\n'}))
  assert.ok(!r.ok)
  assert.match(r.text, /nothing to compare .*--commit REF/)
  assert.match(run().text, /no origin\/main/)
})

const config = (modes: Record<string, unknown>) => {
  const file = join(repo, '.equivalence.json')
  writeFileSync(file, JSON.stringify({map: {}, served: {'/src/': 'packages/engine/src/'}, modes}))
  return file
}

test('declared literal rewrites pass only where they apply, and nothing else may change', () => {
  const base = commit({
    'apps/page.ts': 'export const load = "import(\'/src/a.js\')"\nexport const n = 1\n',
    'packages/engine/src/a.js': 'export const a = 1\n',
  })
  const head = commit({
    'apps/page.ts': 'export const load = "import(\'/src/a.ts\')"\nexport const n = 1\n',
    'packages/engine/src/a.js': null,
    'packages/engine/src/a.ts': 'export const a = 1\n',
  })
  const literals = {'apps/page.ts': [['/src/a.js', '/src/a.ts']]}
  const mode = (extra = {}) => config({p: {base, head, map: {}, literals, ...extra}})
  assert.match(run('--commit', head).text, /FAIL/)
  const ok = run('--mode', 'p', '--config', mode())
  assert.ok(ok.ok, ok.text)
  assert.match(ok.text, /2 pair\(s\) are equivalent, 1 of them with declared literal rewrites/)
  const stale = {
    'apps/page.ts': [
      ['/src/a.js', '/src/a.ts'],
      ['/src/b.js', '/src/b.ts'],
    ],
  }
  assert.match(run('--mode', 'p', '--config', mode({literals: stale})).text, /did not apply: "\/src\/b.js"/)
  const other = commit({'apps/page.ts': 'export const load = "import(\'/src/a.ts\')"\nexport const n = 2\n'})
  assert.match(run('--mode', 'p', '--config', mode({head: other})).text, /value differs: 1 vs 2/)
  const unchecked = {...literals, 'apps/other.ts': [['x', 'y']]}
  assert.match(run('--mode', 'p', '--config', mode({head, literals: unchecked})).text, /not checked/)
})

test('root-absolute URLs compare as the files the dev server serves', () => {
  const base = commit({'bench/task.mjs': "export const f = () => import('/src/a.js')\n"})
  const head = commit({'bench/task.mjs': "export const f = () => import('/src/a.ts')\n"})
  assert.ok(run('--mode', 'p', '--config', config({p: {base, head, map: {}}})).ok)
  const file = join(repo, '.unserved.json')
  writeFileSync(file, JSON.stringify({map: {}, modes: {p: {base, head, map: {}}}}))
  assert.match(run('--mode', 'p', '--config', file).text, /module:packages\/engine\/src\/a|\/src\/a\.js/)
  assert.ok(!run('--mode', 'p', '--config', file).ok)
})

test('the port mode checks only its scope and accepts new files that hold types only', () => {
  const base = commit({'packages/engine/src/m.ts': 'export const m = (x) => x\n', 'apps/s.ts': 'export const s = 1\n'})
  const typed = commit({
    'packages/engine/src/m.ts': 'export const m = (x: number): number => x\n',
    'packages/engine/src/types/B01.ts':
      "import type {X} from '../m.ts'\nexport interface P {\n  x: X\n}\nexport type Q = P\n",
    'apps/s.ts': 'export const s = 2\n',
  })
  const port = {
    base,
    head: typed,
    map: {},
    scope: ['packages/engine/src/'],
    newTypesOnly: ['packages/engine/src/types/'],
  }
  const r = run('--mode', 'port', '--config', config({port}))
  assert.ok(r.ok, r.text)
  assert.match(r.text, /1 pair\(s\) are equivalent; 1 new file\(s\) hold types only/)
  const code = commit({'packages/engine/src/types/B01.ts': 'export const p = 1\n'})
  assert.match(run('--mode', 'port', '--config', config({port: {...port, head: code}})).text, /no original/)
  const empty = {...port, base: code, head: code}
  assert.match(run('--mode', 'port', '--config', config({port: empty})).text, /nothing to compare/)
  assert.ok(run('--mode', 'port', '--if-changed', '--config', config({port: empty})).ok)
  assert.match(run('--mode', 'nope', '--config', config({port})).text, /no mode nope/)
})

test('pinned engine originals accept typing but detect reverts, edits and deletions', () => {
  const path = 'feature/engine.ts'
  const added = 'feature/added.ts'
  const base = commit({[path]: 'export const count = 1\n'})
  const feature = commit({[path]: 'export const count = 2\n', [added]: 'export const ok = true\n'})
  const originalBlobs = Object.fromEntries([path, added].map(file => [file, git('rev-parse', feature + ':' + file)]))
  const check = (head: string) =>
    run(
      '--mode',
      'feature',
      '--config',
      config({feature: {base, head, scope: ['feature/'], originalBlobs}}),
      '--if-changed',
    )
  const typed = check(commit({[path]: 'export const count: number = 2\n'}))
  assert.ok(typed.ok, typed.text)
  assert.match(typed.text, /2 pair/)
  assert.match(check(commit({[path]: 'export const count = 1\n'})).text, /value differs/)
  assert.match(check(commit({[path]: 'export const count = 3\n'})).text, /value differs/)
  assert.match(check(commit({[path]: 'export const count = 2\n', [added]: null})).text, /no port/)
})
