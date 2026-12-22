import {Matrix3, Vector3} from 'three'
import {clamp, smooth} from '../math/mesh.ts'
import {HEAD, JOINTS} from './archive.ts'
import type {
  FieldState,
  HeadArchive,
  SmoothingBrush,
  SmoothingLayer,
  SmoothRow,
  SmoothZone,
  StrokeHead,
} from '../types/head.ts'

export const smoothRegions = ['cheeks', 'chin', 'forehead']
const origin = 3 * JOINTS
const percent = (v: unknown): number => clamp(Number(v) || 0, 0, 100)

export function checkSmoothing(layer: unknown): void {
  if (layer === undefined) return
  const record = (v: unknown): v is Record<string, number> =>
    (v && typeof v === 'object' && !Array.isArray(v)) as boolean
  if (
    !record(layer) ||
    Object.entries(layer).some(([key, value]) => {
      if (key === 'paint')
        return (
          !record(value) ||
          Object.entries(value).some(
            ([id, v]) =>
              !Number.isInteger(+id) ||
              String(+id) !== id ||
              +id < 0 ||
              +id >= HEAD ||
              !Number.isFinite(v) ||
              Math.abs(v) > 100,
          )
        )
      return !smoothRegions.includes(key) || !Number.isFinite(value) || percent(value) !== value
    })
  )
    throw Error('Invalid face smoothing layer')
}

// Template coordinates keep the brush attached to the same skin across
// identity edits. Leave the lip border, eyes, nose, ears and neck alone.
export function smoothZone(anchor: ArrayLike<number>, i: number): SmoothZone | undefined {
  const j = 3 * i,
    x = Math.abs(anchor[j]) * 1000,
    y = anchor[j + 1] * 1000 - 1600,
    z = anchor[j + 2] * 1000
  const forehead = smooth(29, 49, y) * smooth(113, 80, y) * smooth(65, 42, x) * smooth(60, 88, z)
  if (forehead) return {mask: forehead, forehead: true}
  const cheek = smooth(20, 32, x) * smooth(65, 53, x) * smooth(-7, -22, y) * smooth(-110, -93, y)
  const chin = smooth(-78, -89, y) * smooth(-111, -101, y) * smooth(46, 34, x)
  const mouth = ((x / 31) ** 4 + ((y + 63) / 18) ** 4) ** 0.25
  const mask = Math.max(cheek, chin) * smooth(52, 78, z) * smooth(0.99, 1.25, mouth)
  if (mask) return {mask, chin: smooth(40, 21, x) * smooth(-65, -82, y)}
}

// Solve the symmetric normal equations for the height at the patch
// centre. Pivoting and a small ridge keep sparse neighbourhoods stable.
function intercept(a: Float64Array): number {
  for (let i = 0; i < 6; i++) {
    const row = i * 7
    a[row + i] += 1e-8
    for (let k = 0; k < i; k++) a[row + k] = a[7 * k + i]
  }
  for (let k = 0; k < 6; k++) {
    let pivot = k
    for (let i = k + 1; i < 6; i++) if (Math.abs(a[i * 7 + k]) > Math.abs(a[pivot * 7 + k])) pivot = i
    if (pivot !== k)
      for (let j = k; j < 7; j++) {
        const tmp = a[7 * k + j]
        a[7 * k + j] = a[7 * pivot + j]
        a[7 * pivot + j] = tmp
      }
    for (let i = k + 1; i < 6; i++) {
      const f = a[i * 7 + k] / a[k * 7 + k]
      for (let j = k + 1; j < 7; j++) a[i * 7 + j] -= f * a[k * 7 + j]
    }
  }
  for (let k = 5; k >= 0; k--) {
    for (let j = k + 1; j < 6; j++) a[k * 7 + 6] -= a[k * 7 + j] * a[j * 7 + 6]
    a[k * 7 + 6] /= a[k * 7 + k]
  }
  return a[6]
}

