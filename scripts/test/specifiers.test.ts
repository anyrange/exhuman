// The source checks: every relative specifier names a file and the engine is checked TypeScript.
// Each test builds a scratch repository; nothing comes from the engine.
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {onTestFinished, test, vi} from 'vite-plus/test'

vi.setConfig({testTimeout: 60_000})
const script = (name: string) => fileURLToPath(new URL(`../specifiers/${name}`, import.meta.url))

function scratch(files: Record<string, string>) {
  const repo = mkdtempSync(join(tmpdir(), 'exh-specifiers-test-'))
  onTestFinished(() => rmSync(repo, {recursive: true, force: true}))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), {recursive: true})
    writeFileSync(join(repo, path), text)
  }
  execFileSync('git', ['init', '-q'], {cwd: repo})
  execFileSync('git', ['add', '-A'], {cwd: repo})
  return repo
}
const run = (repo: string, name: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [script(name), ...args], {
    cwd: repo,
    env: {...process.env, EXH_CHECK_ROOT: repo},
    encoding: 'utf8',
  })
  return {ok: r.status === 0, text: r.stdout + r.stderr}
}

test('a specifier left on the old extension fails, wherever it is', () => {
  const ok = scratch({
    'packages/engine/src/a.ts': "import {b} from './b.ts'\nexport const a = () => import('./c.ts?raw')\n",
    'packages/engine/src/b.ts': "export const b = new URL('./w.ts', import.meta.url)\n",
    'packages/engine/src/c.ts': 'export {}\n',
    'packages/engine/src/w.ts': 'export {}\n',
    'bench/task.mjs': "export const f = () => import('/src/a.ts')\n",
    'packages/engine/index.html': '<script type="module" src="./src/a.ts"></script>\n',
  })
  const r = run(ok, 'check.mjs')
  assert.ok(r.ok, r.text)
  assert.match(r.text, /PASS, 5 relative specifiers in 6 files/)
  for (const [path, text, what] of [
    ['packages/engine/src/a.ts', "import {b} from './b.js'\n", /static specifier ".\/b.js"/],
    ['packages/engine/src/b.ts', "export const b = new URL('./w.js', import.meta.url)\n", /url specifier ".\/w.js"/],
    ['bench/task.mjs', "export const f = () => import('/src/a.js')\n", /dynamic specifier "\/src\/a.js"/],
    ['packages/engine/index.html', '<script type="module" src="./src/a.js"></script>\n', /script specifier/],
  ] as const) {
    const repo = scratch({'packages/engine/src/b.ts': 'export const b = 1\n', [path]: text})
    const bad = run(repo, 'check.mjs')
    assert.ok(!bad.ok, bad.text)
    assert.match(bad.text, what)
  }
})

test('extensionless specifiers resolve only where a bundler resolves them', () => {
  const bundler = JSON.stringify({compilerOptions: {moduleResolution: 'Bundler'}})
  const app = {
    'tsconfig.base.json': JSON.stringify({compilerOptions: {moduleResolution: 'NodeNext'}}),
    'apps/web/tsconfig.base.json': bundler,
    // The nearest tsconfig decides, following `extends`.
    'apps/web/tsconfig.json': JSON.stringify({extends: './tsconfig.base.json'}),
    'apps/web/src/a.ts':
      "import {b} from './b'\nimport {c} from './c'\nimport {d} from './d'\nexport const a = [b, c, d]\n",
    'apps/web/src/b.ts': 'export const b = 1\n',
    'apps/web/src/c.tsx': 'export const c = 1\n',
    'apps/web/src/d/index.ts': 'export const d = 1\n',
    // Vite serves the app's public/ folder at its root.
    'apps/web/index.html': '<script src="/theme.js"></script><script type="module" src="/src/a.ts"></script>\n',
    'apps/web/public/theme.js': 'document.documentElement.dataset.theme = "dark"\n',
  }
  const ok = run(scratch(app), 'check.mjs')
  assert.ok(ok.ok, ok.text)
  assert.match(ok.text, /PASS, 5 relative specifiers in 6 files/)
  for (const [files, what] of [
    // A wrong extension fails even under bundler resolution.
    [{'apps/web/src/a.ts': "import {b} from './b.js'\nexport const a = b\n"}, /static specifier ".\/b.js"/],
    [{'apps/web/src/a.ts': "import {x} from './x'\nexport const a = x\n"}, /static specifier ".\/x"/],
    [{'apps/web/index.html': '<script src="/missing.js"></script>\n'}, /script specifier "\/missing.js"/],
    // Node resolves the server and the scripts: their tsconfig says NodeNext.
    [
      {
        'apps/server/tsconfig.json': JSON.stringify({extends: '../../tsconfig.base.json'}),
        'apps/server/src/a.ts': "import {b} from './b'\nexport const a = b\n",
        'apps/server/src/b.ts': 'export const b = 1\n',
      },
      /apps\/server\/src\/a.ts: static specifier ".\/b"/,
    ],
    // The engine's tsconfig says Bundler for Vite, but Node loads its sources in the tests.
    [
      {
        'packages/engine/tsconfig.json': bundler,
        'packages/engine/src/a.ts': "import {b} from './b'\nexport const a = b\n",
        'packages/engine/src/b.ts': 'export const b = 1\n',
      },
      /packages\/engine\/src\/a.ts: static specifier ".\/b"/,
    ],
  ] as const) {
    const bad = run(scratch({...app, ...files}), 'check.mjs')
    assert.ok(!bad.ok, bad.text)
    assert.match(bad.text, what)
    assert.match(bad.text, /FAIL, 1 problem/)
  }
})

test('engine sources are checked TypeScript', () => {
  for (const [files, what] of [
    [{'packages/engine/src/a.js': 'export const a = 1\n'}, /a.js: engine and setup sources are TypeScript/],
    [{'packages/setup/a.mjs': 'export const a = 1\n'}, /a.mjs: engine and setup sources are TypeScript/],
    [{'packages/engine/src/a.ts': '// @ts-nocheck\nexport const a = 1\n'}, /a.ts: remove @ts-nocheck/],
  ] as const) {
    const bad = run(scratch(files), 'check.mjs')
    assert.ok(!bad.ok, bad.text)
    assert.match(bad.text, what)
  }
  // Code outside src/ may be JavaScript: files the exports copy, tests, setup.
  assert.ok(run(scratch({'packages/engine/shipped/a.js': 'export const a = 1\n'}), 'check.mjs').ok)
})
