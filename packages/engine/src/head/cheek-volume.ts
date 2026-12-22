import {Matrix3, Vector3} from 'three'
import {HEAD, JOINTS} from './archive.ts'
import type {AnatomyLayer, AnatomySide, CheekVertex, ControlLabel, HeadArchive} from '../types/head.ts'

// Resting midface. Coordinates in mm on the neutral head. u follows the
// curved cheek from beside the nose to the anterior border of the ear.
// Distinct deep pockets lie under a continuous superficial layer. Their
// editable values represent changes in compartment volume around this
// identity, not animation poses or measured clinical volumes.
export const cheekControls: ControlLabel[] = [
  ['buccalExtension', 'Buccal extension volume'],
  ['malarVolume', 'Malar support volume'],
  ['cheekTransfer', 'Fat distribution · lower to upper'],
  ['cheekSeptum', 'Malar boundary height'],
]
const clamp = (x: number): number => Math.min(1, Math.max(0, x))
const ease = (x: number): number => clamp(x) ** 2 * (3 - 2 * clamp(x))
const value = (s: AnatomySide | undefined, id: string): number => clamp(((s?.[id] || 0) + 100) / 200) * 2 - 1
const step = 2.5,
  cols = 41,
  rows = 33,
  n = cols * rows,
  area = step ** 2
const u0 = -35,
  y0 = -85
const across = (x: number, z: number): number => 0.72 * (x - 49) - 0.694 * (z - 94)
const ramp = (x: number, lo: number, hi: number, d: number): number => ease((x - lo) / d) * ease((hi - x) / d)
function footprint(x: number, y: number): number {
  const d = 1 - x * x - y * y
  return d <= 0 ? 0 : d * d
}

// Minimize layer compression plus membrane stretch with tethered edges.
// One finite-volume unknown per column. The thickness field solves
// (I - L² laplacian) h = p A, where A is local compliance. Pressure p
// is obtained from integral h dA = requested volume, separately for each
// pocket. Coordinates are projected areas, so h is measured normal to
// the patch plane. Positive and negative lobes of transfer cancel exactly.
function distribute(weight: Float64Array, volume: number, length: number): Float64Array {
  const h = weight.slice(),
    k = (length / step) ** 2
  for (let pass = 0; pass < 26; pass++) {
    for (let y = 1; y < rows - 1; y++)
      for (let x = 1; x < cols - 1; x++) {
        const i = x + y * cols
        const sum = h[i - 1] + h[i + 1] + h[i - cols] + h[i + cols]
        h[i] = (weight[i] + k * sum) / (1 + 4 * k)
      }
  }
  const pressure = volume / (area * h.reduce((a, b) => a + b, 0))
  for (let i = 0; i < n; i++) h[i] *= pressure
  return h
}
export function cheekColumns(side: AnatomySide | undefined): {
  buccal: Float64Array
  malar: Float64Array
  sheet: Float64Array
  area: number
} {
  const boundary = value(side, 'cheekSeptum') * 7
  const weights = Array.from({length: 4}, () => new Float64Array(n))
  for (let y = 1; y < rows - 1; y++)
    for (let x = 1; x < cols - 1; x++) {
      const i = x + y * cols,
        u = u0 + step * x,
        v = y0 + step * y
      const h = v + 44 - 0.34 * u - boundary
      // Buccal extension is lateral and caudal to the deep malar pocket.
      // The superficial layer crosses both, with a broader lateral edge.
      const guard = ramp(v, -81, -8, 12) * ramp(u, -32, 63, 15)
      weights[0][i] = guard * footprint((u - 19) / 41, (h + 16) / 27)
      weights[1][i] = guard * footprint((u + 1) / 30, (h - 12) / 21)
      weights[2][i] = guard * footprint((u - 14) / 32, (h - 10) / 19)
      weights[3][i] = guard * footprint((u - 6) / 31, (h + 16) / 22)
    }
  const amount = value(side, 'cheekTransfer') * 1400
  const buccal = distribute(weights[0], value(side, 'buccalExtension') * 7800, 4.1)
  const malar = distribute(weights[1], value(side, 'malarVolume') * 1900, 3.7)
  const sheet = distribute(weights[2], amount, 3.5)
  const lower = distribute(weights[3], -amount, 3.5)
  for (let i = 0; i < n; i++) sheet[i] += lower[i]
  return {buccal, malar, sheet, area}
}

export function createCheekVolume(db: Pick<HeadArchive, 'fit' | 'mask'>, anchor: ArrayLike<number>): AnatomyLayer {
  const f = db.fit
  const inv = new Matrix3().set(f[0], f[1], f[2], f[4], f[5], f[6], f[8], f[9], f[10]).invert()
  let vertices: CheekVertex[] | undefined
  function map(): CheekVertex[] {
    const patch: CheekVertex[] = []
    for (let i = 0; i < HEAD; i++) {
      if (!db.mask[i]) continue
      const x = 1000 * anchor[3 * i],
        z = 1000 * anchor[3 * i + 2],
        y = 1000 * anchor[3 * i + 1] - 1600
      if (Math.abs(x) < 25 || z < 40 || y > -7 || y < -84) continue
      const u = across(Math.abs(x), z)
      const a = (u - u0) / step,
        b = (y - y0) / step,
        r = Math.floor(a),
        t = Math.floor(b)
      if (r < 0 || r >= cols - 1 || t < 0 || t >= rows - 1) continue
      const sign = Math.sign(x)
      // Parameterization excludes teeth and inner mouth. Tether the oral
      // commissure, orbital margin, mandibular edge and posterior cheek.
      const gate = ease((Math.abs(x) - 25) / 12) * ease((z - 40) / 18) * ramp(y, -84, -7, 14) * ramp(u, -34, 63, 16)
      if (!gate) continue
      const d = new Vector3(sign * 0.53, 0, 0.848).applyMatrix3(inv).multiplyScalar(0.1 * gate)
      patch.push({index: (i + JOINTS) * 3, sign, d, j: r + t * cols, s: a - r, t: b - t})
    }
    return patch
  }
  return (base, settings) => {
    let out = base
    for (const sign of [-1, 1]) {
      const side = sign < 0 ? settings?.right : settings?.left
      if (!side?.buccalExtension && !side?.malarVolume && !side?.cheekTransfer) continue
      vertices ??= map()
      if (out === base) out = base.slice()
      const {buccal, malar, sheet} = cheekColumns(side)
      const combined = buccal.map((v, i) => v + malar[i] + sheet[i])
      for (const {index, sign: dir, d, j, s, t} of vertices) {
        if (dir !== sign) continue
        const row = (i: number): number => combined[i] * (1 - s) + combined[i + 1] * s
        const h = row(j) * (1 - t) + row(j + cols) * t
        out[index] += d.x * h
        out[index + 1] += d.y * h
        out[index + 2] += d.z * h
      }
    }
    return out
  }
}
