// Inputs, outputs and conversion programs are fixed by the release. The
// caller owns the staging directory. No character data is served from here.
import {lstat, mkdtemp, open, readFile, rm, unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {runCharacterPython, stageDecoder} from '../character-grooms/decoder.mjs'
import {verifiedOutput} from '../character-tools/results.mjs'
import pins from '../character-pins.json' with {type: 'json'}
import dna from './recipe.json' with {type: 'json'}
import handles from './handles.json' with {type: 'json'}

const script = fileURLToPath(new URL('./convert.py', import.meta.url))

async function sandbox(mode, signal, run) {
  signal?.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'exhuman-' + mode + '-'))
  try {
    if (mode === 'handles') await stageDecoder(cwd)
    return await run(cwd)
  } finally {
    await rm(cwd, {force: true, recursive: true, maxRetries: 3})
  }
}

async function probe(mode, {signal} = {}) {
  try {
    await sandbox(mode, signal, cwd => runCharacterPython(script, [mode, '--check'], {cwd, signal}))
    return {available: true}
  } catch (error) {
    signal?.throwIfAborted()
    const reason = /EXH_GROOM_OODLE|unavailable for this platform/.test(error.message)
      ? error.message
      : 'Set EXH_CHARACTER_PYTHON to an absolute Python 3.10+ path with NumPy and restart the local service.'
    return {available: false, reason}
  }
}

async function prepare(mode, recipe, {sources, outputs, progress = () => {}, signal}) {
  signal?.throwIfAborted()
  const paths = recipe.outputs.map(key => outputs[key])
  if (paths.some(path => !path || !isAbsolute(path)) || new Set(paths).size !== paths.length)
    throw Error('Expected distinct staging paths for all ' + mode + ' outputs.')
  const records = {}
  for (const expected of recipe.inputs) {
    signal?.throwIfAborted()
    const name = basename(expected),
      pin = pins.inputs[name],
      path = sources[name]
    if (!path || !isAbsolute(path) || pin?.path !== expected || !pin.sha256)
      throw Error('Missing ' + mode + ' input · ' + name)
    const info = await lstat(path).catch(() => null)
    if (!info?.isFile() || info.size !== pin.bytes) throw Error('Invalid ' + mode + ' input · ' + name)
    records[name] = {path, bytes: pin.bytes, sha256: pin.sha256}
  }
  await sandbox(mode, signal, async cwd => {
    progress(mode === 'dna' ? 'Building DNA templates, posing controls and topology' : 'Measuring face controls')
    await runCharacterPython(script, [mode], {cwd, signal, input: JSON.stringify(records)})
    signal?.throwIfAborted()
    progress(mode === 'dna' ? 'Checking the DNA and posing files' : 'Checking the face control layout')
    // Verify all outputs before the first write. Only clean up files that
    // this invocation opened exclusively, never a caller's original files.
    const buffers = []
    for (const [i, key] of recipe.outputs.entries()) {
      signal?.throwIfAborted()
      buffers.push(verifiedOutput(key, await readFile(join(cwd, String(i)), {signal})))
    }
    const created = []
    try {
      for (const [i, path] of paths.entries()) {
        signal?.throwIfAborted()
        const file = await open(path, 'wx', 0o600)
        created.push(path)
        try {
          await file.writeFile(buffers[i], {signal})
        } finally {
          await file.close()
        }
      }
      signal?.throwIfAborted()
    } catch (error) {
      await Promise.allSettled(created.map(path => unlink(path)))
      throw error
    }
  })
}

export const checkDna = options => probe('dna', options)
export const checkHandles = options => probe('handles', options)
export const convertDna = job => prepare('dna', dna, job)
export const convertHandles = job => prepare('handles', handles, job)
