// Node-only surface adapter. Companion selects the sources, staging paths and
// interpreter. No paths, commands or texture metadata come from a project.
import {lstat, mkdtemp, open, readFile, rm, unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename, isAbsolute, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {stageDecoder, runCharacterPython} from '../character-grooms/decoder.ts'
import {verifiedOutput} from '../character-tools/results.ts'
import pins from '../character-pins.json' with {type: 'json'}
import recipe from './recipe.json' with {type: 'json'}
import type {Availability, Cancellable, ConvertJob, Paths, Pin, PinnedSource} from '../types.ts'

const script = fileURLToPath(new URL('convert.py', import.meta.url))
async function withDecoder<A>(signal: AbortSignal | undefined, work: (cwd: string) => Promise<A>) {
  signal?.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'exhuman-surfaces-'))
  try {
    await stageDecoder(cwd)
    signal?.throwIfAborted()
    return await work(cwd)
  } finally {
    await rm(cwd, {recursive: true, force: true, maxRetries: 3})
  }
}

export async function checkSurfaces({signal}: Cancellable = {}): Promise<Availability> {
  try {
    await withDecoder(signal, cwd => runCharacterPython(script, ['--check'], {cwd, signal}))
    return {available: true}
  } catch (error) {
    signal?.throwIfAborted()
    return {
      available: false,
      reason: (error as Error).message.startsWith('Set EXH_')
        ? (error as Error).message
        : 'Materials require the licensed Oodle decoder and Python with NumPy, SciPy and WebP-enabled Pillow.',
    }
  }
}

async function conversionInputs(sources: Paths, signal?: AbortSignal) {
  const inputs: Record<string, Pin & {path: string}> = {}
  for (const path of recipe.inputs) {
    signal?.throwIfAborted()
    const key = basename(path),
      pin = (pins.inputs as Record<string, PinnedSource>)[key],
      source = sources[key]
    if (!pin?.sha256 || pin.path !== path || !source || !isAbsolute(source))
      throw Error('Missing surface input · ' + key)
    const info = await lstat(source).catch(() => null)
    if (!info?.isFile() || info.size !== pin.bytes) throw Error('Invalid surface input · ' + key)
    // The worker checks the digest of the exact bytes it will decode.
    inputs[key] = {path: source, bytes: pin.bytes, sha256: pin.sha256}
  }
  return inputs
}

export async function convertSurfaces({sources, outputs, signal, progress = () => {}}: ConvertJob) {
  signal?.throwIfAborted()
  const paths = recipe.outputs.map(key => outputs[key]!)
  if (paths.some(path => !path || !isAbsolute(path)) || new Set(paths).size !== paths.length)
    throw Error('Expected a distinct staging path for each surface.')
  const inputs = await conversionInputs(sources, signal)
  await withDecoder(signal, async cwd => {
    progress('Preparing eye textures, makeup masks, lashes and dental materials')
    const input = JSON.stringify({inputs, outputs: recipe.outputs})
    await runCharacterPython(script, [], {cwd, signal, input})
    signal?.throwIfAborted()
    progress('Verifying surface files and texture metadata')
    // Check the entire batch before publishing any output. Never overwrite
    // an existing file, even if the staging path changed during conversion.
    const buffers: Buffer[] = []
    for (const [i, key] of recipe.outputs.entries()) {
      const data = await readFile(join(cwd, String(i)), {signal})
      buffers.push(verifiedOutput(key, data))
    }
    const created: string[] = []
    try {
      for (const [i, path] of paths.entries()) {
        signal?.throwIfAborted()
        const file = await open(path, 'wx', 0o600)
        created.push(path)
        try {
          await file.writeFile(buffers[i]!, {signal})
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
