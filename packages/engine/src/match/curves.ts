// The lines of the face that a finder's points follow, by the vertices they always run along. On a photo the
// finder draws them where they are; on a render it often does not, so there the mesh itself says where.
import {meshCurve} from '../head/curves.ts'
import type {FacePoint} from './body.ts'
import type {Face} from './face-points.ts'

/** Points of the finder, from the outer end to the inner one, and the curve they lie on. */
const LINES = [
  {curve: 'crv_eyelid_upper_r', points: [33, 246, 161, 160, 159, 158, 157, 173, 133]},
  {curve: 'crv_eyelid_lower_r', points: [33, 7, 163, 144, 145, 153, 154, 155, 133]},
  {curve: 'crv_eyelid_upper_l', points: [263, 466, 388, 387, 386, 385, 384, 398, 362]},
  {curve: 'crv_eyelid_lower_l', points: [263, 249, 390, 373, 374, 380, 381, 382, 362]},
  {curve: 'crv_lip_upper_outer_r', points: [61, 185, 40, 39, 37]},
  {curve: 'crv_lip_upper_outer_l', points: [291, 409, 270, 269, 267]},
  {curve: 'crv_lip_lower_outer_r', points: [61, 146, 91, 181, 84, 17]},
  {curve: 'crv_lip_lower_outer_l', points: [291, 375, 321, 405, 314, 17]},
] as const
/** The corners of the eyes and of the mouth: there a curve ends, and its end is the point. */
const CORNERS: ReadonlyMap<number, string> = new Map([
  // The finder follows the inner margin of the lids, but at the temples it goes on to where the lids meet.
  [33, 'crv_outer_eyelid_edge_right_upper'],
  [263, 'crv_outer_eyelid_edge_left_upper'],
  [133, 'crv_eyelid_upper_r'],
  [362, 'crv_eyelid_upper_l'],
  [61, 'crv_lip_upper_outer_r'],
  [291, 'crv_lip_upper_outer_l'],
])
export const ON_CURVES: ReadonlySet<number> = new Set(LINES.flatMap(line => [...line.points]))

export interface CurvePull {
  readonly point: number
  readonly at: FacePoint
  readonly to: readonly [number, number]
  /** Across the curve; null at its ends, where both directions count. */
  readonly across: readonly [number, number] | null
  /** How far off the curve is, in pixels. */
  readonly off: number
}

/** Where the lines of the mesh, seen at `place(vertex)`, are off those of the picture. */
export function curvePulls(
  face: Face,
  place: (vertex: number) => readonly [number, number],
  covered: ReadonlySet<number>,
): CurvePull[] {
  const out: CurvePull[] = []
  for (const [point, curve] of CORNERS) {
    if (covered.has(point)) continue
    const ids = meshCurve(curve),
      to = face.points[point]!
    const ends = [ids[0]!, ids[ids.length - 1]!].map(v => ({
      v,
      off: Math.hypot(place(v)[0] - to[0], place(v)[1] - to[1]),
    }))
    const {v, off} = ends[0]!.off < ends[1]!.off ? ends[0]! : ends[1]!
    out.push({point, at: {vertices: [v, v, v], weights: [1, 0, 0]}, to, across: null, off})
  }
  for (const {curve, points} of LINES) {
    const ids = meshCurve(curve)
    const drawn = ids.map(place)
    for (const point of points) {
      if (covered.has(point) || CORNERS.has(point)) continue
      const to = face.points[point]!
      const [x, y] = to
      let best: CurvePull | undefined
      for (let k = 1; k < ids.length; k++) {
        const [a, b] = [drawn[k - 1]!, drawn[k]!],
          [dx, dy] = [b[0] - a[0], b[1] - a[1]],
          length = Math.hypot(dx, dy)
        if (length < 1e-6) continue
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length ** 2)),
          off = Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y)
        if (best && off >= best.off) continue
        best = {
          point,
          at: {vertices: [ids[k - 1]!, ids[k]!, ids[k]!], weights: [1 - t, t, 0]},
          to,
          across: [-dy / length, dx / length],
          off,
        }
      }
      if (best) out.push(best)
    }
  }
  return out
}
