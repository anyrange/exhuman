// Small readers for the files the golden gate compares: PNG pixels, ZIP entries
// (project bundles) and GLB structure. No dependencies, so the harness runs
// unchanged against any tree.
import {createHash} from 'node:crypto'
import {inflateRawSync, inflateSync} from 'node:zlib'

export interface Pixels {
  width: number
  height: number
  /** RGBA, 8 bits per channel. */
  data: Uint8Array
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** Decode a non-interlaced 8-bit PNG (grey, grey+alpha, RGB, RGBA or palette) to RGBA. */
export function decodePng(bytes: Uint8Array): Pixels {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('not a PNG file')
  let offset = 8
  let width = 0
  let height = 0
  let depth = 0
  let colorType = 0
  let interlace = 0
  let palette: Buffer | undefined
  let transparency: Buffer | undefined
  const idat: Buffer[] = []
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.toString('latin1', offset + 4, offset + 8)
    const body = buf.subarray(offset + 8, offset + 8 + length)
    offset += 12 + length
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      depth = body[8]!
      colorType = body[9]!
      interlace = body[12]!
    } else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') transparency = body
    else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
  }
  if (depth !== 8 || interlace !== 0) throw new Error(`unsupported PNG: depth ${depth}, interlace ${interlace}`)
  const channels = ({0: 1, 2: 3, 3: 1, 4: 2, 6: 4} as Record<number, number>)[colorType]
  if (!channels) throw new Error(`unsupported PNG color type ${colorType}`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const rows = new Uint8Array(height * stride)
  let prev = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const out = rows.subarray(y * stride, (y + 1) * stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels]! : 0
      const b = prev[x]!
      const c = x >= channels ? prev[x - channels]! : 0
      let value = line[x]!
      if (filter === 1) value += a
      else if (filter === 2) value += b
      else if (filter === 3) value += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`)
      out[x] = value & 255
    }
    prev = out
  }
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const s = i * channels
    const d = i * 4
    if (colorType === 6) data.set(rows.subarray(s, s + 4), d)
    else if (colorType === 2) {
      data.set(rows.subarray(s, s + 3), d)
      data[d + 3] = 255
    } else if (colorType === 0 || colorType === 4) {
      data[d] = data[d + 1] = data[d + 2] = rows[s]!
      data[d + 3] = colorType === 4 ? rows[s + 1]! : 255
    } else {
      const index = rows[s]!
      data.set(palette!.subarray(index * 3, index * 3 + 3), d)
      data[d + 3] = transparency && index < transparency.length ? transparency[index]! : 255
    }
  }
  return {width, height, data}
}

export interface PixelDiff {
  sameSize: boolean
  /** Fraction of pixels whose largest channel difference exceeds the threshold. */
  over: number
  /** Mean absolute channel difference, in 0..255 units. */
  mean: number
  max: number
  /** The tile (TILE × TILE pixels) with the largest mean difference, so a small local change cannot hide in the average. */
  tile: {x: number; y: number; mean: number}
}

/** Edge of a comparison tile in pixels. */
export const TILE = 32

export function diffPixels(a: Pixels, b: Pixels, threshold = 3): PixelDiff {
  if (a.width !== b.width || a.height !== b.height)
    return {sameSize: false, over: 1, mean: 255, max: 255, tile: {x: 0, y: 0, mean: 255}}
  let over = 0
  let sum = 0
  let max = 0
  const pixels = a.width * a.height
  const columns = Math.ceil(a.width / TILE)
  const tiles = new Float64Array(columns * Math.ceil(a.height / TILE))
  for (let i = 0; i < pixels; i++) {
    let worst = 0
    const tile = Math.floor(Math.floor(i / a.width) / TILE) * columns + Math.floor((i % a.width) / TILE)
    for (let c = 0; c < 4; c++) {
      const delta = Math.abs(a.data[i * 4 + c]! - b.data[i * 4 + c]!)
      sum += delta
      tiles[tile]! += delta
      if (delta > worst) worst = delta
    }
    if (worst > threshold) over++
    if (worst > max) max = worst
  }
  const tile = {x: 0, y: 0, mean: 0}
  for (const [index, total] of tiles.entries()) {
    const x = index % columns
    const y = Math.floor(index / columns)
    const size = Math.min(TILE, a.width - x * TILE) * Math.min(TILE, a.height - y * TILE)
    const mean = total / (size * 4)
    if (mean > tile.mean) Object.assign(tile, {x: x * TILE, y: y * TILE, mean})
  }
  return {sameSize: true, over: over / pixels, mean: sum / (pixels * 4), max, tile}
}

export const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')

/** Read every entry of a ZIP file (stored or deflated). */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = buf.length - 22
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a ZIP file')
  const count = buf.readUInt16LE(end + 10)
  let offset = buf.readUInt32LE(end + 16)
  const files = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('bad ZIP central directory')
    const method = buf.readUInt16LE(offset + 10)
    const compressed = buf.readUInt32LE(offset + 20)
    const nameLength = buf.readUInt16LE(offset + 28)
    const extraLength = buf.readUInt16LE(offset + 30)
    const commentLength = buf.readUInt16LE(offset + 32)
    const local = buf.readUInt32LE(offset + 42)
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLength)
    offset += 46 + nameLength + extraLength + commentLength
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(dataStart, dataStart + compressed)
    if (name.endsWith('/')) continue
    files.set(name, method === 0 ? new Uint8Array(data) : new Uint8Array(inflateRawSync(data)))
  }
  return files
}

/**
 * JSON has no NaN or Infinity: JSON.stringify writes null for both, which would make a
 * broken number look like a missing one. Give each its own value before storing or comparing.
 */
export function encodeNumbers(value: unknown): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? value : `<${String(value)}>`
  if (Array.isArray(value)) return value.map(encodeNumbers)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeNumbers(item)]))
  return value
}

const COMPONENTS: Record<string, number> = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16}
const COMPONENT_BYTES: Record<number, number> = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
const STEPS = 1e5

const readComponent = (bin: Buffer, type: number, at: number): number => {
  switch (type) {
    case 5126:
      return bin.readFloatLE(at)
    case 5125:
      return bin.readUInt32LE(at)
    case 5123:
      return bin.readUInt16LE(at)
    case 5122:
      return bin.readInt16LE(at)
    case 5121:
      return bin[at]!
    case 5120:
      return bin.readInt8(at)
    default:
      throw new Error(`unknown GLB component type ${type}`)
  }
}

/** Round every number in a JSON value to 1e-5; other values stay as they are. */
function quantise(value: unknown): unknown {
  // `+ 0` turns -0 into 0, so the sign of a rounded-away value cannot differ.
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * STEPS) / STEPS + 0 : value
  if (Array.isArray(value)) return value.map(quantise)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, quantise(item)]))
  return value
}

/**
 * Everything a GLB says, small enough to store: the whole glTF document (node hierarchy and
 * transforms, skins, materials, textures, samplers, animations, extras, extensions) with numbers
 * rounded to 1e-5, plus a content hash per accessor (floats rounded the same way, integers exact)
 * and per image. Only the byte layout (bufferViews, buffers) is left out: the hashes cover it.
 */
export function summarizeGlb(bytes: Uint8Array) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (buf.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a GLB file')
  const jsonLength = buf.readUInt32LE(12)
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLength))
  const binStart = 20 + jsonLength + 8
  const bin =
    binStart <= buf.length ? buf.subarray(binStart, binStart + buf.readUInt32LE(binStart - 8)) : Buffer.alloc(0)

  const viewOf = (index: number) => {
    const view = json.bufferViews?.[index]
    if (!view) throw new Error(`GLB has no bufferView ${index}`)
    if (view.buffer) throw new Error(`GLB bufferView ${index} uses buffer ${view.buffer}, not the binary chunk`)
    if (view.extensions) throw new Error(`GLB bufferView ${index} is compressed: ${Object.keys(view.extensions)}`)
    return view
  }
  /** Read `count` elements of `components` numbers into `out`, at the element slots `slot` gives. */
  const read = (
    source: {bufferView: number; byteOffset?: number},
    type: number,
    components: number,
    count: number,
    out: Float64Array,
    slot: (i: number) => number,
  ) => {
    const view = viewOf(source.bufferView)
    const size = COMPONENT_BYTES[type]!
    const start = (view.byteOffset ?? 0) + (source.byteOffset ?? 0)
    const stride = view.byteStride ?? components * size
    for (let i = 0; i < count; i++)
      for (let c = 0; c < components; c++)
        out[slot(i) * components + c] = readComponent(bin, type, start + i * stride + c * size)
  }
  const accessors = (json.accessors ?? []).map((accessor: any) => {
    const components = COMPONENTS[accessor.type]
    if (!components) throw new Error(`unknown GLB accessor type ${accessor.type}`)
    const values = new Float64Array(accessor.count * components)
    if (accessor.bufferView !== undefined)
      read(accessor, accessor.componentType, components, accessor.count, values, i => i)
    const {sparse} = accessor
    if (sparse) {
      const at = new Float64Array(sparse.count)
      read(sparse.indices, sparse.indices.componentType, 1, sparse.count, at, i => i)
      read(sparse.values, accessor.componentType, components, sparse.count, values, i => at[i]!)
    }
    // Float64 keeps every integer exact and NaN and the infinities distinct from 0 and each other.
    if (accessor.componentType === 5126)
      for (let i = 0; i < values.length; i++)
        values[i] = Number.isFinite(values[i]) ? Math.round(values[i]! * STEPS) + 0 : values[i]!
    const {bufferView: _view, byteOffset: _offset, sparse: _sparse, ...rest} = accessor
    return {
      ...(quantise(rest) as Record<string, unknown>),
      sparse: sparse ? sparse.count : undefined,
      hash: sha256(new Uint8Array(values.buffer)).slice(0, 24),
    }
  })
  const images = (json.images ?? []).map((image: any) => {
    const {bufferView, uri, ...rest} = image
    let data: Uint8Array
    if (uri === undefined) {
      const view = viewOf(bufferView)
      data = new Uint8Array(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength))
    } else data = Buffer.from(uri)
    // A PNG is hashed by its pixels, so a different encoder setting is not a difference.
    const pixels = uri === undefined && image.mimeType === 'image/png' ? decodePng(data) : undefined
    return {
      ...rest,
      hash: pixels
        ? `${pixels.width}x${pixels.height}:${sha256(pixels.data).slice(0, 24)}`
        : `raw:${sha256(data).slice(0, 24)}`,
    }
  })
  const {accessors: _accessors, images: _images, bufferViews: _views, buffers: _buffers, ...document} = json
  return {...(quantise(document) as Record<string, unknown>), accessors, images}
}
