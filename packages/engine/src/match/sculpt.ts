// Takes a face where the sliders do not reach: moves the regions of the head and their modes so that every
// point of the face lies on the rays of all cameras that saw it. What no picture shows follows from the
// modes, the neighbouring regions and the other side of the face.
import {Matrix4, Quaternion, Vector3} from 'three'
import {JOINTS} from '../head/archive.ts'
import {REGION, likenessSize} from '../head/likeness.ts'
import type {HeadRegions} from '../types/head.ts'
import type {FacePoint} from './body.ts'
import {CAMERA, pointOn, view} from './face.ts'
import {solveSymmetric} from './solve.ts'

/** How far regions usually go from where the sliders put them: mm, degrees, share, and standard deviations. */
export interface Loose {
  readonly move: number
  readonly turn: number
  readonly grow: number
  readonly mode: number
  /** mm by which the regions that share a point may disagree about it. */
  readonly apart: number
  /** mm by which the two sides of a face differ. */
  readonly uneven: number
}
export const LOOSE: Loose = {move: 3, turn: 6, grow: 0.08, mode: 1.3, apart: 0.7, uneven: 1}

/** The unknowns of the regions that move a point of the model, and how. */
export interface Motion {
  /** `offsets[p]..`: which unknown each column is. */
  readonly ids: Int32Array
  /** Three numbers for each unknown: cm along x, y and z. */
  readonly by: Float64Array
}

export function createMotions({patches, mean, state}: HeadRegions) {
  const starts: number[] = []
  let size = 0
  for (const p of patches) {
    starts.push(size)
    size += REGION + p.modes
  }
  const turns = state.map(s => new Matrix4().makeRotationFromQuaternion(s.quaternion).elements)
  const rows = patches.map(p => {
    const row = new Int32Array(mean.length / 3).fill(-1)
    p.ids.forEach((v, i) => (row[v] = i))
    return row
  })
  const kept = new Map<number, {region: number; share: number; motion: Motion}[]>()

  /** What each region alone would do to a point, with its share in the point. */
  function parts(point: number) {
    const found = kept.get(point)
    if (found) return found
    const out: {region: number; share: number; motion: Motion}[] = []
    for (const [region, p] of patches.entries()) {
      const i = rows[region]![point]!
      if (i < 0) continue
      const {weights, scale, details} = state[region]!,
        r = turns[region]!,
        n = 3 * p.ids.length
      const local = [0, 1, 2].map(k => mean[3 * point + k]! - p.origin[k]!) as [number, number, number]
      for (let m = 0; m < p.modes; m++) {
        const w = weights[m]! * p.quant[m]!
        if (w) for (let k = 0; k < 3; k++) local[k]! += w * p.pca[m * n + 3 * i + k]!
      }
      for (const {patch, amount} of details)
        for (let k = 0; k < 3; k++) local[k]! += patch.unit * amount * patch.offsets[3 * i + k]!
      const turned = (x: number, y: number, z: number) =>
        [
          scale * (r[0]! * x + r[4]! * y + r[8]! * z),
          scale * (r[1]! * x + r[5]! * y + r[9]! * z),
          scale * (r[2]! * x + r[6]! * y + r[10]! * z),
        ] as const
      const at = turned(...local),
        rad = Math.PI / 180
      const columns = REGION + p.modes,
        ids = new Int32Array(columns),
        by = new Float64Array(3 * columns)
      for (let c = 0; c < columns; c++) ids[c] = starts[region]! + c
      for (let k = 0; k < 3; k++) by[3 * k + k] = 0.1
      // A small turn about each axis is a cross product.
      by.set([0, -rad * at[2], rad * at[1]], 9)
      by.set([rad * at[2], 0, -rad * at[0]], 12)
      by.set([-rad * at[1], rad * at[0], 0], 15)
      by.set(at, 18)
      for (let m = 0; m < p.modes; m++) {
        const q = p.quant[m]!,
          o = m * n + 3 * i
        by.set(turned(q * p.pca[o]!, q * p.pca[o + 1]!, q * p.pca[o + 2]!), 3 * (REGION + m))
      }
      out.push({region, share: p.weights[i]!, motion: {ids, by}})
    }
    kept.set(point, out)
    return out
  }

  /** The row for a direction (per cm) at a point of the model, times `weight`. */
  function along(point: number, x: number, y: number, z: number, into: Map<number, number>) {
    for (const {share, motion} of parts(point)) {
      if (!share) continue
      const {ids, by} = motion
      for (let c = 0; c < ids.length; c++) {
        const v = share * (x * by[3 * c]! + y * by[3 * c + 1]! + z * by[3 * c + 2]!)
        if (v) into.set(ids[c]!, (into.get(ids[c]!) ?? 0) + v)
      }
    }
  }
  return {size, starts, parts, along}
}
export type Motions = ReturnType<typeof createMotions>

