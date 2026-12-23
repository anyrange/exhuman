// These converters take verified publisher inputs. Never write an archive
// member to disk. The caller checks the final bytes before installation.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {inflateRawSync, inflateSync} from 'node:zlib'
import {MeshoptSimplifier} from 'meshoptimizer'
import {unzipSync, deflateSync} from 'fflate'
import assert from 'node:assert/strict'
import {anatomyArchive} from './anatomy-source.ts'

interface Part {
  name: string
  vertices: number[][]
  indices: number[]
}

// BodyParts3D, © The Database Center for Life Science, CC BY 4.0.
// https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
const records: [name: string, id: string, offset: number, size: number, sha256: string][] = [
  ['leftSclera', 'FJ1317', 3312514, 731942, '3c455a83af15ca6465a381370a1f50fe38b8fe1dded2d5218afc8dbb567813b4'],
  ['rightSclera', 'FJ1368', 7347754, 738718, '4496dc14776327963099d46a2c0d79fdb15071fde103ad573e43b432848834b0'],
  ['ethmoid', 'FJ3199', 122845429, 437272, '695b3068a1baa854723d94aa8351469d0b47f3fff076aec8bfb67234a3f74913'],
  ['frontal', 'FJ3200', 123282809, 295357, 'c1b6006a7512f12a5ced0a16bfd51d937599d48855aedb31b8329c22c6c4cbbf'],
  ['leftLacrimal', 'FJ3265', 127202301, 13114, '63a323409de37a396f5843d913582883ee010fb99b30bfb9c0829e19f1a9e306'],
  ['leftMaxilla', 'FJ3269', 127240010, 116808, '4b2fc7ca9807f2ff698356bd6db32d4eb784fd399c0aa14b032bb8c01ce34626'],
  ['leftNasal', 'FJ3272', 127381901, 9372, '3d2d6e0108168bea26afe6ecbc67ac071ac9d36554c779537d458a91beab6798'],
  ['leftPalatine', 'FJ3273', 127391381, 39750, '6cc647347d365728a110aecdeee0b04c7e2942e222f11943584114e5153739a4'],
  ['leftZygoma', 'FJ3287', 128484034, 30629, 'f980079df389bd6022ee8c62ee6a86fd7295a7de4df04c6c86161d05fec9404c'],
  ['rightLacrimal', 'FJ3371', 131493469, 14333, '35ad9b8362703d264d263b9ef3e748b7fa057102254793168a326f710191ab27'],
  ['rightMaxilla', 'FJ3375', 131531676, 116971, '57c6fc64a4de7ee70888609dae3e61304e6fafb0cbd103b40133e8f2dcb47f9c'],
  ['rightNasal', 'FJ3378', 131674255, 9265, '0f520a998385d99a6690ae1210ef772ff42668290f7cb9f680663d9ba859dd1c'],
  ['rightPalatine', 'FJ3379', 131683628, 37350, '1afc5cf78d1e04ba48644f19c2cf160cc2aaaf214c6a0b3701cd75ba5f27689e'],
  ['rightZygoma', 'FJ3392', 132725922, 31993, 'f57ad5a328448831906197c664eb6f867a5129686118ec13ad2fe266397af263'],
  ['sphenoid', 'FJ3394', 132958543, 171647, 'a26bc20212d6be9d94f59b9dd73f52fe243084542008041abe559e8eb1fe70aa'],
]

