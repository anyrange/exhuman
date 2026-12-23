// Reads a person's complexion from a portrait: every spot of the face is looked up in the picture, the light of
// the room is taken out, and what is left is kept as a ratio to the person's own plain skin (skin/photo-map.ts).
import {emptyPlanes, onPhoto, photoSize, photoSpan, type PhotoPlanes} from '../skin/photo-map.ts'
import {linear} from './colors.ts'
import {FEATURES, SKIN_POINTS, faceLength, type Face, type Point} from './face-points.ts'
import type {Pixels, Rgb} from './picture.ts'
import {blur, medianOf, ramp, smoothKnown} from './planes.ts'
import {nearestTriangles} from './project.ts'

/** A portrait beside the character's own face, seen from the same side. */
export interface Portrait {
  readonly pixels: Pixels
  /** The points of the face in the picture. */
  readonly face: Face
  /** The same points in the character's own render. */
  readonly drawn: Face
  /** The head's vertices in that render: x, y, and depth towards the camera in metres. */
  readonly projected: Float32Array
  /** For each vertex the cosine between its skin and the line of sight. */
  readonly facing: Float32Array
}

export interface HeadMesh {
  /** The resting head, on which the map lies. */
  readonly rest: ArrayLike<number>
  readonly triangles: Uint32Array
  readonly vertices: number
}

const N = photoSize
const MM = N / photoSpan

/** How much each vertex faces a camera that looks along `sight`. */
export function facingOf(
  positions: ArrayLike<number>,
  {triangles, vertices}: HeadMesh,
  camera: readonly [number, number, number],
): Float32Array {
  const normals = new Float64Array(3 * vertices)
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [3 * triangles[t]!, 3 * triangles[t + 1]!, 3 * triangles[t + 2]!]
    const [ux, uy, uz] = [0, 1, 2].map(k => positions[b + k]! - positions[a + k]!) as [number, number, number],
      [vx, vy, vz] = [0, 1, 2].map(k => positions[c + k]! - positions[a + k]!) as [number, number, number]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normals[v + k]! += n[k]!
  }
  const out = new Float32Array(vertices)
  for (let i = 0; i < vertices; i++) {
    const [x, y, z] = [0, 1, 2].map(k => camera[k]! - positions[3 * i + k]!) as [number, number, number],
      [nx, ny, nz] = [normals[3 * i]!, normals[3 * i + 1]!, normals[3 * i + 2]!]
    out[i] = (x * nx + y * ny + z * nz) / (Math.hypot(x, y, z) * Math.hypot(nx, ny, nz) || 1)
  }
  return out
}

/**
 * Carries points of the render over to the picture. The finder's points are the pairs; between them the offset is
 * the mean of the nearest ones.
 */
export function carry(drawn: Face, face: Face): (x: number, y: number) => Point {
  const from = drawn.points.slice(0, SKIN_POINTS),
    to = face.points.slice(0, SKIN_POINTS)
  const mean = (points: ReadonlyArray<Point>, c: 0 | 1) => points.reduce((sum, p) => sum + p[c], 0) / points.length
  const [ax, ay, bx, by] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)]
  let re = 0,
    im = 0,
    norm = 0
  for (const [i, [px, py]] of from.entries()) {
    const [x, y, u, v] = [px - ax, py - ay, to[i]![0] - bx, to[i]![1] - by]
    re += u * x + v * y
    im += v * x - u * y
    norm += x * x + y * y
  }
  const [c, s] = [re / norm, im / norm]
  const place = (x: number, y: number): Point => [bx + c * (x - ax) - s * (y - ay), by + s * (x - ax) + c * (y - ay)]
  const off = from.map(([x, y], i) => {
    const [u, v] = place(x, y)
    return [to[i]![0] - u, to[i]![1] - v] as const
  })
  const soft = (0.02 * faceLength(drawn)) ** 2
  return (x, y) => {
    let sum = 0,
      dx = 0,
      dy = 0
    for (let i = 0; i < from.length; i++) {
      const d = (x - from[i]![0]) ** 2 + (y - from[i]![1]) ** 2 + soft,
        w = 1 / (d * d)
      sum += w
      dx += w * off[i]![0]
      dy += w * off[i]![1]
    }
    const [u, v] = place(x, y)
    return [u + dx / sum, v + dy / sum]
  }
}

