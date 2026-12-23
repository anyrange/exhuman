// FRMA v1. The header describes aligned little-endian typed array slices.
// Keep numeric formatting stable for existing projects and content digests.
import {createHash} from 'node:crypto'
import {gzipSync} from 'fflate'
import type {BodyDna} from './dna.ts'

type BodyArray = Uint8Array | Int16Array | Uint16Array | Uint32Array | Float32Array

function descriptor(
  {meta, base, rawNames, jointNames, shapes, vertexCount, globalCount}: BodyDna,
  regionNames: string[],
) {
  const {jvR, jvC, jvV, jjR, jjC, jjV} = meta.joint_estimator
  const surface: number[][] = [],
    dependent = new Map<number, number[][]>()
  for (let i = 0; i < jvR.length; i++) if (jvV[i] === 1) surface.push([jvR[i], jvC[i]])
  for (let i = 0; i < jjR.length; i++) if (jjR[i] !== jjC[i]) dependent.set(jjC[i], [])
  for (let i = 0; i < jjR.length; i++) dependent.get(jjC[i])?.push([jjR[i], jjV[i]])
  // Resolve axis endpoints left unspecified by the source measurements.
  const ends = [0, 0]
  for (let i = 1; i < vertexCount; i++) {
    if (base[3 * i + 1] < base[3 * ends[0] + 1]) ends[0] = i
    if (base[3 * i + 1] > base[3 * ends[1] + 1]) ends[1] = i
  }
  const contours = meta.contours.map(c =>
    c.type === 'Axis' ? {...c, vertex: c.vertex.map((v, i) => (v < 0 ? ends[i] : v))} : c,
  )
  return {
    version: 1,
    upstream: meta.model_version,
    vertexCount,
    boneCount: jointNames.length,
    rawNames,
    shapeCount: shapes.length,
    jointNames,
    globalCount,
    contours,
    hierarchy: meta.solve_hierarchy,
    keypoints: meta.keypoints,
    surface,
    dependent: [...dependent].sort(([a], [b]) => a - b),
    regionNames,
    arrays: {} as Record<string, [code: string, offset: number, length: number]>,
  }
}

function json(value: unknown): string {
  // Legacy v1 writes 0 < |x| < 1e-4 as scientific notation with at least
  // two exponent digits. Do this only for numeric fields, never for strings.
  if (Array.isArray(value)) return '[' + value.map(json).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .map(([key, v]) => JSON.stringify(key) + ':' + json(v))
        .join(',') +
      '}'
    )
  if (typeof value === 'number' && value !== 0 && Math.abs(value) < 1e-4)
    return value.toExponential().replace(/e-(\d)$/, 'e-0$1')
  return JSON.stringify(value)
}

const codes = new Map<unknown, string>([
  [Uint8Array, 'u1'],
  [Int16Array, 'i2'],
  [Uint16Array, 'u2'],
  [Uint32Array, 'u4'],
  [Float32Array, 'f4'],
])
const align = (n: number) => (n + 3) & ~3

export function encodeBody(dna: BodyDna, arrays: Record<string, BodyArray>, regionNames: string[]) {
  const header = descriptor(dna, regionNames)
  let size = 0
  for (const [key, data] of Object.entries(arrays)) {
    size = align(size)
    header.arrays[key] = [codes.get(data.constructor)!, size, data.length]
    size += data.byteLength
  }
  const text = Buffer.from(json(header))
  const start = 8 + align(text.length)
  const out = Buffer.alloc(start + size)
  out.write('FRMA')
  out.writeUInt32LE(text.length, 4)
  out.set(text, 8)
  for (const [key, data] of Object.entries(arrays)) {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    out.set(bytes, start + header.arrays[key][1])
  }
  // Compare the entire uncompressed payload with the previous development
  // converter, including every skeleton transform and all sparse weights.
  if (
    createHash('sha256').update(out).digest('hex') !==
    '9d026cf90e634d18f8049bb7becc7dd3bd1922589b3d2ce102c87bc150a79198'
  )
    throw Error('Body archive did not match the reference model.')
  return gzipSync(out, {level: 5, mtime: 0})
}
