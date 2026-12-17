// @ts-nocheck -- phase-1 untyped; remove when typed (batch B06)
import {readRuntime} from '../epic/package-reader.ts'
import epicTables from '../epic/tables.ts'
import {createDentalModel, jointValues} from './dental-model.ts'
import {gunzipSync} from 'fflate'
const info = epicTables['head/dental-model.json'],
  dimensions = 1198
let init, runtime
export async function loadDental() {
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
export const dentalReady = () => !!runtime
export function dentalParameters(db, patches) {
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
export function dentalChannels() {
  let previous, pair
  const out = new Float32Array(jointValues)
  return (parameters, jawOpen) => {
    if (!runtime) throw Error('The dental preview is still loading.')
    if (!previous || parameters.length !== previous.length || parameters.some((x, i) => previous[i] !== x)) {
      pair = runtime(parameters)
      previous = Float32Array.from(parameters)
    }
    const amount = Math.fround(Math.min(1, Math.max(0, +jawOpen || 0)))
    for (let i = 0; i < jointValues; i++) out[i] = pair[i] + Math.fround(amount * pair[i + jointValues])
    return out
  }
}