/** Linear light of the picture around a point, averaged over a square of `size` pixels. */
function sampler({width, height, data}: Pixels, size: number) {
  const steps = Math.max(1, Math.min(6, Math.round(size)))
  const table = Float32Array.from({length: 256}, (_, i) => linear([i, i, i])[0])
  return (x: number, y: number): Rgb | null => {
    const sum: [number, number, number] = [0, 0, 0]
    for (let j = 0; j < steps; j++)
      for (let i = 0; i < steps; i++) {
        const u = x + ((i + 0.5) / steps - 0.5) * size - 0.5,
          v = y + ((j + 0.5) / steps - 0.5) * size - 0.5
        const x0 = Math.floor(u),
          y0 = Math.floor(v)
        if (x0 < 0 || y0 < 0 || x0 + 1 >= width || y0 + 1 >= height) return null
        const [fx, fy] = [u - x0, v - y0],
          at = 4 * (y0 * width + x0)
        for (let c = 0; c < 3; c++) {
          const top = table[data[at + c]!]! * (1 - fx) + table[data[at + 4 + c]!]! * fx,
            low = table[data[at + 4 * width + c]!]! * (1 - fx) + table[data[at + 4 * width + 4 + c]!]! * fx
          sum[c]! += top * (1 - fy) + low * fy
        }
      }
    return sum.map(v => v / steps ** 2) as unknown as Rgb
  }
}

const EYES = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
]
const BROWS = [
  [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
]
const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
const NOSTRILS = [
  [98, 97, 2, 94, 19, 125, 44, 220, 115, 48, 64],
  [327, 326, 2, 94, 19, 354, 274, 440, 344, 278, 294],
]

/** 1 within `inner` texels of the outline or inside it, falling to 0 at `outer`. */
function near(polygon: ReadonlyArray<Point>, inner: number, outer: number, mark: (i: number, value: number) => void) {
  const xs = polygon.map(p => p[0]),
    ys = polygon.map(p => p[1])
  const [left, right] = [Math.max(0, Math.floor(Math.min(...xs) - outer)), Math.min(N - 1, Math.max(...xs) + outer)],
    [low, high] = [Math.max(0, Math.floor(Math.min(...ys) - outer)), Math.min(N - 1, Math.max(...ys) + outer)]
  for (let y = low; y <= high; y++)
    for (let x = left; x <= right; x++) {
      let inside = false,
        least = Infinity
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [ax, ay] = polygon[i]!,
          [bx, by] = polygon[j]!
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
        const [ex, ey] = [bx - ax, by - ay],
          t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)))
        least = Math.min(least, Math.hypot(x - ax - t * ex, y - ay - t * ey))
      }
      const value = inside ? 1 : 1 - ramp(inner, outer, least)
      if (value > 0) mark(y * N + x, value)
    }
}