/** The equations of a fit, summed up as they come: AᵀA and Aᵀb. */
export function createSystem(size: number) {
  const matrix = new Float64Array(size * size),
    right = new Float64Array(size)
  const add = (row: ReadonlyMap<number, number>, wanted: number, weight = 1) => {
    const ids = Int32Array.from(row.keys()),
      values = Float64Array.from(row.values(), v => v * weight),
      b = wanted * weight
    for (let i = 0; i < ids.length; i++) {
      const at = ids[i]! * size,
        v = values[i]!
      right[ids[i]!]! += v * b
      for (let j = 0; j < ids.length; j++) matrix[at + ids[j]!]! += v * values[j]!
    }
  }
  return {size, matrix, right, add, solve: () => solveSymmetric(matrix, right, size)}
}

/** What holds the face together. `now` are the numbers of the likeness so far: the pull is towards none. */
export function holdTogether(
  system: ReturnType<typeof createSystem>,
  regions: HeadRegions,
  motions: Motions,
  now: ArrayLike<number>,
  loose: Loose = LOOSE,
) {
  const {patches, mirror} = regions
  for (const [i, p] of patches.entries())
    for (let k = 0; k < REGION + p.modes; k++) {
      const spread = k < 3 ? loose.move : k < 6 ? loose.turn : k < 7 ? loose.grow : loose.mode,
        id = motions.starts[i]! + k
      system.add(new Map([[id, 1]]), -now[id]!, 1 / spread)
    }
  // Where regions meet, each should put the point where the others do.
  const shared = 13,
    paired = 41,
    points = mirror.length
  for (let v = 0; v < points; v += shared) {
    const parts = motions.parts(JOINTS + v).filter(p => p.share > 0.02)
    for (let i = 1; i < parts.length; i++) {
      const [a, b] = [parts[0]!, parts[i]!]
      for (let k = 0; k < 3; k++) {
        const row = new Map<number, number>()
        let off = 0
        for (const [{motion}, sign] of [
          [a, 1],
          [b, -1],
        ] as const)
          for (let c = 0; c < motion.ids.length; c++) {
            const value = sign * motion.by[3 * c + k]!
            if (!value) continue
            row.set(motion.ids[c]!, value)
            off += value * now[motion.ids[c]!]!
          }
        system.add(row, -off, 10 / loose.apart)
      }
    }
  }
  for (let v = 0; v < points; v += paired) {
    const w = mirror[v]!
    if (w < v) continue
    for (let k = 0; k < 3; k++) {
      const row = new Map<number, number>(),
        unit = (sign: number) => [0, 1, 2].map(c => (c === k ? sign : 0)) as [number, number, number]
      motions.along(JOINTS + v, ...unit(1), row)
      motions.along(JOINTS + w, ...unit(k === 0 ? 1 : -1), row)
      let off = 0
      for (const [id, value] of row) off += value * now[id]!
      system.add(row, -off, 10 / loose.uneven)
    }
  }
}

/** Joins a step to the numbers of a likeness: turns do not simply add up. */
export function joinSteps(regions: Pick<HeadRegions, 'patches'>, now: ArrayLike<number>, step: ArrayLike<number>) {
  const out = Float64Array.from({length: likenessSize(regions.patches)}, (_, i) => now[i]! + step[i]!)
  const quaternion = (from: ArrayLike<number>, at: number) => {
    const axis = new Vector3(from[at]!, from[at + 1]!, from[at + 2]!).multiplyScalar(Math.PI / 180),
      angle = axis.length()
    return new Quaternion().setFromAxisAngle(angle ? axis.divideScalar(angle) : axis.set(1, 0, 0), angle)
  }
  let start = 0
  for (const {modes} of regions.patches) {
    const q = quaternion(step, start + 3).multiply(quaternion(now, start + 3))
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
    const sine = Math.hypot(q.x, q.y, q.z),
      degrees = sine > 1e-12 ? ((2 * Math.atan2(sine, q.w)) / sine) * (180 / Math.PI) : 0
    out[start + 3] = q.x * degrees
    out[start + 4] = q.y * degrees
    out[start + 5] = q.z * degrees
    out[start + 6] = (1 + now[start + 6]!) * (1 + step[start + 6]!) - 1
    start += REGION + modes
  }
  return out
}

/** A point of the face in one picture, in standard deviations of where it may lie. */
export interface Pull {
  readonly at: FacePoint
  /** Where the picture has it. */
  readonly to: readonly [number, number]
  /** The directions that count, each with its weight per pixel: both axes, or only across a contour. */
  readonly along: ReadonlyArray<readonly [x: number, y: number, weight: number]>
}

