// A person seen from the side: the outline from the forehead to the throat. No other picture shows how far the
// nose, the lips and the chin stand out, or how the tip of the nose is turned.
import type {FacePoint} from './body.ts'
import {lab} from './colors.ts'
import {view} from './face.ts'
import type {Person} from './references.ts'
import {nearestTriangles} from './project.ts'
import type {Look, Pull} from './sculpt.ts'
import {HEAD_VERTICES} from './stage.ts'

/** A place of the outline, with the way out of the head. */
export interface Rim {
  readonly x: number
  readonly y: number
  readonly nx: number
  readonly ny: number
}

export interface Profile {
  readonly name: string
  readonly person: Person
  readonly rim: ReadonlyArray<Rim>
  /** As `view` takes it. */
  readonly camera: number[]
}

/** Which side of the figure's head may be the face: +1 is the right side of the picture. */
type Side = 1 | -1

/** The outline of the upper part of a figure on one side, to a fraction of a pixel, where bare skin ends at it. */
export function rimOf({pixels, figure, backdrop}: Pick<Person, 'pixels' | 'figure' | 'backdrop'>, side: Side): Rim[] {
  if (!figure) return []
  const {width, data} = pixels,
    {left, right, top, bottom, mask} = figure,
    tall = bottom - top,
    last = Math.min(bottom, Math.round(top + 0.2 * tall))
  const colorAt = (x: number, y: number): [number, number, number] => {
    const i = 4 * (Math.max(0, Math.min(pixels.height - 1, y)) * width + Math.max(0, Math.min(width - 1, x)))
    return [data[i]!, data[i + 1]!, data[i + 2]!]
  }
  const off = (x: number, y: number) => {
    const c = colorAt(x, y)
    return Math.abs(c[0] - backdrop[0]) + Math.abs(c[1] - backdrop[1]) + Math.abs(c[2] - backdrop[2])
  }
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < bottom && mask.data[y * width + x] === 1
  // The head alone: the hair behind it does not matter, and the shoulders come later.
  const middle: number[] = []
  for (let y = top; y < last; y++) {
    let [a, b] = [right, left]
    for (let x = left; x < right; x++)
      if (solid(x, y)) {
        a = Math.min(a, x)
        b = Math.max(b, x)
      }
    middle[y] = (a + b) / 2
  }
  const inner = Math.max(2, Math.round(0.004 * tall)),
    out: (Rim & {readonly color: readonly [number, number, number]})[] = []
  for (let y = top + 2; y < last; y++)
    for (let x = Math.max(2, left - 1); x < Math.min(width - 2, right + 1); x++) {
      if (!solid(x, y) || (x - middle[y]!) * side < 0) continue
      if (solid(x + 1, y) && solid(x - 1, y) && solid(x, y + 1) && solid(x, y - 1)) continue
      // Out of the head: away from what is solid around here.
      let [nx, ny] = [0, 0]
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++)
          if (solid(x + i, y + j) && i * i + j * j <= 10) {
            nx -= i
            ny -= j
          }
      const long = Math.hypot(nx, ny)
      if (long < 1) continue
      nx /= long
      ny /= long
      const along = (d: number) => {
        const [px, py] = [x + d * nx, y + d * ny],
          [x0, y0] = [Math.floor(px), Math.floor(py)],
          [u, v] = [px - x0, py - y0]
        return (
          (off(x0, y0) * (1 - u) + off(x0 + 1, y0) * u) * (1 - v) +
          (off(x0, y0 + 1) * (1 - u) + off(x0 + 1, y0 + 1) * u) * v
        )
      }
      // The outline is where half of the skin's colour is left.
      const [full, none] = [(along(-2) + along(-3)) / 2, (along(3) + along(4)) / 2],
        half = (full + none) / 2
      if (full - none < 30) continue
      let at: number | null = null
      for (let d = -2; d < 3; d += 0.25)
        if (along(d) >= half && along(d + 0.25) < half) {
          at = d + (0.25 * (along(d) - half)) / Math.max(1e-6, along(d) - along(d + 0.25))
          break
        }
      if (at === null) continue
      const color = lab(colorAt(Math.round(x - inner * nx), Math.round(y - inner * ny)))
      out.push({x: x + 0.5 + at * nx, y: y + 0.5 + at * ny, nx, ny, color})
    }
  // Skin is what stands out furthest: the tip of the nose.
  const tip = out.filter(p => p.y > top + 0.045 * tall).sort((a, b) => side * (b.x - a.x))[0]
  if (!tip) return []
  const near = out.filter(p => Math.hypot(p.x - tip.x, p.y - tip.y) < 0.02 * tall)
  const skin = [0, 1, 2].map(c => near.map(p => p.color[c]!).sort((a, b) => a - b)[near.length >> 1]!)
  return out.filter(({color}) => {
    const [l, a, b] = color
    return Math.abs(l - skin[0]!) < 17 && Math.hypot(a - skin[1]!, b - skin[2]!) < 15
  })
}

