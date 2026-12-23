// Absolute offsets from the fitted identity in the welded template frame (mm).
// The kernels have finite support. Solve all handles together so overlaps
// honour both edited targets and zero-displacement pins in the final mesh.
import {Matrix3, Vector3} from 'three'
import {JOINTS, HEAD} from './archive.ts'
import type {EyeSocket, HeadArchive, PrecisionLayer, PrecisionPoint} from '../types/head.ts'

const clamp = (x: unknown, a: number, b: number): number => Math.min(b, Math.max(a, Number(x) || 0))
export const maxPoints = 256
// The kernel matrix depends only on the point IDs and radii. Factor it
// once per layout so a drag only solves three new right-hand sides.
function factor(points: PrecisionPoint[]): ((values: PrecisionPoint[]) => number[][]) | false {
  const n = points.length
  const a = points.map(({id}) => Float64Array.from(points, p => p.field[id]))
  const order = points.map((_, i) => i)
  // Row pivoting matters when the artist uses different radii on adjacent handles.
  for (let i = 0; i < n; i++) {
    let p = i
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[p][i])) p = j
    if (Math.abs(a[p][i]) < 1e-7) return false
    const r = a[p]
    a[p] = a[i]
    a[i] = r
    const at = order[p]
    order[p] = order[i]
    order[i] = at
    for (let j = i + 1; j < n; j++) {
      const t = a[j]
      if (!t[i]) continue
      t[i] /= r[i]
      const w = t[i]
      for (let k = i + 1; k < n; k++) t[k] -= r[k] * w
    }
  }
  return values => {
    const result = order.map(i => [0, 1, 2].map(k => clamp(values[i].point[k], -20, 20)))
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++)
        if (a[i][j]) {
          for (let k = 0; k < 3; k++) result[i][k] -= a[i][j] * result[j][k]
        }
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++)
        if (a[i][j]) {
          for (let k = 0; k < 3; k++) result[i][k] -= a[i][j] * result[j][k]
        }
      for (let k = 0; k < 3; k++) result[i][k] /= a[i][i]
    }
    return result
  }
}

export function precisionLayer(
  db: Pick<HeadArchive, 'fit' | 'mask'>,
  anchor: ArrayLike<number>,
): ((delta: Float32Array, layer: PrecisionLayer | undefined) => Float32Array) & {
  offset(layer: PrecisionLayer | undefined, id: number): number[]
} {
  const m = db.fit
  const inverse = new Matrix3().set(m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]).invert()
  const cache = new Map<string, {field: Float32Array; active: Uint16Array}>()
  function kernel(id: number, radius: number): {field: Float32Array; active: Uint16Array} {
    const key = id + '/' + radius
    if (cache.has(key)) return cache.get(key)!
    const field = new Float32Array(HEAD),
      active: number[] = []
    const x = anchor[3 * id],
      y = anchor[3 * id + 1],
      z = anchor[3 * id + 2],
      scale = 1e6 / (radius * radius)
    for (let i = 0; i < HEAD; i++) {
      const q = 3 * i
      const d2 = scale * ((x - anchor[q]) ** 2 + (y - anchor[q + 1]) ** 2 + (z - anchor[q + 2]) ** 2)
      if (d2 >= 1 || db.mask[i] <= 0) continue
      const d = Math.sqrt(d2)
      field[i] = (1 - d) ** 4 * (4 * d + 1)
      active.push(i)
    }
    if (cache.size >= maxPoints + 32) cache.delete(cache.keys().next().value!)
    const result = {field, active: Uint16Array.from(active)}
    cache.set(key, result)
    return result
  }
  let layout: Float32Array[] = [],
    solve: ReturnType<typeof factor> | undefined
  function weights(layer: PrecisionLayer | undefined): {points: PrecisionPoint[]; rows: number[][]} | undefined {
    if (!layer?.points || layer.version !== 1) return
    const points: PrecisionPoint[] = []
    for (const [key, point] of Object.entries(layer.points)) {
      const id = Number(key)
      if (
        !Number.isInteger(id) ||
        String(id) !== key ||
        id < 0 ||
        id >= HEAD ||
        db.mask[id] < 0.9 ||
        !Array.isArray(point)
      )
        continue
      points.push({id, point, ...kernel(id, clamp(point[3] ?? 23, 4, 90))})
      if (points.length >= maxPoints) break
    }
    if (!points.length) return
    if (layout.length !== points.length || points.some((p, i) => p.field !== layout[i])) {
      layout = points.map(p => p.field)
      solve = factor(points)
    }
    if (solve) return {points, rows: solve(points)}
  }
  // New handles inherit the sculpt before strength and bind conversion.
  // A zero offset is an explicit pin and would flatten a nearby edit.
  function offset(layer: PrecisionLayer | undefined, id: number): number[] {
    const field = weights(layer),
      out = [0, 0, 0]
    if (field)
      field.points.forEach((p, i) => {
        for (let k = 0; k < 3; k++) out[k] += p.field[id] * field.rows[i][k]
      })
    return out.map(v => clamp(v, -20, 20))
  }
  const displacement = new Float64Array(HEAD * 3)
  function apply(delta: Float32Array, layer: PrecisionLayer | undefined): Float32Array {
    const strength = clamp(layer?.strength ?? 1, 0, 1)
    if (!strength) return delta
    const field = weights(layer)
    if (!field) return delta
    const {points, rows} = field
    displacement.fill(0)
    for (let j = 0; j < points.length; j++) {
      const row = rows[j],
        {field, active} = points[j]
      for (const i of active) {
        const f = field[i]
        for (let k = 0; k < 3; k++) displacement[3 * i + k] += f * row[k]
      }
    }
    const v = new Vector3(),
      out = delta.slice()
    for (let i = 0; i < HEAD; i++) {
      const j = i * 3
      if (!(displacement[j] || displacement[j + 1] || displacement[j + 2])) continue
      v.fromArray(displacement, j).clampLength(0, 24)
      v.multiplyScalar((0.1 * strength) / Math.max(0.9, db.mask[i])).applyMatrix3(inverse)
      out[j + 3 * JOINTS] += v.x
      out[j + 3 * JOINTS + 1] += v.y
      out[j + 3 * JOINTS + 2] += v.z
    }
    return out
  }
  return Object.assign(apply, {offset})
}