/** A point of the face that a mesh puts elsewhere, in the metres of the solved head. */
export interface SurfacePull {
  readonly at: FacePoint
  readonly to: readonly [number, number, number]
  /** The directions that count, each with its weight per metre. */
  readonly along: ReadonlyArray<readonly [x: number, y: number, z: number, weight: number]>
}

/** Something known about the step itself: what its numbers, each times a factor, come to. */
export interface Row {
  readonly by: ReadonlyMap<number, number>
  readonly wanted: number
  readonly weight: number
}

/** One picture: its camera as `view` takes it, how sure each number is, and what it says. */
export interface Look {
  readonly camera: ReadonlyArray<number>
  /** Where each number usually is. */
  readonly usual: ReadonlyArray<number>
  readonly spread: ReadonlyArray<number>
  readonly step: ReadonlyArray<number>
  readonly pulls: ReadonlyArray<Pull>
}

export interface HeadNow extends HeadRegions {
  /** The solved head, metres. */
  readonly positions: ArrayLike<number>
  /** For each head vertex the 3×3 matrix (rows) from native centimetres to solved metres. */
  readonly basis: Float32Array
  readonly center: readonly [number, number, number]
}

/** One step for the regions and for all cameras together. */
export function sculptStep(
  head: HeadNow,
  looks: ReadonlyArray<Look>,
  now: ArrayLike<number>,
  loose: Loose = LOOSE,
  surface: ReadonlyArray<SurfacePull> = [],
  rows: ReadonlyArray<Row> = [],
): {readonly likeness: Float64Array; readonly cameras: number[][]} | null {
  const motions = createMotions(head)
  const system = createSystem(motions.size + CAMERA * looks.length)
  holdTogether(system, head, motions, now, loose)
  for (const {by, wanted, weight} of rows) system.add(by, wanted, weight)
  /** Adds what the regions do along a direction of the solved head at this point. */
  const toRegions = (at: FacePoint, a: number, b: number, c: number, row: Map<number, number>) => {
    for (const [k, vertex] of at.vertices.entries()) {
      const m = head.basis,
        o = 9 * vertex,
        w = at.weights[k]!
      if (!w) continue
      motions.along(
        JOINTS + vertex,
        w * (a * m[o]! + b * m[o + 3]! + c * m[o + 6]!),
        w * (a * m[o + 1]! + b * m[o + 4]! + c * m[o + 7]!),
        w * (a * m[o + 2]! + b * m[o + 5]! + c * m[o + 8]!),
        row,
      )
    }
  }
  for (const {at, to, along} of surface) {
    const p = pointOn(head.positions, at)
    for (const [x, y, z, weight] of along) {
      const row = new Map<number, number>()
      toRegions(at, x, y, z, row)
      system.add(row, x * (to[0] - p[0]) + y * (to[1] - p[1]) + z * (to[2] - p[2]), weight)
    }
  }
  for (const [g, {camera, usual, spread, step, pulls}] of looks.entries()) {
    const start = motions.size + CAMERA * g
    for (let c = 0; c < CAMERA; c++) system.add(new Map([[start + c, 1]]), usual[c]! - camera[c]!, 1 / spread[c]!)
    const place = view(camera, head.center),
      moved = camera.map((_, c) =>
        view(
          camera.map((v, k) => (k === c ? v + step[c]! : v)),
          head.center,
        ),
      )
    for (const {at, to, along} of pulls) {
      const p = pointOn(head.positions, at),
        [x, y] = place(...p),
        by = 1e-4
      const slopes = [0, 1, 2].map(k => {
        const q: [number, number, number] = [...p]
        q[k]! += by
        const [u, v] = place(...q)
        return [(u - x) / by, (v - y) / by] as const
      })
      for (const [nx, ny, weight] of along) {
        const row = new Map<number, number>()
        const [a, b, c] = slopes.map(([u, v]) => nx * u + ny * v) as [number, number, number]
        toRegions(at, a, b, c, row)
        for (const [k, other] of moved.entries()) {
          const [u, v] = other(...p)
          row.set(start + k, (nx * (u - x) + ny * (v - y)) / step[k]!)
        }
        system.add(row, nx * (to[0] - x) + ny * (to[1] - y), weight)
      }
    }
  }
  const step = system.solve()
  if (!step) return null
  return {
    likeness: joinSteps(head, now, step),
    cameras: looks.map(({camera}, g) => camera.map((v, c) => v + step[motions.size + CAMERA * g + c]!)),
  }
}