type Flat = readonly [number, number]
/** The outline of the head as a camera at its side sees it, each place on the triangle that makes it. */
interface Edge {
  readonly x: number
  readonly y: number
  readonly at: FacePoint
}
function edgeOf(
  positions: Float32Array,
  triangles: Uint32Array,
  camera: ReadonlyArray<number>,
  center: readonly [number, number, number],
): Edge[] {
  const place = view(camera, center),
    side = Math.sign(camera[0]!),
    flat = new Float32Array(3 * HEAD_VERTICES)
  // A window of its own, 0.6 mm to the pixel, whatever the size of the picture.
  const fine = 1667 / camera[3]!,
    size = 460
  for (let v = 0; v < HEAD_VERTICES; v++) {
    const [x, y] = place(positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!)
    flat[3 * v] = (x - camera[4]!) * fine + size / 2
    flat[3 * v + 1] = (y - camera[5]!) * fine + size / 2
    flat[3 * v + 2] = side * positions[3 * v]!
  }
  const ids = nearestTriangles(flat, triangles, size, size),
    out: Edge[] = []
  for (let y = 1; y < size - 1; y++)
    for (let x = 1; x < size - 1; x++) {
      const id = ids[y * size + x]!
      if (id < 0) continue
      if (
        ids[y * size + x + 1]! >= 0 &&
        ids[y * size + x - 1]! >= 0 &&
        ids[(y + 1) * size + x]! >= 0 &&
        ids[(y - 1) * size + x]! >= 0
      )
        continue
      const vertices = [triangles[3 * id]!, triangles[3 * id + 1]!, triangles[3 * id + 2]!] as const
      const [px, py] = [x + 0.5, y + 0.5],
        [a, b, c] = vertices.map(v => [flat[3 * v]!, flat[3 * v + 1]!] as const) as [Flat, Flat, Flat],
        area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]),
        v = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area,
        w = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area
      out.push({
        x: (px - size / 2) / fine + camera[4]!,
        y: (py - size / 2) / fine + camera[5]!,
        at: {vertices, weights: [1 - v - w, v, w]},
      })
    }
  return out
}

export interface Met {
  readonly rim: Rim
  readonly edge: Edge
  /** Pixels the head has to move along the normal to be where the picture has it. */
  readonly off: number
}
/** For each place of the picture's outline the one of the head that belongs to it. */
export function meetRim(
  rim: ReadonlyArray<Rim>,
  positions: Float32Array,
  triangles: Uint32Array,
  camera: ReadonlyArray<number>,
  center: readonly [number, number, number],
  /** mm */
  reach: number,
): Met[] {
  const edges = edgeOf(positions, triangles, camera, center),
    within = (reach / 1000) * camera[3]!
  return rim.flatMap(p => {
    let best: Edge | null = null,
      least = within ** 2
    for (const e of edges) {
      const [dx, dy] = [e.x - p.x, e.y - p.y]
      // Along the outline it is easier to be wrong than across it.
      const across = dx * p.nx + dy * p.ny,
        d = across ** 2 + 0.6 * (dx * dx + dy * dy - across ** 2)
      if (d < least) {
        least = d
        best = e
      }
    }
    return best ? [{rim: p, edge: best, off: (p.x - best.x) * p.nx + (p.y - best.y) * p.ny}] : []
  })
}

