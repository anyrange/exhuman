// Read one publisher-pinned DNA 2.4 body. This is separate from the editor’s
// DNA 2.5 import for arbitrary user files. Validate the complete input before
// using any section lengths, vector counts or JSON in it.
import {createHash} from 'node:crypto'

export const bodyInput = Object.freeze({
  bytes: 65123071,
  sha256: 'a3e2041d6b3f283de63a81a0473788213cdf1074090c51e88dd7ba56c33e4803',
})

/** The parts of the DNA's JSON metadata that the converter reads. */
export interface BodyMeta {
  joint_estimator: Record<'jvR' | 'jvC' | 'jvV' | 'jjR' | 'jjC' | 'jjV', number[]>
  model_version: unknown
  contours: {type: string; vertex: number[]}[]
  solve_hierarchy: unknown
  keypoints: unknown
  part_weights: Record<string, [number, number][]>
}

/** One joint group: how much each input column moves each output row. */
export interface WeightGroup {
  cols: ArrayLike<number>
  rows: ArrayLike<number>
  values: ArrayLike<number>
}

export type BodyDna = ReturnType<typeof decodeBody>

/** A reader over one section of the file; every number is big-endian. */
class Layer {
  data: Buffer
  offset: number
  constructor(bytes: Buffer) {
    this.data = bytes
    this.offset = 0
  }
  take(length: number) {
    const start = this.offset
    this.offset += length
    if (this.offset > this.data.length) throw Error('Body DNA section ended early.')
    return this.data.subarray(start, this.offset)
  }
  u16() {
    const n = this.data.readUInt16BE(this.offset)
    this.offset += 2
    return n
  }
  u32() {
    const n = this.data.readUInt32BE(this.offset)
    this.offset += 4
    return n
  }
  text() {
    return this.take(this.u32()).toString('utf8')
  }
  names() {
    return Array.from({length: this.u32()}, () => this.text())
  }
  array<T extends Uint16Array | Uint32Array | Float32Array>(Type: {
    new (length: number): T
    BYTES_PER_ELEMENT: number
  }) {
    const width = Type.BYTES_PER_ELEMENT,
      n = this.u32()
    const bytes = this.take(n * width)
    const out = new Type(n)
    const little = Buffer.from(out.buffer)
    little.set(bytes)
    if (width === 4) little.swap32()
    else little.swap16()
    return out
  }
  indices() {
    return this.array(Uint16Array)
  }
  vertexIds() {
    return this.array(Uint32Array)
  }
  floats() {
    return this.array(Float32Array)
  }
  xyz() {
    const x = this.floats(),
      y = this.floats(),
      z = this.floats()
    const points = new Float32Array(3 * x.length)
    for (let i = 0; i < x.length; i++) {
      points[i * 3] = x[i]
      points[i * 3 + 1] = y[i]
      points[i * 3 + 2] = z[i]
    }
    return points
  }
  skip(width: number) {
    this.take(width * this.u32())
  }
}

function descriptor(r: Layer): BodyMeta {
  r.text()
  r.take(6)
  for (let n = r.u32(); n > 0; n--) {
    if (r.text() === 'pca_model') return JSON.parse(r.text())
    r.skip(1)
  }
  throw Error('Missing body model metadata.')
}

function definition(r: Layer) {
  // LOD lists for joints, shape channels, animated maps and meshes.
  for (let i = 0; i < 4; i++) {
    r.skip(2)
    for (let n = r.u32(); n > 0; n--) r.skip(2)
  }
  const gui = r.names(),
    rawNames = r.names(),
    jointNames = r.names()
  r.names()
  r.names()
  r.names()
  r.skip(2)
  r.skip(2)
  const parents = Int16Array.from(r.indices())
  parents[0] = -1
  return {
    jointNames,
    rawNames,
    globalCount: gui.length - rawNames.length,
    parents,
    translation: r.xyz(),
    rotation: r.xyz(),
  }
}

function behavior(r: Layer, def: {rawNames: string[]; globalCount: number}) {
  r.u16()
  const inputs = r.indices(),
    outputs = r.indices()
  r.skip(4)
  r.skip(4)
  const slopes = r.floats()
  r.skip(4)
  const controls = def.rawNames.length
  const globalBasis = new Float32Array(controls * def.globalCount)
  for (let i = 0; i < inputs.length; i++)
    if (inputs[i] >= controls) globalBasis[outputs[i] * def.globalCount + inputs[i] - controls] += slopes[i]
  r.skip(2)
  r.skip(2)
  r.skip(4)
  r.u16()
  r.u16()
  const groups: WeightGroup[] = []
  for (let n = r.u32(); n > 0; n--) {
    const levels = r.indices(),
      cols = r.indices(),
      rows = r.indices(),
      values = r.floats()
    groups.push({cols, rows: rows.subarray(0, levels[0]), values})
    r.skip(2)
  }
  r.skip(2)
  const raw = r.indices(),
    channels = r.indices()
  const targetIds = new Map<number, number>()
  for (let j = 0; j < raw.length; j++) targetIds.set(channels[j], raw[j])
  return {globalBasis, groups, targetIds}
}

function geometry(r: Layer) {
  r.u32()
  r.u32()
  const base = r.xyz(),
    u = r.floats(),
    v = r.floats()
  r.skip(4)
  r.skip(4)
  r.skip(4) // Normals are calculated in the editor.
  const positions = r.vertexIds(),
    texcoords = r.vertexIds()
  r.skip(4)
  const faces = new Uint32Array(4 * r.u32())
  for (let i = 0; i < faces.length; i += 4) {
    if (r.u32() !== 4) throw Error('Body DNA requires quads.')
    for (let j = i; j < i + 4; j++) faces[j] = r.u32()
  }
  const limit = r.u16(),
    vertexCount = r.u32()
  const ids = new Uint16Array(limit * vertexCount),
    w = new Float32Array(ids.length)
  const offsets = new Uint32Array(vertexCount + 1)
  for (let i = 0, cursor = 0; i < vertexCount; i++) {
    const weights = r.floats(),
      joints = r.indices()
    const order = Array.from(weights.keys()).sort((a, b) => weights[b] - weights[a])
    for (const k of order) {
      ids[cursor] = joints[k]
      w[cursor++] = weights[k]
    }
    offsets[i + 1] = cursor
  }
  const used = offsets[vertexCount]
  const skin = {jointIds: ids.subarray(0, used), weights: w.subarray(0, used), offsets}
  const shapes = Array.from({length: r.u32()}, () => ({delta: r.xyz(), vertices: r.vertexIds(), channel: r.u16()}))
  return {base, u, v, positions, texcoords, faces, vertexCount, skin, shapes}
}

export function decodeBody(bytes: Buffer) {
  if (bytes.length !== bodyInput.bytes || createHash('sha256').update(bytes).digest('hex') !== bodyInput.sha256)
    throw Error('This package requires the verified UE 5.9 body_model.dna.')
  const r = new Layer(bytes),
    layers = {} as Record<string, Layer>
  r.take(7)
  for (let i = r.u32(); i > 0; i--) {
    const name = r.take(4).toString('ascii')
    r.u32()
    const start = r.u32()
    layers[name] = new Layer(bytes.subarray(start, start + r.u32()))
  }
  const meta = descriptor(layers.desc),
    def = definition(layers.defn)
  return {meta, ...def, ...behavior(layers.bhvr, def), ...geometry(layers.geom)}
}
