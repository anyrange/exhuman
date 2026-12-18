import {readRuntime} from './package-reader.ts'
import {applySkin4, topology} from '../math/mesh.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {LoadEpicOptions} from '../types/B01.ts'

async function decompress(buf: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  if (globalThis.DecompressionStream) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).arrayBuffer()
  }
  const {gunzipSync} = await import('fflate')
  return gunzipSync(buf).buffer as ArrayBuffer
}
export async function readEpic({
  bytes,
  onProgress = () => {},
}: Pick<LoadEpicOptions, 'bytes' | 'onProgress'> = {}): Promise<EpicArchive> {
  const compressed = bytes || (await readRuntime('epic/form-v1.bin', {onProgress: p => onProgress(0.72 * p)}))
  onProgress(0.74)
  const buffer = await decompress(compressed),
    view = new DataView(buffer)
  if (view.getUint32(0) !== 0x46524d41) throw new Error('Invalid body archive')
  onProgress(0.87)
  const length = view.getUint32(4, true),
    start = 8 + ((length + 3) & ~3)
  const data: EpicArchive & Record<string, unknown> = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 8, length)),
  )
  if (data.version !== 1) throw new Error('Unsupported archive revision')
  const types = {f4: Float32Array, u4: Uint32Array, i2: Int16Array, u2: Uint16Array, u1: Uint8Array}
  for (const [key, [type, offset, count]] of Object.entries(data.arrays)) {
    data[key] = new types[type](buffer, start + offset, count)
  }
  const {quads, base, baseIndex, regionNames, vertexCount} = data
  const indices = new Uint32Array((6 * quads.length) / 4)
  for (let i = 0, j = 0; i < quads.length; i += 4, j += 6) {
    const flip = data.diagonal?.[i >> 2] || 0
    indices[j] = quads[i]
    indices[j + 1] = quads[i + 1]
    indices[j + 2] = quads[i + 2 + flip]
    indices[j + 3] = quads[i + flip]
    indices[j + 4] = quads[i + 2]
    indices[j + 5] = quads[i + 3]
  }
  data.indices = indices
  data.triangles = Uint32Array.from(indices, i => baseIndex[i])
  data.anchor = Float32Array.from(base, x => x * 0.01)
  data.regions = Object.fromEntries(
    regionNames.map((name, i) => [
      name,
      Float32Array.from(data.masks.subarray(i * vertexCount, (i + 1) * vertexCount), w => w / 255),
    ]),
  )
  data.topology = topology(vertexCount, data.triangles)
  Object.assign(data, applySkin4(data))
  onProgress(0.95)
  return data
}
