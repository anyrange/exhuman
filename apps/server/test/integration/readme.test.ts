// The built-in lists (docs/built-in.md and the README's Built in table) against the catalog
// itself. The lists come from the engine in the daemon's page, which needs the character assets,
// so this runs here and not in `test:public` (scripts/test/readme.test.ts checks their shape
// without them).
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {beforeAll, expect, test} from 'vite-plus/test'
import {missingRequirement} from '../support/live.ts'

const script = fileURLToPath(new URL('../../../../scripts/readme/builtin.ts', import.meta.url))
let skip: string | false = false

beforeAll(async () => {
  skip = await missingRequirement()
}, 60_000)

test('the README and docs/built-in.md list exactly what `exh catalog.list` offers', async context => {
  if (skip) return context.skip(skip)
  const {code, output} = await new Promise<{code: number; output: string}>(resolve =>
    execFile(process.execPath, [script, '--check'], {env: process.env, maxBuffer: 1 << 24}, (error, stdout, stderr) =>
      resolve({code: error ? Number(error.code ?? 1) : 0, output: stdout + stderr}),
    ),
  )
  expect(output).toContain('docs/built-in.md: the built-in lists match the catalog')
  expect(output).toContain('README.md: the built-in lists match the catalog')
  expect(code).toBe(0)
}, 180_000)
