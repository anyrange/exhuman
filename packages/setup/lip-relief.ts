// The lip relief from the scan's bump map. Archive members stay in memory.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {inflateSync} from 'node:zlib'
import {unzipSync} from 'fflate'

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