/**
 * Lids of a person may stand further open than the head model's, but a blink always travels the same way. How
 * far each vertex of an upper lid has to come down more, in cm, when its eye closes.
 */
export function widerLids(
  anchor: ArrayLike<number>,
  curve: (name: string) => ReadonlyArray<number>,
): (delta: ArrayLike<number>) => [index: number, side: 'l' | 'r', extra: number][] {
  const at = (v: number, k: number) => anchor[3 * v + k]! * 1000
  const sides = (['l', 'r'] as const).map(side => {
    const upper = curve(`crv_eyelid_upper_${side}`),
      lower = curve(`crv_eyelid_lower_${side}`)
    const nearest = (ids: ReadonlyArray<number>, x: number) =>
      ids.reduce((best, v) => (Math.abs(at(v, 0) - x) < Math.abs(at(best, 0) - x) ? v : best))
    const pairs = upper.map(v => [v, nearest(lower, at(v, 0))] as const)
    const rows: [vertex: number, pair: number, weight: number][] = []
    for (let v = 0; v < HEAD; v++) {
      const x = at(v, 0)
      const pair = pairs.findIndex(([u]) => u === nearest(upper, x)),
        [u, l] = pairs[pair]!
      const up = at(v, 1) - at(u, 1)
      if (Math.abs(at(u, 0) - x) > 1.5 || Math.abs(at(v, 2) - at(u, 2)) > 9 || up > 9) continue
      // Below the margin only its rim, which is nearer to it than to the lower lid.
      if (up < -Math.min(1.5, (at(u, 1) - at(l, 1)) / 2)) continue
      const t = Math.max(0, up / 9)
      rows.push([v, pair, 1 - t * t * (3 - 2 * t)])
    }
    return {side, pairs, rows}
  })
  return delta =>
    sides.flatMap(({side, pairs, rows}) => {
      const y = (v: number) => delta[3 * (JOINTS + v) + 1]!
      const more = pairs.map(([u, l]) => Math.max(0, y(u) - y(l)))
      return rows.flatMap(([v, pair, weight]): [number, 'l' | 'r', number][] =>
        more[pair]! && weight ? [[3 * (JOINTS + v) + 1, side, more[pair]! * weight]] : [],
      )
    })
}

// The original blink closes the fitted base lids. Fade the extra opening
// around the mobile part of each lid during closure, leaving the outer
// corner, brow and cheek corrections in place. Never bake this into DNA.
export function lidClosure(
  db: Pick<HeadArchive, 'raw'>,
  anchor: ArrayLike<number>,
  curve: (name: string) => ReadonlyArray<number>,
): (
  delta: Float32Array,
  base: Float32Array,
  raw: ArrayLike<number>,
  socket: EyeSocket | undefined,
  own?: boolean,
) => Float32Array {
  const left = db.raw.indexOf('eyeBlinkL'),
    right = db.raw.indexOf('eyeBlinkR')
  const rows: [index: number, channel: number, weight: number][] = []
  for (let i = 0; i < HEAD; i++) {
    const j = 3 * i,
      x = anchor[j] * 1000,
      y = anchor[j + 1] * 1000 - 1600,
      z = anchor[j + 2] * 1000
    const d = ((Math.abs(x) - 32) / 19) ** 2 + ((y - 8) / 15) ** 2 + ((z - 107) / 15) ** 2
    if (d < 1) rows.push([j + 3 * JOINTS, x > 0 ? left : right, Math.min(1, (1 - d) * 1.65)])
  }
  let wider: ReturnType<typeof widerLids> | undefined
  return (delta, base, raw, socket, own) => {
    if ((delta === base && !socket?.mobile && !own) || !(raw[left] || raw[right])) return delta
    const out = delta.slice()
    // Remove lid lift along its whole arc, including the depth component.
    // Precision corrections have a separate, softer falloff.
    if (socket?.mobile)
      for (const [j, id] of socket.mobile) {
        for (let k = j; k < j + 3; k++) out[k] += (socket.rest[k] - base[k]) * raw[id]
      }
    if (delta !== base)
      for (const [j, id, w] of rows) {
        const strength = raw[id] * w
        out[j + 1] += (base[j + 1] - delta[j + 1]) * strength
      }
    if (own) {
      wider ??= widerLids(anchor, curve)
      for (const [j, side, extra] of wider(out)) out[j] -= extra * raw[side === 'l' ? left : right]
    }
    return out
  }
}
