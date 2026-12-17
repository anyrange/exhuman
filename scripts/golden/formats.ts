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
}

export function diffPixels(a: Pixels, b: Pixels, threshold = 3): PixelDiff {
  if (a.width !== b.width || a.height !== b.height) return {sameSize: false, over: 1, mean: 255, max: 255}
  let over = 0
  let sum = 0
  let max = 0
  const pixels = a.width * a.height
  for (let i = 0; i < pixels; i++) {
    let worst = 0
    for (let c = 0; c < 4; c++) {
      const delta = Math.abs(a.data[i * 4 + c]! - b.data[i * 4 + c]!)
      sum += delta
      if (delta > worst) worst = delta
    }
    if (worst > threshold) over++
    if (worst > max) max = worst
  }
  return {sameSize: true, over: over / pixels, mean: sum / (pixels * 4), max}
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

const COMPONENTS: Record<string, number> = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16}
const QUANTUM = 1e-5

/** The structure of a GLB plus a hash per accessor over its data (floats quantised to 1e-5, integers exact). */
export function summarizeGlb(bytes: Uint8Array) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (buf.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a GLB file')
  const jsonLength = buf.readUInt32LE(12)
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLength))
  const binStart = 20 + jsonLength + 8
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLength))
  const names = (list: Array<{name?: string}> = []) => list.map((item, i) => item.name ?? `#${i}`)
  const accessors = (json.accessors ?? []).map((accessor: any, index: number) => {
    const view = accessor.bufferView === undefined ? undefined : json.bufferViews[accessor.bufferView]
    const components = COMPONENTS[accessor.type]!
    let hash = ''
    if (view && !accessor.sparse) {
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
      const size = ({5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4} as Record<number, number>)[
        accessor.componentType
      ]!
      const stride = view.byteStride ?? components * size
      const out = Buffer.alloc(accessor.count * components * 4)
      for (let i = 0; i < accessor.count; i++) {
        for (let c = 0; c < components; c++) {
          const at = start + i * stride + c * size
          let value: number
          switch (accessor.componentType) {
            case 5126:
              value = Math.round(bin.readFloatLE(at) / QUANTUM)
              break
            case 5125:
              value = bin.readUInt32LE(at)
              break
            case 5123:
              value = bin.readUInt16LE(at)
              break
            case 5122:
              value = bin.readInt16LE(at)
              break
            case 5121:
              value = bin[at]!
              break
            default:
              value = bin.readInt8(at)
          }
          out.writeInt32LE(Object.is(value, -0) ? 0 : value | 0, (i * components + c) * 4)
        }
      }
      hash = sha256(out).slice(0, 24)
    }
    const round = (list?: number[]) => list?.map(v => Math.round(v / QUANTUM) * QUANTUM)
    return {
      index,
      name: accessor.name,
      count: accessor.count,
      type: accessor.type,
      componentType: accessor.componentType,
      normalized: accessor.normalized ?? false,
      min: round(accessor.min),
      max: round(accessor.max),
      hash,
    }
  })
  const images = (json.images ?? []).map((image: any, index: number) => {
    const view = json.bufferViews[image.bufferView]
    const data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
    let hash: string
    if (image.mimeType === 'image/png') {
      const pixels = decodePng(new Uint8Array(data))
      hash = `${pixels.width}x${pixels.height}:${sha256(pixels.data).slice(0, 24)}`
    } else hash = `raw:${sha256(data).slice(0, 24)}`
    return {index, name: image.name, mimeType: image.mimeType, hash}
  })
  return {
    nodes: names(json.nodes),
    meshes: (json.meshes ?? []).map((mesh: any, i: number) => ({
      name: mesh.name ?? `#${i}`,
      primitives: mesh.primitives.map((p: any) => ({
        attributes: p.attributes,
        indices: p.indices,
        material: p.material,
        targets: p.targets?.length ?? 0,
      })),
    })),
    skins: (json.skins ?? []).map((skin: any, i: number) => ({name: skin.name ?? `#${i}`, joints: skin.joints.length})),
    materials: names(json.materials),
    animations: (json.animations ?? []).map((a: any, i: number) => ({
      name: a.name ?? `#${i}`,
      channels: a.channels.length,
    })),
    accessors,
    images,
  }
}
