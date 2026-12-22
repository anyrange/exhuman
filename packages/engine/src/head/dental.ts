import {readRuntime} from '../epic/package-reader.ts'
import epicTables from '../epic/tables.ts'
import {createDentalModel, jointValues} from './dental-model.ts'
import {gunzipSync} from 'fflate'
import type {DentalModel, DentalModelInfo, HeadArchive, PatchState} from '../types/head.ts'
const info = epicTables['head/dental-model.json'] as DentalModelInfo,
  dimensions = 1198
let init: Promise<DentalModel> | null, runtime: DentalModel | undefined
export async function loadDental(): Promise<DentalModel> {
  if (!init)
    init = (async () => {
      const packed = await readRuntime('head/dental-model.bin')
      const decoded = globalThis.DecompressionStream
        ? new Uint8Array(
            await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
          )
        : gunzipSync(packed)
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', decoded))]
        .map(v => v.toString(16).padStart(2, '0'))
        .join('')
      if (hash !== info.sha256) throw Error('The dental model and solver versions differ.')
      if (info.inputs.reduce((sum, n) => sum + n, 0) !== dimensions) throw Error('Unexpected dental model layout.')
      return (runtime = createDentalModel(
        new Float32Array(decoded.buffer, decoded.byteOffset, decoded.byteLength / 4),
        info.inputs,
      ))
    })().catch(e => {
      init = null
      throw e
    })
  return init
}
export const dentalReady = (): boolean => !!runtime
export function dentalParameters(db: Pick<HeadArchive, 'patches'>, patches: PatchState[]): Float32Array {
  const result = new Float32Array(dimensions)
  let offset = 0
  for (const [i, p] of db.patches.entries()) {
    const weights = patches[p.index].weights
    if (p.id !== info.regions[i] || weights.length !== info.inputs[i]) throw Error('Mismatched dental identity region.')
    result.set(weights, offset)
    offset += weights.length
  }
  return result
}
export function dentalChannels(): (parameters: Float32Array, jawOpen: number | undefined) => Float32Array {
  let previous: Float32Array | undefined, pair: Float32Array
  const out = new Float32Array(jointValues)
  return (parameters, jawOpen) => {
    if (!runtime) throw Error('The dental preview is still loading.')
    if (!previous || parameters.length !== previous.length || parameters.some((x, i) => previous![i] !== x)) {
      pair = runtime(parameters)
      previous = Float32Array.from(parameters)
    }
    const amount = Math.fround(Math.min(1, Math.max(0, +jawOpen! || 0)))
    for (let i = 0; i < jointValues; i++) out[i] = pair[i] + Math.fround(amount * pair[i + jointValues])
    return out
  }
}