export async function convertAtlas({
  directory,
  signal,
  progress = () => {},
}: {directory?: string; signal?: AbortSignal; progress?: (bytes: number) => void} = {}) {
  let total = 0
  async function source([name, id, offset, size, sha]: (typeof records)[number]): Promise<Part> {
    let bytes
    if (directory) bytes = await readFile(directory + '/' + id + '.obj')
    else {
      const range = offset + '-' + (offset + size + 180)
      const timeout = AbortSignal.timeout(90000)
      const request = await fetch(anatomyArchive.url, {
        headers: {Range: 'bytes=' + range},
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      assert.equal(request.status, 206, 'Range download unavailable. Supply verified OBJ files.')
      assert.equal(request.headers.get('content-range'), 'bytes ' + range + '/' + anatomyArchive.bytes)
      const part = Buffer.alloc(size + 181)
      let written = 0
      for await (const chunk of request.body!) {
        part.set(chunk, written)
        written += chunk.length
        progress((total += chunk.length))
      }
      assert.equal(written, part.length)
      assert.equal(part.readUInt32LE(0), 0x04034b50, 'Wrong ZIP record, check release')
      const n = part.readUInt16LE(26),
        start = 30 + n + part.readUInt16LE(28)
      assert.equal(part.toString('utf8', 30, 30 + n), 'isa_BP3D_4.0_obj_99/' + id + '.obj')
      bytes = inflateRawSync(part.subarray(start, start + size), {maxOutputLength: 4000000})
    }
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, id)
    const vertices: number[][] = [],
      indices: number[] = []
    for (const line of bytes.toString().split('\n')) {
      if (line.startsWith('v ')) vertices.push(line.trim().split(/\s+/).slice(1).map(Number))
      if (line.startsWith('f ')) {
        const f = line
          .trim()
          .split(/\s+/)
          .slice(1)
          .map(s => parseInt(s, 10) - 1)
        assert.equal(f.length, 3)
        indices.push(...f)
      }
    }
    assert.ok(indices.every(i => i >= 0 && i < vertices.length))
    return {name, vertices, indices}
  }
  // Algebraic sphere fit to same-side sclera only. FJ1368 also contains contralateral vertices.
  function center({vertices}: Part, side: number) {
    const a = Array.from({length: 4}, () => [0, 0, 0, 0, 0])
    for (const [x, y, z] of vertices)
      if (x * side > 0) {
        const v = [2 * x, 2 * y, 2 * z, 1, x * x + y * y + z * z]
        for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) a[i][j] += v[i] * v[j]
      }
    for (let i = 0; i < 4; i++) {
      const d = a[i][i]
      for (let j = i; j < 5; j++) a[i][j] /= d
      for (let k = 0; k < 4; k++)
        if (k !== i) {
          const scale = a[k][i]
          for (let j = i; j < 5; j++) a[k][j] -= scale * a[i][j]
        }
    }
    return a.slice(0, 3).map(r => r[4])
  }
  const parts: Part[] = []
  for (let i = 0; i < records.length; i += 4) parts.push(...(await Promise.all(records.slice(i, i + 4).map(source))))
  const l = center(parts[0], 1),
    r = center(parts[1], -1)
  const [cx, cy, cz] = l.map((x, i) => (x + r[i]) / 2)
  const map = ([x, y, z]: number[]) => [x - cx, z - cz, cy - y]
  await MeshoptSimplifier.ready
  const data: Record<string, [vertices: number, packed: string]> = {}
  for (const {name, vertices, indices} of parts.slice(2)) {
    // The source OBJ duplicates positions at hard normal seams. Weld exact matches
    // before simplification, then verify the topology on the *decoded* triangles.
    const welded: number[][] = [],
      lookup = new Map<string, number>()
    const ids = vertices.map(v => {
      const key = v.join(',')
      if (!lookup.has(key)) {
        lookup.set(key, welded.length)
        welded.push(v)
      }
      return lookup.get(key)!
    })
    const points = Float32Array.from(welded.flatMap(map))
    // Collapsing the small canals in either maxilla introduces duplicate edges.
    // Retain those two meshes at original resolution.
    const tris = Uint32Array.from(indices, j => ids[j])
    const [f] = name.endsWith('Maxilla')
      ? [tris, 0]
      : MeshoptSimplifier.simplify(tris, points, 3, 3 * Math.max(120, Math.floor(indices.length / 12)), 0.22, [
          'ErrorAbsolute',
        ])
    const [remap, count] = MeshoptSimplifier.compactMesh(f)
    assert.ok(count < 65536 && points.every(x => Math.abs(x) < 127))
    const buffer = Buffer.alloc(2 * (count * 3 + f.length))
    for (let i = 0; i < remap.length; i++)
      if (remap[i] < count)
        for (let j = 0; j < 3; j++) buffer.writeInt16LE(Math.round(points[3 * i + j] * 256), 6 * remap[i] + 2 * j)
    for (let j = 0; j < f.length; j++) buffer.writeUInt16LE(f[j], 6 * count + 2 * j)
    data[name] = [count, Buffer.from(deflateSync(buffer, {level: 9})).toString('base64')]
  }
  return Buffer.from(JSON.stringify(data))
}

