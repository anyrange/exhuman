// Projects the solved mesh as the stage camera does and fills its silhouette on a small grid, so that a
// step of the fit needs no render.
import {emptyMask, type Mask} from './mask.ts'

/** A camera that circles the character at a fixed height and looks at its axis. */
export interface Orbit {
  /** Degrees around the character: 0 is its front, 90 its left side, 180 its back. */
  readonly azimuth: number
  /** Degrees above the target. */
  readonly elevation?: number
  readonly target: readonly [number, number, number]
  readonly distance: number
}

/** Where the picture plane through the target lies on the grid. */
export interface Placement {
  /** Pixels per metre. */
  readonly scale: number
  readonly x: number
  readonly y: number
  /** Degrees, clockwise in the picture. */
  readonly roll?: number
}

export const cameraPosition = ({azimuth, elevation = 0, target, distance}: Orbit): [number, number, number] => {
  const a = (azimuth * Math.PI) / 180,
    e = (elevation * Math.PI) / 180,
    level = distance * Math.cos(e)
  return [target[0] + level * Math.sin(a), target[1] + distance * Math.sin(e), target[2] + level * Math.cos(a)]
}

/** Grid x, y and depth towards the camera for each of the first `count` vertices. */
export function project(
  positions: ArrayLike<number>,
  {azimuth, elevation = 0, target, distance}: Orbit,
  {scale, x: x0, y: y0, roll = 0}: Placement,
  out = new Float32Array(positions.length),
  count = positions.length / 3,
): Float32Array {
  const a = (azimuth * Math.PI) / 180,
    [sin, cos] = [Math.sin(a), Math.cos(a)],
    e = (elevation * Math.PI) / 180,
    [se, ce] = [Math.sin(e), Math.cos(e)],
    r = (roll * Math.PI) / 180,
    [sr, cr] = [Math.sin(r), Math.cos(r)]
  for (let i = 0; i < 3 * count; i += 3) {
    const px = positions[i]! - target[0],
      py = positions[i + 1]! - target[1],
      pz = positions[i + 2]! - target[2]
    const level = px * sin + pz * cos,
      depth = py * se + level * ce,
      k = (scale * distance) / Math.max(0.05, distance - depth)
    const u = (px * cos - pz * sin) * k,
      v = (level * se - py * ce) * k
    out[i] = x0 + u * cr - v * sr
    out[i + 1] = y0 + u * sr + v * cr
    out[i + 2] = depth
  }
  return out
}

/** Calls `span` for each row of a triangle, with the first column inside and the one after the last. */
function rows(
  p: Float32Array,
  a: number,
  b: number,
  c: number,
  width: number,
  height: number,
  span: (y: number, from: number, to: number) => void,
) {
  const ax = p[a]!,
    ay = p[a + 1]!,
    bx = p[b]!,
    by = p[b + 1]!,
    cx = p[c]!,
    cy = p[c + 1]!
  const top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
    bottom = Math.min(height - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
  for (let y = top; y <= bottom; y++) {
    const at = y + 0.5
    let from = Infinity,
      to = -Infinity
    if (ay <= at !== by <= at) {
      const x = ax + ((at - ay) * (bx - ax)) / (by - ay)
      from = Math.min(from, x)
      to = Math.max(to, x)
    }
    if (by <= at !== cy <= at) {
      const x = bx + ((at - by) * (cx - bx)) / (cy - by)
      from = Math.min(from, x)
      to = Math.max(to, x)
    }
    if (cy <= at !== ay <= at) {
      const x = cx + ((at - cy) * (ax - cx)) / (ay - cy)
      from = Math.min(from, x)
      to = Math.max(to, x)
    }
    const first = Math.max(0, Math.ceil(from - 0.5)),
      end = Math.min(width, Math.floor(to - 0.5) + 1)
    if (end > first) span(y, first, end)
  }
}

export function silhouette(
  projected: Float32Array,
  triangles: ArrayLike<number>,
  width: number,
  height: number,
  out: Mask = emptyMask(width, height),
): Mask {
  const {data} = out
  data.fill(0)
  for (let t = 0; t < triangles.length; t += 3)
    rows(projected, 3 * triangles[t]!, 3 * triangles[t + 1]!, 3 * triangles[t + 2]!, width, height, (y, from, to) => {
      data.fill(1, y * width + from, y * width + to)
    })
  return out
}

/** For each pixel the triangle nearest to the camera (its index in `triangles` / 3), or -1. */
export function nearestTriangles(
  projected: Float32Array,
  triangles: ArrayLike<number>,
  width: number,
  height: number,
): Int32Array {
  const ids = new Int32Array(width * height).fill(-1),
    depth = new Float32Array(width * height).fill(-Infinity)
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [3 * triangles[t]!, 3 * triangles[t + 1]!, 3 * triangles[t + 2]!]
    const [ax, ay, bx, by, cx, cy] = [
      projected[a]!,
      projected[a + 1]!,
      projected[b]!,
      projected[b + 1]!,
      projected[c]!,
      projected[c + 1]!,
    ]
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if (Math.abs(area) < 1e-9) continue
    const [az, bz, cz] = [projected[a + 2]!, projected[b + 2]!, projected[c + 2]!]
    rows(projected, a, b, c, width, height, (y, from, to) => {
      for (let x = from; x < to; x++) {
        const [px, py] = [x + 0.5 - ax, y + 0.5 - ay]
        const v = (px * (cy - ay) - (cx - ax) * py) / area,
          w = ((bx - ax) * py - px * (by - ay)) / area
        const z = az + v * (bz - az) + w * (cz - az),
          i = y * width + x
        if (z > depth[i]!) {
          depth[i] = z
          ids[i] = t / 3
        }
      }
    })
  }
  return ids
}