/** Finds from where a side view was taken. Null when no side of the figure is like this face. */
export function profileOf(
  person: Person,
  positions: Float32Array,
  triangles: Uint32Array,
  center: readonly [number, number, number],
  /** Pixels per metre, as other pictures of the same sheet tell. */
  scale: number,
): (Profile & {readonly far: number}) | null {
  let found: (Profile & {far: number}) | null = null
  for (const side of [-1, 1] as const) {
    const rim = rimOf(person, side)
    if (rim.length < 25) continue
    const {top, bottom} = person.figure!
    const tip = rim.filter(p => p.y > top + 0.045 * (bottom - top)).sort((a, b) => side * (b.x - a.x))[0]!
    let nose = 0
    for (let v = 0; v < HEAD_VERTICES; v++) if (positions[3 * v + 2]! > positions[3 * nose + 2]!) nose = v
    let camera = [-90 * side, 0, 0, scale, 0, 0, 0.3]
    const [x, y] = view(camera, center)(positions[3 * nose]!, positions[3 * nose + 1]!, positions[3 * nose + 2]!)
    camera = [-90 * side, 0, 0, scale, tip.x - x, tip.y - y, 0.3]
    let met: Met[] = []
    for (const reach of [16, 14, 12, 10, 8, 7, 6, 6, 6, 6]) {
      met = meetRim(rim, positions, triangles, camera, center, reach)
      if (met.length < 20) break
      camera = settle(camera, met, scale)
    }
    if (met.length < Math.max(20, 0.5 * rim.length)) continue
    const far = (1000 / camera[3]!) * (met.reduce((sum, m) => sum + Math.abs(m.off), 0) / met.length)
    if (far < 2.6 && (!found || met.length / (1 + far) > found.rim.length / (1 + found.far)))
      found = {name: person.from, person, rim, camera, far}
  }
  return found
}

/** The camera again, for a face that has changed. */
export function settleCamera(
  profile: Profile,
  positions: Float32Array,
  triangles: Uint32Array,
  center: readonly [number, number, number],
): Profile {
  let {camera} = profile
  const usual = camera[3]!
  for (let k = 0; k < 4; k++)
    camera = settle(camera, meetRim(profile.rim, positions, triangles, camera, center, 6), usual)
  return {...profile, camera}
}

/** One step for tilt, size and place of the camera. */
function settle(camera: ReadonlyArray<number>, met: ReadonlyArray<Met>, usual: number): number[] {
  const m = new Float64Array(16),
    r = new Float64Array(4)
  const add = (row: readonly number[], wanted: number, w: number) => {
    for (let i = 0; i < 4; i++) {
      r[i]! += w * row[i]! * wanted
      for (let j = 0; j < 4; j++) m[4 * i + j]! += w * row[i]! * row[j]!
    }
  }
  const [cx, cy] = [camera[4]!, camera[5]!],
    rad = Math.PI / 180
  for (const {rim, edge, off} of met) {
    const [x, y] = [edge.x - cx, edge.y - cy]
    // Per degree, per hundredth of the size, per pixel.
    add(
      [rad * (-y * rim.nx + x * rim.ny), 0.01 * (x * rim.nx + y * rim.ny), rim.nx, rim.ny],
      off,
      1 / (1 + Math.abs(off)),
    )
  }
  const count = met.length
  add([1, 0, 0, 0], -camera[2]!, 0.002 * count)
  add([0, 1, 0, 0], 100 * (usual / camera[3]! - 1), 0.02 * count)
  for (let i = 0; i < 4; i++) m[5 * i]! += 1e-6
  const s = gauss(m, r)
  const [tilt, grow, dx, dy] = s as [number, number, number, number]
  return [camera[0]!, 0, camera[2]! + tilt, camera[3]! * (1 + 0.01 * grow), cx + dx, cy + dy, camera[6]!]
}
function gauss(m: Float64Array, r: Float64Array): number[] {
  const n = r.length
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const f = m[j * n + i]! / m[i * n + i]!
      for (let k = i; k < n; k++) m[j * n + k]! -= f * m[i * n + k]!
      r[j]! -= f * r[i]!
    }
  const out = Array.from(r)
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) out[i]! -= m[i * n + k]! * out[k]!
    out[i]! /= m[i * n + i]!
  }
  return out
}

/** What a side view says to the sculpting. */
export function profileLook(
  {rim, camera}: Profile,
  positions: Float32Array,
  triangles: Uint32Array,
  center: readonly [number, number, number],
  /** mm that a place of the outline may be off. */
  sigma: number,
  isNeck: (vertex: number) => boolean,
): Look {
  const size = camera[3]!,
    w = 1000 / size / sigma
  const pulls = meetRim(rim, positions, triangles, camera, center, 6).map(({rim: p, edge}): Pull => ({
    at: edge.at,
    to: [p.x, p.y],
    // How somebody holds the head decides where the throat is.
    along: [[p.nx, p.ny, isNeck(edge.at.vertices[0]) ? 0.25 * w : w]],
  }))
  const mm = size / 1000
  return {
    camera,
    usual: camera,
    spread: [3, 0.5, 2, 0.02 * size, 2 * mm, 2 * mm, 0.02],
    step: [1, 1, 1, 0.01 * size, 0.01 * size, 0.01 * size, 0.05],
    pulls,
  }
}
