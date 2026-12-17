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
