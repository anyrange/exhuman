import {spawnSync} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {describe, expect, it} from 'vite-plus/test'
import {assetRoots} from '../asset-roots.ts'

/** The interpreter of an installed character, if there is one. */
function installedPython() {
  const {packages} = assetRoots()
  try {
    const tools = readdirSync(packages).find(name => name.startsWith('character-tools-')) ?? ''
    const environment = readFileSync(join(packages, tools, 'current'), 'utf8')
    return join(packages, tools, environment, 'env/.venv/bin/python')
  } catch {
    return undefined
  }
}

const run = (python: string, args: readonly string[]) => spawnSync(python, ['-IB', ...args], {encoding: 'utf8'})
const python = [process.env.EXH_CHARACTER_PYTHON, installedPython(), 'python3'].find(
  path => path && run(path, ['-c', 'import numpy, scipy']).status === 0,
)
const root = fileURLToPath(new URL('..', import.meta.url))

// They need NumPy and SciPy, which a machine without the character may not have.
describe.skipIf(!python)('the converter scripts', () => {
  it.each(['motion', 'grooms', 'head'])('%s', name => {
    const {status, stderr} = run(python ?? '', [join(root, 'test/converter-scripts.py'), root, name])
    expect(stderr).toBe('')
    expect(status).toBe(0)
  })
})