/** What one portrait says about the skin; `weight` says how well it sees each spot. Null when it shows no skin. */
export function readComplexion(portrait: Portrait, mesh: HeadMesh): PhotoPlanes | null {
  const {pixels, face, drawn, projected, facing} = portrait
  const {rest, triangles, vertices} = mesh
  // The resting head on the map; of layers that lie over each other the outermost shows.
  const laid = new Float32Array(3 * vertices),
    there = new Float32Array(2 * vertices)
  const place = carry(drawn, face)
  for (let i = 0; i < vertices; i++) {
    const [x, y, z] = [rest[3 * i]!, rest[3 * i + 1]!, rest[3 * i + 2]!]
    const [u, v] = onPhoto(x, y, z)
    laid[3 * i] = u
    laid[3 * i + 1] = v
    laid[3 * i + 2] = Math.hypot(x, z - 0.012)
    if (u > -40 && u < N + 40 && v > -40 && v < N + 40) {
      const [px, py] = place(projected[3 * i]!, projected[3 * i + 1]!)
      there[2 * i] = px
      there[2 * i + 1] = py
    }
  }
  // Triangles across the back of the head would be drawn over the whole map.
  const shown = triangles.filter((_, k) => {
    const t = k - (k % 3)
    const [a, b, c] = [laid[3 * triangles[t]!]!, laid[3 * triangles[t + 1]!]!, laid[3 * triangles[t + 2]!]!]
    return Math.max(a, b, c) - Math.min(a, b, c) < N / 4
  })
  const over = nearestTriangles(laid, shown, N, N)
  // What the nose or a cheek hides from this camera.
  const seenWidth = 400
  const [left, top, right, bottom] = bounds(projected, vertices)
  const zoom = seenWidth / (right - left),
    seenHeight = Math.ceil((bottom - top) * zoom)
  const small = new Float32Array(3 * vertices)
  for (let i = 0; i < vertices; i++) {
    small[3 * i] = (projected[3 * i]! - left) * zoom
    small[3 * i + 1] = (projected[3 * i + 1]! - top) * zoom
    small[3 * i + 2] = projected[3 * i + 2]!
  }
  const first = nearestTriangles(small, triangles, seenWidth, seenHeight)
  const light = new Float32Array(N * N),
    red = new Float32Array(N * N),
    blue = new Float32Array(N * N),
    known = new Float32Array(N * N)
  // 112 mm lie between the brows and the chin of the resting face.
  const sample = sampler(pixels, faceLength(face) / 112 / MM)
  for (let i = 0; i < over.length; i++) {
    const t = over[i]!
    if (t < 0) continue
    const ids = [shown[3 * t]!, shown[3 * t + 1]!, shown[3 * t + 2]!] as const
    const [a, b, c] = ids.map(v => [laid[3 * v]!, laid[3 * v + 1]!] as const) as [Point, Point, Point]
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]),
      [dx, dy] = [(i % N) + 0.5 - a[0], Math.floor(i / N) + 0.5 - a[1]]
    const v = (dx * (c[1] - a[1]) - (c[0] - a[0]) * dy) / area,
      w = ((b[0] - a[0]) * dy - dx * (b[1] - a[1])) / area,
      u = 1 - v - w
    const mix = (from: Float32Array, size: number, k: number) =>
      from[size * ids[0] + k]! * u + from[size * ids[1] + k]! * v + from[size * ids[2] + k]! * w
    const toward = mix(facing, 1, 0)
    if (toward < 0.2) continue
    const sx = Math.floor(mix(small, 3, 0)),
      sy = Math.floor(mix(small, 3, 1))
    const front = first[sy * seenWidth + sx] ?? -1
    if (front >= 0) {
      const depth = Math.max(...[0, 1, 2].map(k => small[3 * triangles[3 * front + k]! + 2]!))
      if (depth - mix(small, 3, 2) > 0.008) continue
    }
    const color = sample(mix(there, 2, 0), mix(there, 2, 1))
    if (!color) continue
    const [r, g, bl] = color.map(value => Math.log(value + 0.002)) as unknown as Rgb
    light[i] = g
    red[i] = r - g
    blue[i] = bl - g
    known[i] = ramp(0.25, 0.62, toward)
  }
  return cleaned({light, red, blue, known}, marksOnMap(portrait, mesh, laid))
}

function bounds(projected: Float32Array, vertices: number): [number, number, number, number] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < vertices; i++) {
    left = Math.min(left, projected[3 * i]!)
    right = Math.max(right, projected[3 * i]!)
    top = Math.min(top, projected[3 * i + 1]!)
    bottom = Math.max(bottom, projected[3 * i + 1]!)
  }
  return [left, top, right + 1e-3, bottom + 1e-3]
}

/** The finder's points on the map, from the nearest vertex that faces the camera. */
function marksOnMap({drawn, projected, facing}: Portrait, {vertices}: HeadMesh, laid: Float32Array): Point[] {
  const ids = [...new Set([...EYES, ...BROWS, ...NOSTRILS, LIPS, FEATURES.jaw].flat())]
  const out: Point[] = []
  for (const id of ids) {
    const [x, y] = drawn.points[id]!
    const best: [number, number][] = []
    for (let i = 0; i < vertices; i++) {
      if (facing[i]! < 0.05) continue
      const d = (projected[3 * i]! - x) ** 2 + (projected[3 * i + 1]! - y) ** 2
      if (best.length < 3 || d < best[2]![0]) {
        best.push([d, i])
        best.sort((a, b) => a[0] - b[0])
        best.length = Math.min(3, best.length)
      }
    }
    const weights = best.map(([d]) => 1 / (d + 0.01)),
      all = weights.reduce((sum, w) => sum + w, 0)
    const at = (c: 0 | 1) => best.reduce((sum, [, i], k) => sum + laid[3 * i + c]! * weights[k]!, 0) / all
    out[id] = [at(0), at(1)]
  }
  return out
}