function surface(p: Float64Array, triangles: ArrayLike<number>): {n: Float64Array; area: Float64Array} {
  const n = new Float64Array(p.length),
    area = new Float64Array(HEAD)
  for (let f = 0; f < triangles.length; f += 3) {
    const i = 3 * triangles[f],
      j = 3 * triangles[f + 1],
      k = 3 * triangles[f + 2]
    if (Math.max(i, j, k) >= p.length) continue
    const x = p[j] - p[i],
      y = p[j + 1] - p[i + 1],
      z = p[j + 2] - p[i + 2]
    const u = p[k] - p[i],
      v = p[k + 1] - p[i + 1],
      w = p[k + 2] - p[i + 2]
    const a = y * w - z * v,
      b = z * u - x * w,
      c = x * v - y * u,
      size = Math.sqrt(a * a + b * b + c * c)
    for (let h = f; h < f + 3; h++) {
      const id = triangles[h],
        t = 3 * id
      area[id] += size
      n[t] += a
      n[t + 1] += b
      n[t + 2] += c
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const length = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1
    n[i] /= length
    n[i + 1] /= length
    n[i + 2] /= length
  }
  return {n, area}
}

// Moving least squares in the local tangent frame. A quadratic follows
// broad curvature without the shrinkage of averaging vertex positions.
function pass(p: Float64Array, triangles: ArrayLike<number>, rows: SmoothRow[], sigma: number): Float64Array {
  const {n, area} = surface(p, triangles),
    out = p.slice()
  const a = new Float64Array(42)
  const radius = 2.9 * sigma
  const buckets = new Map<number, number[]>()
  const cell = (j: number): number =>
    Math.floor(p[j] / radius) + 256 * Math.floor(p[j + 1] / radius) + 65536 * Math.floor(p[j + 2] / radius)
  for (let j = 0; j < p.length; j += 3) {
    const key = cell(j)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(j)
  }
  const offsets: number[] = []
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) offsets.push(i + 256 * j + 65536 * k)
  for (const row of rows) {
    const i = 3 * row.id,
      nx = n[i],
      ny = n[i + 1],
      nz = n[i + 2]
    const mask = row.mask * smooth(0.04, 0.38, nz)
    if (!mask) continue
    const inv = 1 / Math.hypot(nx, nz),
      ux = -nz * inv,
      uz = nx * inv,
      key = cell(i)
    a.fill(0)
    for (const offset of offsets) {
      const bucket = buckets.get(key + offset)
      if (!bucket) continue
      for (const j of bucket) {
        const x = p[j] - p[i],
          y = p[j + 1] - p[i + 1],
          z = p[j + 2] - p[i + 2],
          r2 = x * x + y * y + z * z
        if (r2 > radius * radius) continue
        const alignment = nx * n[j] + ny * n[j + 1] + nz * n[j + 2]
        if (alignment <= 0.35) continue
        const w = area[j / 3] * Math.exp((-0.5 * r2) / (sigma * sigma)) * smooth(0.35, 0.8, alignment)
        const u = (ux * x + uz * z) / sigma,
          v = (ny * uz * x + (nz * ux - nx * uz) * y - ny * ux * z) / sigma
        // Upper triangle of the weighted normal matrix for
        // [1, u, v, u², uv, v² | height]. This loop visits millions of
        // neighbours per fit. Keep the products in registers.
        const uu = u * u,
          uv = u * v,
          vv = v * v,
          h = nx * x + ny * y + nz * z
        const wu = w * u,
          wv = w * v,
          wuu = w * uu,
          wuv = w * uv,
          wvv = w * vv
        a[0] += w
        a[1] += wu
        a[2] += wv
        a[3] += wuu
        a[4] += wuv
        a[5] += wvv
        a[6] += w * h
        a[8] += wu * u
        a[9] += wu * v
        a[10] += wu * uu
        a[11] += wu * uv
        a[12] += wu * vv
        a[13] += wu * h
        a[16] += wv * v
        a[17] += wv * uu
        a[18] += wv * uv
        a[19] += wv * vv
        a[20] += wv * h
        a[24] += wuu * uu
        a[25] += wuu * uv
        a[26] += wuu * vv
        a[27] += wuu * h
        a[32] += wuv * uv
        a[33] += wuv * vv
        a[34] += wuv * h
        a[40] += wvv * vv
        a[41] += wvv * h
      }
    }
    const d = mask * 0.65 * Math.tanh(intercept(a) / 0.65)
    out[i] += d * nx
    out[i + 1] += d * ny
    out[i + 2] += d * nz
  }
  return out
}

function regionalStrength(layer: SmoothingLayer, {forehead, chin}: SmoothZone): number {
  return forehead ? percent(layer.forehead) : percent(layer.cheeks) * (1 - chin!) + percent(layer.chin) * chin!
}

