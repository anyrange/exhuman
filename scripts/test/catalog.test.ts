// The ids and ranges the CLI knows without a daemon are a copy of the engine's tables.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'vite-plus/test'
import {catalog, catalogText} from '../catalog.ts'

test(
  'catalog.json is what the engine tables say (else run `vp run commands:generate`)',
  {timeout: 60_000},
  async () => {
    const written = await readFile(new URL('../../apps/server/src/catalog.json', import.meta.url), 'utf8')
    assert.equal(written, catalogText(await catalog()))
  },
)