// Lee Perry-Smith, Infinite 3D Head Scan. See public/licenses/LipScan.txt.
export function convertLips(archive: Uint8Array) {
  const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
  assert.equal(hash(archive), 'cc683bb006de4c1770ffbf0ec6da64c02df0173398001013b3782814b6d619ca')
  const files = unzipSync(archive, {filter: f => f.name === 'bump.png' && f.originalSize === 33859474})
  const bytes = Buffer.from(files['bump.png'])
  const sha = '18a3eeff4c3c704e3134282ac3c868ce50cadb6c8f3e27af0e05314b752e2e4b'
  if (hash(bytes) !== sha) throw Error('Unexpected scan digest')

  // Decode the ROI from a known, noninterlaced single-channel PNG16.
  const data = []
  for (let p = 8; p < bytes.length;) {
    const n = bytes.readUInt32BE(p)
    const tag = bytes.toString('ascii', p + 4, p + 8)
    if (tag === 'IDAT') data.push(bytes.subarray(p + 8, p + 8 + n))
    p += n + 12
  }
  const inflate = inflateSync(Buffer.concat(data))
  const stride = 6000 * 2
  const X = 2600,
    Y = 2640,
    w = 800,
    h = 320
  const d = new Float64Array(w * h)
  for (let y = 0; y < Y + h; y++) {
    const pos = y * (stride + 1) + 1
    const type = inflate[pos - 1]
    for (let i = 0; i < stride; i++) {
      const j = pos + i
      const a = i < 2 ? 0 : inflate[j - 2],
        b = y ? inflate[j - stride - 1] : 0,
        c = i >= 2 && y ? inflate[j - stride - 3] : 0
      const pa = Math.abs(b - c),
        pb = Math.abs(a - c),
        pc = Math.abs(a + b - c - c)
      const p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      inflate[j] += type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : p
    }
    if (y >= Y) for (let x = 0; x < w; x++) d[(y - Y) * w + x] = inflate.readUInt16BE(pos + 2 * (x + X))
  }
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
  const ramp = (t: number) => {
    t = clamp(t, 0, 1)
    return t * t * (3 - 2 * t)
  }
  const lerp = (a: number, b: number, t: number) => a + t * (b - a)
  function lowpass(sigma: number) {
    const r = Math.ceil(3 * sigma)
    const taps = Array.from({length: r * 2 + 1}, (_, i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2))
    const sum = taps.reduce((a, b) => a + b)
    let src = d
    for (let axis = 0; axis < 2; axis++) {
      const dst = new Float64Array(w * h)
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          let total = 0
          for (let k = -r; k <= r; k++) {
            const x = axis ? i : clamp(i + k, 0, w - 1),
              y = axis ? clamp(j + k, 0, h - 1) : j
            total += taps[k + r] * src[x + y * w]
          }
          dst[i + j * w] = total / sum
        }
      src = dst
    }
    return src
  }
  // Retain irregular grooves and short creases. Remove the broad lip bulges
  // and scan noise before registering either lip to a normalized strip.
  const smooth = lowpass(1.32),
    broad = lowpass(8.0)
  function sample(x: number, y: number) {
    x -= X
    y -= Y
    const i = Math.floor(x),
      j = Math.floor(y),
      k = i + j * w
    const dist = (k: number) => smooth[k] - broad[k]
    return lerp(lerp(dist(k), dist(k + 1), x - i), lerp(dist(k + w), dist(k + w + 1), x - i), y - j)
  }
  // Measured 6k scan coordinates: x, upper contour, upper contact, lower
  // contact, lower contour. Exclude the open scan seam and lip interior.
  const rows = [
    [2680, 2763, 2766, 2802, 2808],
    [2720, 2750, 2763, 2812, 2831],
    [2760, 2739, 2764, 2819, 2849],
    [2800, 2725, 2766, 2825, 2865],
    [2840, 2713, 2769, 2831, 2879],
    [2880, 2705, 2775, 2838, 2888],
    [2920, 2700, 2780, 2842, 2895],
    [2960, 2702, 2782, 2843, 2899],
    [3000, 2711, 2786, 2844, 2903],
    [3040, 2709, 2785, 2842, 2900],
    [3080, 2708, 2780, 2836, 2899],
    [3120, 2716, 2773, 2828, 2890],
    [3160, 2721, 2768, 2820, 2877],
    [3200, 2736, 2761, 2812, 2864],
    [3240, 2748, 2757, 2802, 2842],
    [3280, 2761, 2765, 2794, 2819],
    [3320, 2773, 2775, 2794, 2800],
  ]
  function curve(u: number, k: number) {
    const a = u * (rows.length - 1),
      i = Math.floor(a),
      t = a - i
    const f = (j: number) => rows[clamp(i + j, 0, rows.length - 1)][k]
    const [l, b, c, r] = [-1, 0, 1, 2].map(f)
    return b + 0.5 * t * (c - l + t * (2 * l - 5 * b + 4 * c - r + t * (3 * (b - c) + r - l)))
  }
  const width = 512,
    height = 256
  const values = new Float64Array(width * height)
  for (let i = 0; i < width; i++)
    for (let j = 0; j < height; j++) {
      const u = (i + 0.5) / width,
        v = (j + 0.5) / height
      const k = v < 0.5 ? 1 : 3,
        t = (2 * v) % 1
      const x = curve(u, 0),
        y = lerp(curve(u, k), curve(u, k + 1), t)
      const envelope = ramp(Math.min(t, 1 - t) / 0.17) * ramp(Math.min(u, 1 - u) / 0.145)
      values[i + j * width] = sample(x, y) * envelope
    }
  const amplitudes = values.map(Math.abs).sort()
  const p99 = amplitudes[Math.round(0.99 * values.length)]
  // Smooth compression limits outlier normals without flat clipped plateaus.
  const buffer = Buffer.from(values.map(x => Math.round(128 + 126 * Math.tanh((1.12 * x) / p99))))
  return buffer
}
