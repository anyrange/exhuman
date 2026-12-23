// Character authoring metadata is generated locally from a pinned set of
// data files. No asset-supplied imports, shader code or tools are executed.
import {execFile} from 'node:child_process'
import {lstat, open, readFile, unlink} from 'node:fs/promises'
import {basename, isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {type MaterialInstance, readInstance} from '../../engine/src/studio/material-instance.ts'
import {checkPython} from '../character-head/index.ts'
import {validate} from '../package-store.ts'
import {verifiedOutput, pythonFailure} from '../character-tools/results.ts'
import pins from '../character-pins.json' with {type: 'json'}
import recipe from './recipe.json' with {type: 'json'}
import type {Availability, Cancellable, ConvertJob, Paths, PinnedSource} from '../types.ts'

const script = fileURLToPath(new URL('convert.py', import.meta.url))
const inputs = [...recipe.inputs, ...recipe.direct]
const instanceNames = {
  base: 'MI_eye_eyeball_unified_MH_preset_left',
  rightBase: 'MI_eye_eyeball_unified_MH_preset_left_right',
  Left: 'MI_Eye_Left_MHC',
  Right: 'MI_Eye_Right_MHC',
  EyeShell: 'MI_eye_occlusion_unified',
  LacrimalFluid: 'MI_eye_lacrimal_fluid_unified',
}

export async function checkMaterials({signal}: Cancellable = {}): Promise<Availability> {
  const {available, reason} = await checkPython({signal, modules: []})
  return available ? {available} : {available, reason}
}

async function inputsFor(sources: Paths, signal?: AbortSignal) {
  const files: Record<string, [path: string, bytes: number, sha256: string]> = {},
    parameters: Record<string, MaterialInstance['parameters']> = {},
    instances: Record<string, MaterialInstance> = {}
  for (const path of inputs) {
    signal?.throwIfAborted()
    const name = basename(path),
      source = sources[name],
      pin = (pins.inputs as Record<string, PinnedSource>)[name]
    if (pin?.path !== path || !source || !isAbsolute(source)) throw Error('Missing material input · ' + name)
    const info = await lstat(source).catch(() => null)
    if (!info?.isFile() || info.size !== pin.bytes) throw Error('Invalid material input · ' + name)
    files[name] = [source, pin.bytes, pin.sha256]
  }
  for (const [key, asset] of Object.entries(instanceNames)) {
    const name = asset + '.uasset'
    const bytes = validate(
      await readFile(sources[name]!, {signal}),
      (pins.inputs as Record<string, PinnedSource>)[name]!,
    )
    const instance = readInstance(bytes)
    if (instance.asset !== asset) throw Error('Unexpected material instance.')
    if (key === 'EyeShell' || key === 'LacrimalFluid') instances[key] = instance
    else parameters[key] = instance.parameters
  }
  return {instances, job: {files, parameters, revision: pins.revision}}
}

function buildTables(python: string, job: object, signal?: AbortSignal): Promise<Record<string, string>> {
  // Send the private filenames through a pipe. The CLI accepts no paths
  // from the browser and Python can only return table data to its parent.
  return new Promise((resolve, reject) => {
    const options = {signal, windowsHide: true, timeout: 30000, maxBuffer: 256 * 1024}
    const child = execFile(python, ['-IB', script], options, (error, text, stderr) => {
      if (error) return reject(signal?.reason ?? pythonFailure('Material settings', {...error, stderr}))
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(Error('Invalid material converter response.'))
      }
    })
    child.stdin!.on('error', () => reject(signal?.reason ?? Error('Material table conversion interrupted.')))
    child.stdin!.end(JSON.stringify(job))
  })
}

export async function convertMaterials({sources, outputs, signal, progress = () => {}}: ConvertJob) {
  signal?.throwIfAborted()
  const paths = recipe.outputs.map(key => outputs[key]!)
  if (paths.some(path => !path || !isAbsolute(path)) || new Set(paths).size !== paths.length)
    throw Error('Provide a distinct staging file for every material table.')
  progress('Checking material instances and viewport settings')
  const {instances, job} = await inputsFor(sources, signal)
  const {available, python, reason} = await checkPython({signal, modules: []})
  if (!available) throw Error(reason)
  progress('Reading eye presets, material slots and assembly profiles')
  signal?.throwIfAborted()
  const tables = await buildTables(python!, job, signal)
  tables['Tables/portrait/eye-instances.json'] = JSON.stringify(instances, null, 2) + '\n'
  const buffers = recipe.outputs.map(key => verifiedOutput(key, Buffer.from(tables[key]!)))
  const created: string[] = []
  try {
    for (const [index, path] of paths.entries()) {
      signal?.throwIfAborted()
      const file = await open(path, 'wx', 0o600)
      created.push(path)
      try {
        await file.writeFile(buffers[index]!, {signal})
      } finally {
        await file.close()
      }
    }
    signal?.throwIfAborted()
  } catch (e) {
    await Promise.allSettled(created.map(path => unlink(path)))
    throw e
  }
}
