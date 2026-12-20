import {readRuntime} from '../epic/package-reader.ts'
// The PCA rig defines the LOD 0 diagonals. Combined DNA defines the three
// lower levels. Triangulation never depends on the current sculpt.
import {gunzipSync} from 'fflate'
import {fingerprint} from './source.ts'
import {lodCounts} from './binary.ts'
import {assembly} from '../dna/archive.ts'
import {transfer} from '../dna/geometry.ts'
import type {CreatorRoot} from '../types/state.ts'
const sha = '3f49a9020fda5464d3e9b7cd4ef182cae376f2f93b9329e6121548b646118b23'
let pending: Promise<Array<Uint16Array | null>> | null
async function topology(): Promise<Array<Uint16Array | null>> {
  const bytes = await readRuntime('epic/state-lods.bin')
  const data = gunzipSync(bytes)
  if ((await fingerprint(data)) !== sha) throw Error('Incorrect body normal topology.')
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let p = 0
  const rows: Array<Uint16Array | null> = [null]
  while (p < data.length) {
    const n = dv.getUint32(p, true)
    p += 4
    rows.push(new Uint16Array(data.buffer, data.byteOffset + p, n))
    p += 2 * n
  }
  return rows
}
export async function bodyNormals(
  b: CreatorRoot,
  positions: ArrayLike<number>,
): Promise<{normals: Float32Array; lods: number[]}> {
  pending ??= topology().catch(e => {
    pending = null
    throw e
  })
  const [faces, a] = await Promise.all([pending, assembly()])
  const cm = Float32Array.from(positions, v => v * 100)
  const normals = new Float32Array(3 * lodCounts.reduce((sum, v) => sum + v, 0))
  let k = 0
  for (let lod = 0; lod < 4; lod++) {
    const layer = b.native!.archiveNormals(lod, lod ? transfer(a, lod, cm) : cm, faces[lod])
    normals.set(layer, k)
    k += layer.length
  }
  return {normals, lods: lodCounts}
}