interface Seen {
  readonly light: Float32Array
  readonly red: Float32Array
  readonly blue: Float32Array
  readonly known: Float32Array
}

/** Height on the map in millimetres above eye level. */
const heightOf = (i: number) => (Math.floor(i / N) + 0.5) / MM - (photoSpan - 90)
const acrossOf = (i: number) => ((i % N) + 0.5) / MM - photoSpan / 2

/** Takes out the light, the hair and the features, and closes the gaps they leave. */
function cleaned({light, red, blue, known}: Seen, marks: ReadonlyArray<Point>): PhotoPlanes | null {
  const {weight} = emptyPlanes()
  // Lips and nostrils are painted by the character itself. Lashes hide the lids, which take the skin around them.
  const lids = new Float32Array(N * N),
    feature = new Float32Array(N * N),
    hairy = new Float32Array(N * N)
  const outline = (ids: readonly number[]) => ids.map(i => marks[i]!)
  const mark = (into: Float32Array) => (i: number, value: number) => {
    into[i] = Math.max(into[i]!, value)
  }
  for (const eye of EYES) near(outline(eye), 2.5 * MM, 6 * MM, mark(lids))
  near(outline(LIPS), 0.8 * MM, 3 * MM, mark(feature))
  for (const nostril of NOSTRILS) near(outline(nostril), 0.2 * MM, 2 * MM, mark(feature))
  for (const brow of BROWS) near(outline(brow), 2.5 * MM, 4.5 * MM, mark(hairy))
  const sure = known.map((k, i) => k * (1 - feature[i]!) * (1 - hairy[i]!) * (1 - lids[i]!))

  // Plain skin is what most of the cheeks, the nose and the forehead show.
  const middle = (i: number) => sure[i]! > 0.8 && Math.abs(acrossOf(i)) < 62 && heightOf(i) > -35 && heightOf(i) < 45
  const base = [light, red, blue].map(p => medianOf(p, middle)) as [number, number, number]
  let count = 0
  for (let i = 0; i < sure.length; i += 7) if (middle(i)) count++
  if (count < 400) return null
  for (const [k, plane] of [light, red, blue].entries())
    for (let i = 0; i < plane.length; i++) plane[i] = known[i]! > 0 ? plane[i]! - base[k]! : 0

  // Hair over the face: far darker than the skin around it, wider than a mole, or of another hue.
  const patch = smoothKnown(light, known, N, N, 1.6 * MM),
    strand = smoothKnown(light, known, N, N, 0.45 * MM),
    hueRed = smoothKnown(red, known, N, N, 1.6 * MM),
    hueBlue = smoothKnown(blue, known, N, N, 1.6 * MM)
  for (let pass = 0; pass < 3; pass++) {
    const around = smoothKnown(light, sure, N, N, 14 * MM),
      aroundRed = smoothKnown(red, sure, N, N, 14 * MM),
      aroundBlue = smoothKnown(blue, sure, N, N, 14 * MM)
    for (let i = 0; i < sure.length; i++) {
      if (!sure[i]) continue
      const rim = Math.max(ramp(24, 40, heightOf(i)), ramp(50, 66, Math.abs(acrossOf(i))))
      const deep = Math.min(0, around[i]!) - patch[i]!,
        thin = Math.min(0, around[i]!) - strand[i]!
      const hue = Math.hypot(hueRed[i]! - aroundRed[i]!, 0.6 * (hueBlue[i]! - aroundBlue[i]!))
      const hair = Math.max(
        ramp(0.34, 0.5, deep),
        ramp(0.75, 1.05, -patch[i]!),
        rim * ramp(0.2, 0.36, thin),
        ramp(0.24, 0.4, hue),
      )
      sure[i]! *= 1 - hair
    }
  }
  // Step back from what was taken out: hair blurs into the skin beside it.
  const eroded = blur(
    sure.map(v => (v > 0.6 ? 1 : 0)),
    N,
    N,
    1.6 * MM,
  )
  for (let i = 0; i < sure.length; i++) sure[i]! *= ramp(0.8, 0.99, eroded[i]!)
  const support = blur(sure, N, N, 5 * MM)

  const [lowLight, midLight] = [smoothKnown(light, sure, N, N, 13 * MM), smoothKnown(light, sure, N, N, 4 * MM)]
  const [lowRed, lowBlue] = [smoothKnown(red, sure, N, N, 13 * MM), smoothKnown(blue, sure, N, N, 13 * MM)],
    [midRed, midBlue] = [smoothKnown(red, sure, N, N, 4 * MM), smoothKnown(blue, sure, N, N, 4 * MM)]
  // Light falls from one side; what both halves of the face share is more likely the skin's own.
  const both = (plane: Float32Array, i: number) => (plane[i]! + plane[i - (i % N) + N - 1 - (i % N)]!) / 2
  const holding = (v: number, most: number) => most * Math.tanh(v / most)
  const out = emptyPlanes()
  for (let i = 0; i < sure.length; i++) {
    const s = sure[i]!
    // Shine is lighter than the skin and as pale as the lamp: it is not pigment.
    const fine = light[i]! - midLight[i]!,
      // Beside a border it stems from the few spots along it, which would draw the border as a line.
      inside = ramp(0.4, 0.85, support[i]!),
      mid = inside * (midLight[i]! - lowLight[i]!)
    out.light[i] =
      s * holding(fine > 0 ? 0.75 * fine : 1.3 * fine, 1.2) +
      0.45 * (mid > 0 ? 0.5 * mid : mid) +
      0.3 * holding(both(lowLight, i), 0.35)
    // Light that skin throws on skin is warm: beside the nose and between the brows it is not blush.
    out.red[i] =
      s * holding(red[i]! - midRed[i]!, 0.3) +
      0.55 * inside * (midRed[i]! - lowRed[i]!) +
      0.6 * holding(both(lowRed, i), 0.22)
    out.blue[i] =
      s * holding(blue[i]! - midBlue[i]!, 0.45) +
      0.55 * inside * (midBlue[i]! - lowBlue[i]!) +
      0.55 * holding(both(lowBlue, i), 0.3)
  }
  // Brows and strands are filled from around them; the edge of the face and the features fade into the own skin.
  for (let i = 0; i < weight.length; i++) {
    const height = heightOf(i)
    weight[i] =
      ramp(0.25, 0.9, support[i]!) *
      ramp(0.25, 0.75, known[i]!) *
      (1 - feature[i]!) *
      (1 - 0.3 * lids[i]!) *
      ramp(-112, -98, height) *
      (1 - ramp(80, 88, height)) *
      (1 - ramp(92, 102, Math.abs(acrossOf(i))))
  }
  const soft = blur(weight, N, N, 2.2 * MM)
  for (let i = 0; i < weight.length; i++) weight[i] = Math.min(weight[i]!, ramp(0.05, 0.95, soft[i]!))
  // The middle of the map is the tone of the look.
  for (const plane of [out.light, out.red, out.blue]) {
    const own = medianOf(plane, i => middle(i) && weight[i]! > 0.8)
    for (let i = 0; i < plane.length; i++) plane[i]! -= own
  }
  return {...out, weight}
}

/** Several portraits as one: each spot is taken from the one that sees it best. */
export function together(parts: ReadonlyArray<{readonly planes: PhotoPlanes; readonly share: number}>): PhotoPlanes {
  if (parts.length === 1) return parts[0]!.planes
  const out = emptyPlanes()
  for (let i = 0; i < out.weight.length; i++) {
    let sum = 0,
      none = 1
    for (const {planes, share} of parts) {
      const w = (planes.weight[i]! * share) ** 4
      sum += w
      none *= 1 - planes.weight[i]!
      for (const key of ['light', 'red', 'blue'] as const) out[key][i]! += w * planes[key][i]!
    }
    if (sum > 0) for (const key of ['light', 'red', 'blue'] as const) out[key][i]! /= sum
    out.weight[i] = 1 - none
  }
  return out
}