export function smoothingLayer(
  db: Pick<HeadArchive, 'fit' | 'mask'>,
  anchor: ArrayLike<number>,
  triangles: ArrayLike<number>,
): (
  delta: Float32Array,
  layer: SmoothingLayer | undefined,
  pins: Set<number>,
  fieldState?: FieldState,
) => Float32Array {
  const m = db.fit
  const inverse = new Matrix3().set(m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]).invert()
  const rows: SmoothRow[] = []
  for (let i = 0; i < HEAD; i++) {
    if (db.mask[i] < 0.9) continue
    const zone = smoothZone(anchor, i)
    if (zone) rows.push({id: i, ...zone})
  }
  // Cache the three radii against the unfiltered identity. Expressions,
  // painted weights and slider drags only need the inexpensive blend.
  let source: Float32Array | undefined, levels: Float64Array[]
  function prepare(delta: Float32Array): void {
    let p: Float64Array = new Float64Array(3 * HEAD)
    for (let i = 0; i < p.length; i += 3) {
      const j = i + origin,
        k = db.mask[i / 3] * 10
      for (let c = 0; c < 3; c++) {
        const a = c * 4
        p[i + c] = 1000 * anchor[i + c] + k * (m[a] * delta[j] + m[a + 1] * delta[j + 1] + m[a + 2] * delta[j + 2])
      }
    }
    const buffers = [p]
    for (const radius of [5.2, 7.5, 9]) {
      p = pass(p, triangles, rows, radius)
      buffers.push(p)
    }
    source = delta
    levels = buffers
  }
  return (delta, layer, pins, fieldState = {}) => {
    if (!layer || (!smoothRegions.some(k => percent(layer[k])) && !layer.paint)) return delta
    // During a shape drag transport the settled local offsets on the new
    // surface. Keep this gesture's field even if another view is evaluated.
    // A committed fit always derives its own levels from the final shape.
    if (!fieldState.levels && delta !== source) prepare(delta)
    const field = (fieldState.levels ??= levels)
    const out = delta.slice(),
      v = new Vector3()
    for (const row of rows) {
      const {id} = row
      if (pins.has(id)) continue
      const base = regionalStrength(layer, row)
      const t = percent(base + (Number(layer.paint?.[id]) || 0)) * 0.03
      if (!t) continue
      const i = 3 * id,
        l = Math.min(2, Math.floor(t)),
        a = field[l],
        b = field[l + 1]
      const offset = (j: number): number => a[j] + (b[j] - a[j]) * (t - l) - field[0][j]
      v.set(offset(i), offset(i + 1), offset(i + 2))
        .multiplyScalar(0.1 / db.mask[id])
        .applyMatrix3(inverse)
      out[origin + i] += v.x
      out[origin + i + 1] += v.y
      out[origin + i + 2] += v.z
    }
    return out
  }
}

// A stroke takes the strongest dab at each vertex. Revisiting the same
// spot during one drag should not amplify it on faster displays.
export function smoothingStroke(
  {anchor, head}: {anchor: ArrayLike<number>; head: StrokeHead},
  layer: SmoothingLayer | undefined,
  {mirror, radius, strength, mode}: SmoothingBrush,
): (id: number) => Record<string, number> | undefined {
  const peak = new Map<number, number>(),
    paint = {...layer?.paint}
  const size = radius * 0.001,
    sign = mode === 'Erase' ? -1 : 1
  function dab(center: number): boolean {
    const k = center * 3
    let changed = false
    for (let id = 0; id < HEAD; id++) {
      const i = id * 3
      const d2 =
        (anchor[i] - anchor[k]) ** 2 + (anchor[i + 1] - anchor[k + 1]) ** 2 + (anchor[i + 2] - anchor[k + 2]) ** 2
      if (d2 >= size * size || !head.canDetail(id)) continue
      const zone = smoothZone(anchor, id)
      if (!zone) continue
      const weight = Math.round(strength * smooth(size, 0, Math.sqrt(d2)))
      if (weight <= (peak.get(id) ?? 0)) continue
      peak.set(id, weight)
      const base = regionalStrength(layer ?? {}, zone)
      const initial = percent(base + (layer?.paint?.[id] ?? 0))
      const next = percent(initial + sign * weight)
      if (next === initial) continue
      if (next === base) delete paint[id]
      else paint[id] = next - base
      changed = true
    }
    return changed
  }
  return id => {
    if (!head.canDetail(id) || !smoothZone(anchor, id)) return
    let changed = dab(id)
    if (mirror && head.mirrorVertex(id) !== id) changed = dab(head.mirrorVertex(id)) || changed
    if (changed) return {...paint}
  }
}
