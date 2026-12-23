// The skull surfaces for the tissue simulation. Archive members stay in memory.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {inflateRawSync} from 'node:zlib'
import {deflateSync} from 'fflate'
import {MeshoptSimplifier} from 'meshoptimizer'
import type {AnatomyMember} from './anatomy-source.ts'

export interface AnatomyPart {
  readonly name: string
  readonly vertices: number[][]
  readonly indices: number[]
}

const folder = 'isa_BP3D_4.0_obj_99/'
/** The bytes to fetch for a member: its compressed data with room for its header, whose size varies. */
export const memberRange = ({offset, compressed}: AnatomyMember) => ({start: offset, bytes: compressed + 181})

/** The verified OBJ text of a member from its bytes in the archive. */
export function unpackMember({id, compressed, sha256}: AnatomyMember, record: Buffer): string {
  assert.equal(record.readUInt32LE(0), 0x04034b50, 'Wrong ZIP record, check release')
  const nameLength = record.readUInt16LE(26)
  const start = 30 + nameLength + record.readUInt16LE(28)
  assert.equal(record.toString('utf8', 30, 30 + nameLength), folder + id + '.obj')
  const bytes = inflateRawSync(record.subarray(start, start + compressed), {maxOutputLength: 4000000})
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, id)
  return bytes.toString()
}

export function parseObj(name: string, text: string): AnatomyPart {
  const vertices: number[][] = []
  const indices: number[] = []
  for (const line of text.split('\n')) {
    const words = line.trim().split(/\s+/).slice(1)
    if (line.startsWith('v ')) vertices.push(words.map(Number))
    if (line.startsWith('f ')) {
      assert.equal(words.length, 3)
      indices.push(...words.map(word => parseInt(word, 10) - 1))
    }
  }
  assert.ok(indices.every(i => i >= 0 && i < vertices.length))
  return {name, vertices, indices}
}

/** Solves four linear equations, each a row of five numbers, by elimination. */
function solve(rows: number[][]) {
  for (let i = 0; i < 4; i++) {
    const pivot = rows[i][i]
    for (let j = i; j < 5; j++) rows[i][j] /= pivot
    for (let k = 0; k < 4; k++) {
      if (k === i) continue
      const scale = rows[k][i]
      for (let j = i; j < 5; j++) rows[k][j] -= scale * rows[i][j]
    }
  }
  return rows.map(row => row[4])
}

/** The centre of an eye: an algebraic sphere fit to one sclera. The right one also has vertices of the left. */
function eyeCentre({vertices}: AnatomyPart, side: 1 | -1) {
  const rows = Array.from({length: 4}, () => [0, 0, 0, 0, 0])
  for (const [x, y, z] of vertices) {
    if (x * side <= 0) continue
    const v = [2 * x, 2 * y, 2 * z, 1, x * x + y * y + z * z]
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) rows[i][j] += v[i] * v[j]
  }
  return solve(rows).slice(0, 3)
}

/** The source repeats positions at hard normal seams. Simplification needs one vertex for each. */
function weld(vertices: readonly number[][]) {
  const welded: number[][] = []
  const lookup = new Map<string, number>()
  const ids = vertices.map(v => {
    const key = v.join(',')
    const known = lookup.get(key)
    if (known !== undefined) return known
    lookup.set(key, welded.length)
    welded.push(v)
    return welded.length - 1
  })
  return {welded, ids}
}

/** A part as its vertex count and its packed positions (1/256 units) and triangles. */
function pack({name, vertices, indices}: AnatomyPart, place: (v: number[]) => number[]): [number, string] {
  const {welded, ids} = weld(vertices)
  const points = Float32Array.from(welded.flatMap(place))
  const source = Uint32Array.from(indices, i => ids[i])
  // Collapsing the small canals in either maxilla introduces duplicate edges.
  // Retain those two meshes at original resolution.
  const target = 3 * Math.max(120, Math.floor(indices.length / 12))
  const triangles = name.endsWith('Maxilla')
    ? source
    : MeshoptSimplifier.simplify(source, points, 3, target, 0.22, ['ErrorAbsolute'])[0]
  const [remap, count] = MeshoptSimplifier.compactMesh(triangles)
  assert.ok(count < 65536 && points.every(x => Math.abs(x) < 127))
  const buffer = Buffer.alloc(2 * (count * 3 + triangles.length))
  for (let i = 0; i < remap.length; i++) {
    if (remap[i] >= count) continue
    for (let j = 0; j < 3; j++) buffer.writeInt16LE(Math.round(points[3 * i + j] * 256), 6 * remap[i] + 2 * j)
  }
  for (let j = 0; j < triangles.length; j++) buffer.writeUInt16LE(triangles[j], 6 * count + 2 * j)
  return [count, Buffer.from(deflateSync(buffer, {level: 9})).toString('base64')]
}

/** The atlas file from every part, in the order of `anatomyMembers`: both sclerae, then the bones. */
export async function convertAtlas([left, right, ...bones]: readonly AnatomyPart[]): Promise<Buffer> {
  const a = eyeCentre(left, 1)
  const b = eyeCentre(right, -1)
  const [cx, cy, cz] = a.map((x, i) => (x + b[i]) / 2)
  await MeshoptSimplifier.ready
  const place = ([x, y, z]: number[]) => [x - cx, z - cz, cy - y]
  return Buffer.from(JSON.stringify(Object.fromEntries(bones.map(part => [part.name, pack(part, place)]))))
}
