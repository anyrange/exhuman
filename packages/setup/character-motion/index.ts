// The installer provides verified local sources and fresh staging paths.
// Validate the entire generated clip and tables before staging any file.
import {execFile} from 'node:child_process'
import {lstat, open, rm} from 'node:fs/promises'
import {isAbsolute, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {checkPython} from '../character-head/index.ts'
import {conversionEnv} from '../character-tools/python.ts'
import {createHash} from 'node:crypto'
import {SetupError} from '../character-download.ts'
import {packArchive} from '../character-tools/archive.ts'
import {type ProcessFailure, verifiedOutput, pythonFailure} from '../character-tools/results.ts'
import pins from '../character-pins.json' with {type: 'json'}
import files from '../pack-files.json' with {type: 'json'}
import type {Availability, Cancellable, ConvertJob, PackFile, PinnedSource} from '../types.ts'

const program = fileURLToPath(new URL('./convert.py', import.meta.url))
const run = promisify(execFile)
const recipe = pins.groups.motion
const clipKey = 'Runtime/motion/Idle.fmo'
const rawBytes = 2359720
const rawHash = '2b19ab85d9ab1381a5859a7aef5582ccde2af4aa526fa09fb915cbdf392f61e4'
const partSize = (key: string) => (key === clipKey ? rawBytes : (files as Record<string, PackFile>)[key]!.bytes)
const size = recipe.outputs.reduce((sum, key) => sum + partSize(key), 0)
const runtime = (signal?: AbortSignal) => checkPython({signal, modules: ['numpy']})

export function motionParts(data: Buffer) {
  if (data.length !== size)
    throw new SetupError(
      'Standing motion returned ' + data.length + ' bytes, expected ' + size + '. Verified downloads were kept.',
    )
  let offset = 0
  return recipe.outputs.map(key => {
    const start = offset
    offset += partSize(key)
    const bytes = data.subarray(start, offset)
    if (key !== clipKey) return verifiedOutput(key, bytes)
    const hash = createHash('sha256').update(bytes).digest('hex')
    if (hash !== rawHash)
      throw new SetupError(
        'Standing motion data differed before compression on ' +
          process.platform +
          ' ' +
          process.arch +
          '. SHA-256 ' +
          hash +
          '. Verified downloads were kept.',
      )
    return verifiedOutput(key, packArchive(bytes, 5))
  })
}

export async function checkMotion({signal}: Cancellable = {}): Promise<Availability> {
  const {available, reason} = await runtime(signal)
  return available ? {available} : {available, reason}
}

export async function convertMotion({sources, outputs, signal, progress = () => {}}: ConvertJob) {
  signal?.throwIfAborted()
  const destinations = new Set()
  for (const key of recipe.outputs) {
    const path = outputs?.[key]
    if (
      !path ||
      !isAbsolute(path) ||
      destinations.has(resolve(path)) ||
      (await lstat(path).catch(e => {
        if (e.code !== 'ENOENT') throw e
      }))
    )
      throw Error('Expected a new, distinct motion staging path for ' + key)
    destinations.add(resolve(path))
  }
  const inputs: Record<string, [path: string, bytes: number, sha256: string]> = {}
  for (const name of recipe.inputs) {
    const path = sources?.[name],
      pin = (pins.inputs as Record<string, PinnedSource>)[name]!
    if (!path || !isAbsolute(path)) throw Error('Missing motion input: ' + name)
    const info = await lstat(path)
    if (!info.isFile() || info.size !== pin.bytes) throw Error('Incompatible motion input: ' + name)
    inputs[name] = [path, pin.bytes, pin.sha256]
  }
  const {available, reason, python} = await runtime(signal)
  if (!available) throw Error(reason)
  progress('Building the standing motion and retargeting tables')
  signal?.throwIfAborted()
  // Keep local paths off the command line. Python returns a bounded stream
  // in recipe order, with part lengths defined by the installed format.
  const task = run(python!, ['-IB', program], {
    signal,
    env: conversionEnv(),
    windowsHide: true,
    timeout: 180000,
    encoding: 'buffer',
    maxBuffer: size + 65536,
  })
  task.child.stdin!.on('error', () => {}) // Early exit rejects task itself.
  task.child.stdin!.end(JSON.stringify({sources: inputs, outputs: recipe.outputs, clip: files[clipKey]}))
  let data: Buffer
  try {
    data = (await task).stdout
  } catch (error) {
    signal?.throwIfAborted()
    throw pythonFailure('Standing motion', error as ProcessFailure)
  }
  progress('Checking the clip and motion tables')
  signal?.throwIfAborted()
  const parts = motionParts(data)
  const created: string[] = []
  try {
    for (const [index, part] of parts.entries()) {
      const path = outputs[recipe.outputs[index]!]!
      signal?.throwIfAborted()
      const file = await open(path, 'wx', 0o600)
      created.push(path)
      try {
        await file.writeFile(part, {signal})
      } finally {
        await file.close()
      }
    }
    signal?.throwIfAborted()
  } catch (error) {
    await Promise.all(created.map(path => rm(path, {force: true})))
    throw error
  }
}
