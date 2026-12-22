import {HEAD, JOINTS} from './archive.ts'
import type {FaceShape, HeadArchive} from '../types/head.ts'

const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n))

// The mesh smoother retains boundary rows, considers only original
// quad edges and interpolates with delta_mush after the final iteration.
export function createRelief(db: HeadArchive): (delta: Float32Array, settings: FaceShape) => Float32Array {
  const a = new Float32Array(HEAD * 3),
    b = new Float32Array(HEAD * 3)
  const {
    reliefIds: ids,
    reliefBase: base,
    reliefVariants: modes,
    reliefUnit: unit,
    reliefMask: mask,
    reliefIndex: col,
    reliefRow: row,
  } = db
  function smooth(x: Float32Array, y: Float32Array): void {
    for (let i = 0, k = 0; i < HEAD; i++, k += 3) {
      const end = row[i + 1],
        weight = 1 / (end - row[i] + 0.44)
      let px = 0.44 * x[k],
        py = 0.44 * x[k + 1],
        pz = 0.44 * x[k + 2]
      for (let j = row[i]; j < end; j++) {
        const id = 3 * col[j]
        px += x[id]
        py += x[id + 1]
        pz += x[id + 2]
      }
      y[k] = px * weight
      y[k + 1] = py * weight
      y[k + 2] = pz * weight
    }
  }
  let previous: Float32Array | undefined, passes: number | undefined, result: Float32Array
  return function apply(delta: Float32Array, settings: FaceShape): Float32Array {
    const variant = Math.round(+settings.hfVariant! || 0) - 1
    const strength = clamp(+(settings.hfStrength ?? 1), 0, 2)
    if (!modes || !strength || variant < 0 || variant >= db.reliefCount!) return delta
    const src = JOINTS * 3
    const iterations = clamp(Math.round(+(settings.hfIterations ?? 10)), 0, 30)
    if (previous !== delta || passes !== iterations) {
      for (let k = 0; k < a.length; k++) a[k] = db.mean[src + k] + delta[src + k]
      let x = a,
        y = b
      for (let j = 0; j < iterations; j++) {
        smooth(x, y)
        const old = x
        x = y
        y = old
      }
      result = x
      previous = delta
      passes = iterations
    }
    const x = result
    const local = settings.hfRegions
    let factors: Float32Array | undefined
    if (local && Object.keys(local).length) {
      factors = new Float32Array(HEAD)
      for (const patch of db.patches) {
        const w = clamp(+(local[patch.id] ?? 1), 0, 2)
        for (let i = 0; i < patch.ids.length; i++) {
          const id = patch.ids[i] - JOINTS
          if (id >= 0 && id < HEAD) factors[id] += w * patch.weights[i]
        }
      }
    }
    const off = variant * base.length
    const out = delta.slice()
    for (let j = 0; j < ids.length; j++) {
      const v = ids[j],
        w = strength * (factors ? factors[v] : 1)
      for (let axis = 0; axis < 3; axis++) {
        const k = 3 * v + axis,
          t = 3 * j + axis,
          i = src + k
        const detail = base[t] + unit[t] * (modes[off + t] - 128)
        out[i] += w * ((x[k] - db.mean[i] - delta[i]) * mask[j] + detail)
      }
    }
    return out
  }
}
