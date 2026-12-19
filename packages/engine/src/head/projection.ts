// Recover the head frame from the actual welded body. A stored preset can
// already carry a sculpted head, so measuring its width directly would
// count that face twice. Recover only the four basis landmarks iteratively.
// All other vertices get a single correction in the final frame.
import {Matrix4, Vector3} from 'three'
import type {HeadFrame} from '../types/frame.ts'
const points = [9958, 15954, 2949, 2970]
export function headFrame(a: ArrayLike<number>): Matrix4 {
  return frameFrom(points.map(id => new Vector3().fromArray(a, 3 * id)))
}
function frameFrom([left, right, brow, nose]: Vector3[]): Matrix4 {
  const x = left.sub(right),
    scale = x.length()
  x.normalize()
  const z = x.clone().cross(brow.sub(nose)).normalize()
  return new Matrix4().makeBasis(x, z.clone().cross(x), z).scale(new Vector3().setScalar(scale))
}
function linear({x, y, z}: Vector3, m: ArrayLike<number>): Vector3 {
  return new Vector3(m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z)
}
function transform(
  out: Float32Array,
  source: Float32Array,
  i: number,
  m: ArrayLike<number>,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
): void {
  const x = a[i] - b[i],
    y = a[i + 1] - b[i + 1],
    z = a[i + 2] - b[i + 2]
  for (let j = 0; j < 3; j++) out[i + j] = source[i + j] + m[j] * x + m[4 + j] * y + m[8 + j] * z
}
export function restoreHeadFrame<P extends number[] | null | undefined>(
  anchor: ArrayLike<number>,
  positions: Float32Array,
  rawProjection: P,
  initial: Pick<HeadFrame, 'anchor'> | null | undefined,
  active: Pick<HeadFrame, 'anchor'> | null | undefined,
): P | number[] {
  if (!active || !rawProjection) return rawProjection
  const before = initial?.anchor || anchor,
    now = active.anchor
  const bindInverse = headFrame(anchor).invert()
  const driver = points.map(id => {
    const i = id * 3,
      origin = new Vector3().fromArray(positions, i)
    const diff = new Vector3().fromArray(before, i).sub(new Vector3().fromArray(now, i))
    const inverse = new Vector3().fromArray(anchor, i).sub(new Vector3().fromArray(before, i))
    return {origin: origin.add(linear(diff, rawProjection)), inverse}
  })
  let m: number[] = rawProjection
  for (let step = 0; step < 14; step++) {
    const next = frameFrom(driver.map(({origin, inverse}) => linear(inverse, m).add(origin))).multiply(
      bindInverse,
    ).elements
    const err = next.reduce((s, x, i) => Math.max(s, Math.abs(m[i] - x)), 0)
    if (!Number.isFinite(err) || Math.hypot(...next.slice(0, 3)) < 0.05 || Math.hypot(...next.slice(0, 3)) > 10)
      return rawProjection
    m = next
    if (err < 1e-9) break
  }
  const difference = m.map((x, i) => x - rawProjection[i])
  for (let i = 0; i < now.length; i += 3) transform(positions, positions, i, difference, now, before)
  return m
}
