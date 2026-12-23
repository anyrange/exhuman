// The measurements that the checks of `exh qa` are made of. Plain arrays in, numbers out: no scene, no
// character, so that they run on synthetic meshes in the tests. All lengths are in metres.
import {layerTree} from '../clothing/cloth-contact.ts'
import type {TriangleTree} from '../types/wardrobe.ts'

export interface Surface {
  readonly positions: Float32Array
  readonly indices: ArrayLike<number>
}

export interface Shaded {
  readonly surface: Surface
  readonly normals: ArrayLike<number>
}

/** The search tree of a surface. It is kept with the surface: `refit` it when the positions have changed. */
export const treeOf = (surface: Surface): TriangleTree =>
  layerTree(surface as {positions: Float32Array; indices: ArrayLike<number>})

/** The part of the surface that each vertex stands for, in square metres. */
export function vertexAreas({positions: p, indices}: Surface): Float32Array {
  const areas = new Float32Array(p.length / 3)
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!]
    const [ux, uy, uz] = [0, 1, 2].map(k => p[3 * b + k]! - p[3 * a + k]!) as [number, number, number]
    const [vx, vy, vz] = [0, 1, 2].map(k => p[3 * c + k]! - p[3 * a + k]!) as [number, number, number]
    const third = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 6
    for (const v of [a, b, c]) areas[v] = areas[v]! + third
  }
  return areas
}

export type Vec3 = readonly [number, number, number]
export const at = (list: ArrayLike<number>, vertex: number): Vec3 => [
  list[3 * vertex]!,
  list[3 * vertex + 1]!,
  list[3 * vertex + 2]!,
]

export interface Box {
  readonly min: readonly [number, number, number]
  readonly max: readonly [number, number, number]
}

export function boxOf(positions: ArrayLike<number>): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity],
    max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3)
    for (const k of [0, 1, 2] as const) {
      const value = positions[i + k]!
      if (value < min[k]) min[k] = value
      if (value > max[k]) max[k] = value
    }
  return {min, max}
}

const within = ({min, max}: Box, x: number, y: number, z: number, margin: number): boolean =>
  x > min[0] - margin &&
  x < max[0] + margin &&
  y > min[1] - margin &&
  y < max[1] + margin &&
  z > min[2] - margin &&
  z < max[2] + margin

export const overlapping = (a: Box, b: Box): boolean =>
  ([0, 1, 2] as const).every(k => a.min[k] <= b.max[k] && b.min[k] <= a.max[k])

export interface Crossing {
  readonly vertex: number
  /** How far the point is on the far side of the surface. */
  readonly depth: number
  /** The first index of the face of the surface it crossed. */
  readonly face: number
}

export interface CrossingOptions {
  /** Points further than this from the surface have nothing to do with it. */
  readonly reach: number
  /** Crossings below this are within the precision of the fit. */
  readonly least: number
  readonly pick?: ((vertex: number) => boolean) | undefined
  readonly step?: number | undefined
  readonly box?: Box | undefined
}

/** How straight below the point the surface has to lie. Off an open edge it lies to the side. */
const STRAIGHT = 0.8

/**
 * The points that stand in front of a surface which should cover them: skin outside its sleeve. A point beside
 * an opening is not one, because the surface is not below it.
 */
export function pointsOver(
  {surface: {positions: p}, normals: n}: Shaded,
  cover: Surface,
  {reach, least, pick, step = 1, box}: CrossingOptions,
): Crossing[] {
  const tree = treeOf(cover),
    bounds = box ?? boxOf(cover.positions),
    found: Crossing[] = []
  for (let v = 0; 3 * v < p.length; v += step) {
    const [x, y, z] = [p[3 * v]!, p[3 * v + 1]!, p[3 * v + 2]!]
    if (!within(bounds, x, y, z, 0.002) || (pick && !pick(v)) || !tree.closest(x, y, z, reach)) continue
    const depth = tree.dx * n[3 * v]! + tree.dy * n[3 * v + 1]! + tree.dz * n[3 * v + 2]!
    if (depth < least || depth < STRAIGHT * Math.hypot(tree.dx, tree.dy, tree.dz)) continue
    found.push({vertex: v, depth, face: tree.face})
  }
  return found
}

/** The points behind the outer side of a closed surface: a hand in a thigh, a strand of hair in the skull. */
export function pointsInside(
  positions: ArrayLike<number>,
  body: Surface,
  {reach, least, pick, step = 1, box}: CrossingOptions,
): Crossing[] {
  const tree = treeOf(body),
    bounds = box ?? boxOf(body.positions),
    found: Crossing[] = []
  for (let v = 0; 3 * v < positions.length; v += step) {
    const [x, y, z] = [positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!]
    if (!within(bounds, x, y, z, 0) || (pick && !pick(v)) || !tree.closest(x, y, z, reach)) continue
    const depth = -(tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz)
    if (depth < least || depth < STRAIGHT * Math.hypot(tree.dx, tree.dy, tree.dz)) continue
    found.push({vertex: v, depth, face: tree.face})
  }
  return found
}

/** Someone looks at the point from this far: past an arm that hangs in front of it. */
const SIGHT = 0.6
const LIFT = 0.0003

/** Whether the point can be seen from outside, straight on or at a slant, past all the surfaces. */
export function visible([x, y, z]: Vec3, [nx, ny, nz]: Vec3, surfaces: readonly Surface[]): boolean {
  // Two directions along the surface.
  const flat = Math.hypot(nx, nz) || 1,
    [tx, tz] = flat > 0.1 ? [nz / flat, -nx / flat] : [1, 0],
    [bx, by, bz] = [ny * tz, nz * tx - nx * tz, -ny * tx]
  return slants.some(([u, v]) => {
    const [dx, dy, dz] = [nx + u * tx + v * bx, ny + v * by, nz + u * tz + v * bz],
      far = SIGHT / Math.hypot(dx, dy, dz)
    // The sweep only stops at the front of a face, so look from the outside in.
    return !surfaces.some(
      surface =>
        treeOf(surface).sweep(
          x + LIFT * nx + far * dx,
          y + LIFT * ny + far * dy,
          z + LIFT * nz + far * dz,
          -far * dx,
          -far * dy,
          -far * dz,
          0,
        ) < 1,
    )
  })
}

const slants = [
  [0, 0],
  [0.8, 0],
  [-0.8, 0],
  [0, 0.8],
  [0, -0.8],
] as const

export interface Patch {
  /** Square metres. */
  readonly area: number
  readonly depth: number
  /** The deepest point. */
  readonly vertex: number
}

/** Crossings gathered by region, largest first. */
export function patches<K>(
  crossings: readonly Crossing[],
  areas: ArrayLike<number>,
  regionOf: (vertex: number) => K,
): (Patch & {readonly region: K})[] {
  const byRegion = new Map<K, {area: number; depth: number; vertex: number}>()
  for (const {vertex, depth} of crossings) {
    const region = regionOf(vertex)
    let patch = byRegion.get(region)
    if (!patch) byRegion.set(region, (patch = {area: 0, depth: 0, vertex}))
    patch.area += areas[vertex]!
    if (depth <= patch.depth) continue
    patch.depth = depth
    patch.vertex = vertex
  }
  return [...byRegion].map(([region, patch]) => ({region, ...patch})).sort((a, b) => b.area - a.area)
}
