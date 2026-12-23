// Palette, eye and material parameters. No import, shader or tool that an asset names is ever run.
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import pins from '../character-pins.json' with {type: 'json'}
import {validate} from '../package-store.ts'
import {type PythonConverter, asRows, pinnedInputs} from '../python-converter.ts'
import {verifiedOutput} from '../results.ts'
import {sourcePin} from '../source-pins.ts'
import type {Paths} from '../types.ts'
import {type MaterialInstance, readInstance} from './material-instance.ts'

const {inputs, outputs} = pins.groups.materials
const instancesKey = 'Tables/portrait/eye-instances.json'
/** The instances whose parameters the script reads. */
const parameterAssets = {
  base: 'MI_eye_eyeball_unified_MH_preset_left',
  rightBase: 'MI_eye_eyeball_unified_MH_preset_left_right',
  Left: 'MI_Eye_Left_MHC',
  Right: 'MI_Eye_Right_MHC',
}
/** The instances that become a table as they are. */
const instanceAssets = {EyeShell: 'MI_eye_occlusion_unified', LacrimalFluid: 'MI_eye_lacrimal_fluid_unified'}

async function readInstances(assets: Readonly<Record<string, string>>, sources: Paths) {
  const instances: Record<string, MaterialInstance> = {}
  for (const [key, asset] of Object.entries(assets)) {
    const name = asset + '.uasset'
    const path = sources[name]
    if (!path) throw Error('Missing converter input ' + name)
    const instance = readInstance(validate(await readFile(path), sourcePin(name)))
    if (instance.asset !== asset) throw Error('Unexpected material instance.')
    instances[key] = instance
  }
  return instances
}

export const materials: PythonConverter = {
  preparing: 'Checking material instances and viewport settings',
  runs: async ({sources}) => {
    const files = asRows(await pinnedInputs(inputs, sources))
    const instances = Object.entries(await readInstances(parameterAssets, sources))
    const parameters = Object.fromEntries(instances.map(([key, instance]) => [key, instance.parameters]))
    return [
      {
        step: 'Reading eye presets, material slots and assembly profiles',
        script: fileURLToPath(new URL('convert.py', import.meta.url)),
        input: JSON.stringify({files, parameters, revision: pins.revision}),
        timeout: 30000,
        maxOutput: 256 * 1024,
      },
    ]
  },
  outputs: async ([result], {sources}) => {
    const tables = JSON.parse(result?.stdout.toString() ?? '{}') as Record<string, string>
    tables[instancesKey] = JSON.stringify(await readInstances(instanceAssets, sources), null, 2) + '\n'
    return new Map(outputs.map(key => [key, verifiedOutput(key, Buffer.from(tables[key] ?? ''))]))
  },
}
