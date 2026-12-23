// Fits measurements and pose to outlines. Each step solves the body and projects its mesh, which is exact and
// needs no render; clothes, hair and shoes are carried along as the difference between the last render and the
// bare body at that moment.
import {signedDistance, type Mask} from './mask.ts'
import {nearestTriangles, project, silhouette, type Orbit, type Placement} from './project.ts'
import {solve, type Link, type Solution, type Variable} from './solve.ts'

/** Rows between crown and sole on the grid the outlines are compared on. */
export const ROWS = 280
const PAD = 14
/** Outlines further apart than this are just "far", in rows. */
const REACH = 34

export const PARTS = ['none', 'head', 'neck', 'torso', 'upperArm', 'forearm', 'hand', 'thigh', 'calf', 'foot'] as const
export type Part = (typeof PARTS)[number]

/** One picture of the whole figure, on its own grid. */
export interface Outlook {
  readonly name: string
  readonly azimuth: number
  readonly width: number
  readonly height: number
  readonly wanted: Mask
  /** 1 where the picture shows bare skin, 0 where cloth or hair, per pixel of the grid. */
  readonly bare: Uint8Array | null
  /** 1 where the picture shows hair. */
  readonly hair: Uint8Array | null
  /** Rows (from, to) that a skirt or a coat hides. */
  readonly draped: readonly [number, number] | null
  readonly weight: number
  /** Points of the face that both know: where they are in the picture, and how the mesh gives them. */
  readonly anchors: ReadonlyArray<{readonly x: number; readonly y: number; readonly at: FacePoint}>
}

export interface FacePoint {
  readonly vertices: readonly [number, number, number]
  readonly weights: readonly [number, number, number]
}

/** What the character looks like in one view: its dressed outline and where it is bare. */
export interface Worn {
  readonly mask: Mask
  readonly bare: Uint8Array | null
  /** 1 where it wears the colour that the picture has there: the same garment, as far as anyone can tell. */
  readonly same: Uint8Array | null
  readonly placement: Placement
}

export interface BodyModel {
  readonly triangles: ArrayLike<number>
  /** The part each vertex belongs to, an index of PARTS. */
  readonly parts: Uint8Array
  /** Vertices of the posed body for these values. The array is only read before the next call. */
  readonly pose: (values: ReadonlyArray<number>) => Float32Array
  readonly orbit: (azimuth: number) => Orbit
  /** How the vertices move per unit of a variable, by key. Filled by the first fit, reused by later ones. */
  readonly changes?: Map<string, Float32Array>
}

export const gridHeight = ROWS + 2 * PAD
export const gridTop = PAD

const ARMS_AND_LEGS = new Set<Part>(['upperArm', 'forearm', 'thigh', 'calf'])

/** The placement of each view as variables of the fit, in this order. */
const NUISANCE = 4

function placementVariables(view: Outlook, start: Placement): Variable[] {
  const own = (key: string, at: number, spread: number, step: number): Variable => ({
    key: `${view.name}.${key}`,
    start: at,
    min: at - 4 * spread,
    max: at + 4 * spread,
    spread,
    step,
  })
  return [
    own('scale', start.scale, 0.06 * start.scale, 0.01 * start.scale),
    own('x', start.x, 8, 1),
    own('y', start.y, 8, 1),
    own('azimuth', 0, view.azimuth % 180 === 0 ? 2 : 6, 2),
  ]
}

/** For each pixel of the grid the part of the body that is nearest, up to a few pixels outside it. */
function partMap(model: BodyModel, projected: Float32Array, width: number, height: number): Uint8Array {
  const ids = nearestTriangles(projected, model.triangles, width, height),
    parts = new Uint8Array(ids.length)
  let edge: number[] = []
  for (let i = 0; i < ids.length; i++)
    if (ids[i]! >= 0) {
      parts[i] = model.parts[model.triangles[3 * ids[i]!]!]!
      edge.push(i)
    }
  for (let ring = 0; ring < REACH; ring++) {
    const next: number[] = []
    for (const i of edge)
      for (const j of [i - 1, i + 1, i - width, i + width])
        if (j >= 0 && j < parts.length && !parts[j]) {
          parts[j] = parts[i]!
          next.push(j)
        }
    edge = next
  }
  return parts
}

/** The value of a per-pixel flag just inside an outline: the share of flagged pixels of the figure nearby. */
function nearby(flag: Uint8Array, mask: Mask, x: number, y: number): number {
  let sum = 0,
    count = 0
  for (let dy = -4; dy <= 4; dy += 2)
    for (let dx = -4; dx <= 4; dx += 2) {
      const [px, py] = [x + dx, y + dy]
      if (px < 0 || py < 0 || px >= mask.width || py >= mask.height) continue
      const i = py * mask.width + px
      if (!mask.data[i]) continue
      count++
      sum += flag[i]!
    }
  return count ? sum / count : 0
}

export interface PartTrust {
  readonly part: Part
  /** Why its outline says little about the body, or null when it can be trusted. */
  readonly reason: 'cloth' | 'skirt' | 'hair' | 'garment' | null
  /** Rows (as a share of the height) where that is so. */
  readonly from: number
  readonly to: number
}

interface Prepared {
  readonly view: Outlook
  readonly field: Float32Array
  /** Dressed minus bare distance to the outline, in rows. */
  readonly extra: Float32Array
  readonly pixels: Int32Array
  readonly weights: Float32Array
  /** 1 where the picture shows cloth the character does not wear: the body may be narrower, not wider. */
  readonly loose: Uint8Array
  readonly factor: number
}

export interface FitOptions {
  readonly rounds: number
  /** Weight of the outline against the starting values. */
  readonly trust: number
  readonly from?: ReadonlyArray<number>
  readonly links?: ReadonlyArray<Link>
}

export interface BodyFit extends Solution {
  readonly placements: ReadonlyArray<Placement & {readonly azimuth: number}>
  readonly trust: ReadonlyArray<ReadonlyArray<PartTrust>>
}

/** Room between cloth and body that says nothing about either. */
const SLACK = 0.008 * ROWS
const SIGMA = 0.005 * ROWS
/** How exactly points of the face are known in a picture of the whole figure. */
const ANCHOR = 0.003 * ROWS
/** How much cloth the character does not wear pulls the body outwards, against how much it holds it in. */
const LOOSE = 0.2

/** The vertices that make a view's outline, and how each pixel's distance to it follows one of them. */
interface Edge {
  /** Vertices of the outline, then the three of every anchor. */
  readonly near: Uint32Array
  /** For each pixel an index of `near`, or -1. */
  readonly slots: Int32Array
  /** The way out at that piece of outline. */
  readonly x: Float32Array
  readonly y: Float32Array
  readonly gain: Float32Array
}

function edgeOf(
  {view, field, extra, pixels, weights, loose, factor}: Prepared,
  own: Float32Array,
  projected: Float32Array,
): Edge {
  const {width, height} = view
  const cells = new Int32Array(width * height).fill(-1)
  for (let v = 0; v < projected.length / 3; v++) {
    const [px, py] = [Math.floor(projected[3 * v]!), Math.floor(projected[3 * v + 1]!)]
    if (px < 0 || py < 0 || px >= width || py >= height) continue
    const cell = py * width + px
    if (Math.abs(own[cell]!) < 1.6) cells[cell] = v
  }
  const near: number[] = [],
    slotOf = new Map<number, number>()
  const n = pixels.length
  const [slots, x, y, gain] = [
    new Int32Array(n).fill(-1),
    new Float32Array(n),
    new Float32Array(n),
    new Float32Array(n),
  ]
  for (let k = 0; k < n; k++) {
    const p = pixels[k]!,
      d = own[p]!
    if (Math.abs(d + extra[p]!) >= REACH || Math.abs(d) >= REACH) continue
    const gx = own[p - 1]! - own[p + 1]!,
      gy = own[p - width]! - own[p + width]!,
      length = Math.hypot(gx, gy)
    if (!(length > 0.2)) continue
    const [ux, uy] = [gx / length, gy / length]
    const [cx, cy] = [(p % width) + 0.5 + ux * d, Math.floor(p / width) + 0.5 + uy * d]
    let vertex = -1,
      least = 14
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const [qx, qy] = [Math.floor(cx) + dx, Math.floor(cy) + dy]
        if (qx < 0 || qy < 0 || qx >= width || qy >= height) continue
        const v = cells[qy * width + qx]!
        if (v < 0) continue
        const off = (projected[3 * v]! - cx) ** 2 + (projected[3 * v + 1]! - cy) ** 2
        if (off < least) {
          least = off
          vertex = v
        }
      }
    if (vertex < 0) continue
    let slot = slotOf.get(vertex)
    if (slot === undefined) {
      slot = near.length
      slotOf.set(vertex, slot)
      near.push(vertex)
    }
    const r = d + extra[p]! - field[p]!
    slots[k] = slot
    x[k] = ux
    y[k] = uy
    gain[k] = weights[k]! * factor * (loose[k] && r < 0 ? (r + SLACK < 0 ? LOOSE : 0) : 1)
  }
  for (const {at} of view.anchors) near.push(...at.vertices)
  return {near: Uint32Array.from(near), slots, x, y, gain}
}

/** Fits `variables` (what `model.pose` takes) and the placement of every view. */
export function fitOutlines(
  model: BodyModel,
  variables: ReadonlyArray<Variable>,
  views: ReadonlyArray<Outlook>,
  worn: ReadonlyArray<Worn>,
  {rounds, trust, from, links = []}: FitOptions,
): BodyFit {
  const own = variables.length
  const all = [...variables, ...views.flatMap((view, i) => placementVariables(view, worn[i]!.placement))]
  // Two bodies are kept: the one the round starts from, for moving the views, and the last one tried.
  const kept: {key: string; positions: Float32Array}[] = []
  const bodyOf = (values: ReadonlyArray<number>): Float32Array => {
    const key = values.slice(0, own).join()
    const found = kept.findIndex(entry => entry.key === key)
    if (found >= 0) {
      kept.unshift(...kept.splice(found, 1))
      return kept[0]!.positions
    }
    const slot = kept.length < 2 ? {key, positions: new Float32Array(0)} : kept.pop()!
    const solved = model.pose(values.slice(0, own))
    if (slot.positions.length !== solved.length) slot.positions = new Float32Array(solved.length)
    slot.positions.set(solved)
    slot.key = key
    kept.unshift(slot)
    return slot.positions
  }
  const placementOf = (values: ReadonlyArray<number>, i: number) => {
    const [scale, x, y, turn] = values.slice(own + NUISANCE * i, own + NUISANCE * (i + 1)) as [
      number,
      number,
      number,
      number,
    ]
    return {scale, x, y, azimuth: views[i]!.azimuth + turn}
  }
  const projected = new Float32Array(bodyOf(from ?? variables.map(v => v.start)).length)
  const masks = views.map(({width, height}) => ({width, height, data: new Uint8Array(width * height)}))
  const outline = (positions: Float32Array, i: number, placement: Placement & {azimuth: number}) => {
    const {width, height} = views[i]!
    project(positions, model.orbit(placement.azimuth), placement, projected)
    return silhouette(projected, model.triangles, width, height, masks[i])
  }

  const first = bodyOf(from ?? variables.map(v => v.start))
  const reasons: PartTrust[][] = []
  const prepared = views.map((view, i): Prepared => {
    const {width, height, wanted} = view,
      dressed = worn[i]!
    const field = signedDistance(wanted, REACH)
    const bareNow = signedDistance(outline(first, i, {...dressed.placement, azimuth: view.azimuth}), REACH)
    const parts = partMap(model, projected, width, height)
    const dressedField = signedDistance(dressed.mask, REACH),
      extra = new Float32Array(field.length)
    for (let p = 0; p < extra.length; p++) extra[p] = dressedField[p]! - bareNow[p]!
    const pixels: number[] = [],
      weights: number[] = [],
      loose: number[] = []
    const doubt = new Map<
        string,
        {part: Part; reason: NonNullable<PartTrust['reason']>; from: number; to: number; n: number}
      >(),
      seen = new Map<Part, number>()
    for (let y = 0; y < height; y++)
      for (let x = (y & 1) as number; x < width; x += 2) {
        const p = y * width + x
        const nearWanted = Math.abs(field[p]!) < 5,
          nearOwn = Math.abs(dressedField[p]!) < 5
        if (!nearWanted && !nearOwn) continue
        const part = PARTS[parts[p]!]!
        let weight =
          part === 'hand' ? 0.12 : part === 'foot' ? 0.12 : part === 'head' ? 0.35 : part === 'none' ? 0.3 : 1
        const doubtIt = (reason: NonNullable<PartTrust['reason']>) => {
          const key = part + reason,
            row = (y - PAD) / ROWS,
            entry = doubt.get(key) ?? {part, reason, from: row, to: row, n: 0}
          entry.from = Math.min(entry.from, row)
          entry.to = Math.max(entry.to, row)
          entry.n++
          doubt.set(key, entry)
        }
        seen.set(part, (seen.get(part) ?? 0) + 1)
        const covered = view.bare ? 1 - nearby(view.bare, wanted, x, y) : 0.5,
          ownCovered = dressed.bare ? 1 - nearby(dressed.bare, dressed.mask, x, y) : 0
        const row = (y - PAD) / ROWS
        const cloth =
          view.bare !== null &&
          part !== 'foot' &&
          covered > 0.6 &&
          // Tights below a skirt show the legs as they are.
          !(view.draped && row > view.draped[1] && (part === 'thigh' || part === 'calf')) &&
          !(ownCovered > 0.6 && dressed.same && nearby(dressed.same, dressed.mask, x, y) > 0.5)
        // Hair and collars stand off the neck all around.
        const hairy = view.hair ? nearby(view.hair, wanted, x, y) : 0
        if (part === 'neck' && (hairy > 0.1 || covered > 0.35 || ownCovered > 0.35)) {
          doubtIt(hairy > 0.1 ? 'hair' : 'cloth')
          continue
        }
        if (hairy > 0.35) {
          if (part !== 'head') {
            doubtIt('hair')
            continue
          }
          weight *= 0.15
        } else if (
          view.draped &&
          row > view.draped[0] &&
          row < view.draped[1] &&
          part !== 'hand' &&
          part !== 'forearm'
        ) {
          doubtIt('skirt')
          continue
        } else if (cloth) {
          weight *= 0.5
          doubtIt('cloth')
        }
        // A garment or hairstyle of the character that stands off the body moves in its own way.
        const off = Math.abs(extra[p]!) / ROWS
        if (off > 0.012) {
          weight *= (0.012 / off) ** 3
          if (off > 0.02 && part !== 'head' && part !== 'foot') doubtIt('garment')
        }
        // One far-off piece, such as a bag or a wide sleeve, must not pull the rest along.
        const gap = Math.abs(dressedField[p]! - field[p]!) / ROWS
        weight *= 1 / (1 + (gap / (ARMS_AND_LEGS.has(part) ? 0.05 : 0.035)) ** 2)
        if (weight < 0.004) continue
        pixels.push(p)
        weights.push(Math.sqrt(weight))
        loose.push(cloth ? 1 : 0)
      }
    reasons.push(
      [...doubt.values()]
        .filter(({part, n}) => n > 0.35 * (seen.get(part) ?? 0) && n > 12)
        .map(({part, reason, from, to}) => ({part, reason, from, to})),
    )
    const total = weights.reduce((sum, w) => sum + w * w, 0)
    return {
      view,
      field,
      extra,
      pixels: Int32Array.from(pixels),
      weights: Float32Array.from(weights),
      loose: Uint8Array.from(loose),
      // However many pixels an outline has, it is worth about as much as this many measurements.
      factor: Math.sqrt((160 * trust * view.weight) / Math.max(1, total)) / SIGMA,
    }
  })
  const offsets: number[] = []
  let size = 0
  for (const {pixels, view} of prepared) {
    offsets.push(size)
    size += pixels.length + 2 * view.anchors.length
  }
  const write = (out: Float64Array, i: number, positions: Float32Array, placement: Placement & {azimuth: number}) => {
    const {view, field, extra, pixels, weights, loose, factor} = prepared[i]!
    const own = signedDistance(outline(positions, i, placement), REACH)
    let at = offsets[i]!
    for (let k = 0; k < pixels.length; k++) {
      const p = pixels[k]!
      let r = Math.max(-REACH, Math.min(REACH, own[p]! + extra[p]!)) - field[p]!
      if (loose[k] && r < 0) r = LOOSE * Math.min(0, r + SLACK)
      out[at++] = r * weights[k]! * factor
    }
    for (const {x, y, at: point} of view.anchors) {
      let [px, py] = [0, 0]
      for (let k = 0; k < 3; k++) {
        px += projected[3 * point.vertices[k]!]! * point.weights[k]!
        py += projected[3 * point.vertices[k]! + 1]! * point.weights[k]!
      }
      out[at++] = ((px - x) / ANCHOR) * Math.sqrt(view.weight)
      out[at++] = ((py - y) / ANCHOR) * Math.sqrt(view.weight)
    }
  }
  const residuals = (values: ReadonlyArray<number>) => {
    const positions = bodyOf(values),
      out = new Float64Array(size)
    for (let i = 0; i < views.length; i++) write(out, i, positions, placementOf(values, i))
    return out
  }
  // An outline moves with the vertices on it. Once the vertex nearest to each pixel's piece of outline is known,
  // the effect of a variable is the way those few vertices go, and nothing has to be drawn again.
  let edges: {readonly key: string; readonly views: Edge[]} = {key: '', views: []}
  const edgesOf = (values: ReadonlyArray<number>) => {
    const key = values.join()
    if (edges.key === key) return edges.views
    const positions = bodyOf(values)
    edges = {
      key,
      views: prepared.map((view, i) => {
        const field = signedDistance(outline(positions, i, placementOf(values, i)), REACH)
        return edgeOf(view, field, projected)
      }),
    }
    return edges.views
  }
  const column = (values: ReadonlyArray<number>, index: number) => {
    const out = new Float64Array(size),
      {step} = all[index]!,
      positions = bodyOf(values)
    const change = index < own ? changeOf(model, variables, values.slice(0, own), index, positions) : null
    const only = index < own ? -1 : Math.floor((index - own) / NUISANCE)
    const moved = change ? values : values.map((v, k) => (k === index ? v + step : v))
    for (const [i, {near, slots, x, y, gain}] of edgesOf(values).entries()) {
      if (only >= 0 && only !== i) continue
      const at = (by: number, placement: Placement & {azimuth: number}) => {
        const points = new Float32Array(3 * near.length)
        for (let k = 0; k < near.length; k++)
          for (let c = 0; c < 3; c++) {
            const p = 3 * near[k]! + c
            points[3 * k + c] = positions[p]! + (change ? by * change[p]! : 0)
          }
        return project(points, model.orbit(placement.azimuth), placement)
      }
      const [before, after] = [at(0, placementOf(values, i)), at(step, placementOf(moved, i))]
      let o = offsets[i]!
      for (let k = 0; k < slots.length; k++, o++) {
        const s = 3 * slots[k]!
        if (s >= 0)
          out[o] = (gain[k]! * (x[k]! * (after[s]! - before[s]!) + y[k]! * (after[s + 1]! - before[s + 1]!))) / step
      }
      const {anchors, weight} = views[i]!
      for (let a = 0; a < anchors.length; a++)
        for (let c = 0; c < 2; c++) {
          let sum = 0
          for (let k = 0; k < 3; k++) {
            const s = 3 * (near.length - 3 * anchors.length + 3 * a + k) + c
            sum += (after[s]! - before[s]!) * anchors[a]!.at.weights[k]!
          }
          out[o++] = (sum / ANCHOR / step) * Math.sqrt(weight)
        }
    }
    return out
  }
  const solution = solve({variables: all, links, residuals, column}, rounds, from)
  return {...solution, placements: views.map((_, i) => placementOf(solution.values, i)), trust: reasons}
}

/** The change of the vertices per unit of one variable, measured once and then taken as constant. */
export function changeOf(
  model: {readonly pose: (values: ReadonlyArray<number>) => Float32Array; readonly changes?: Map<string, Float32Array>},
  variables: ReadonlyArray<Variable>,
  values: ReadonlyArray<number>,
  index: number,
  base: Float32Array,
): Float32Array {
  const {key, step, max} = variables[index]!
  const known = model.changes?.get(key)
  if (known) return known
  const by = values[index]! + step > max ? -step : step
  const moved = model.pose(values.map((v, k) => (k === index ? v + by : v)))
  const change = new Float32Array(base.length)
  for (let k = 0; k < change.length; k++) change[k] = (moved[k]! - base[k]!) / by
  model.changes?.set(key, change)
  return change
}

/**
 * How far the outline is off when only the pose changes, for finding the arms and legs of a pose that is
 * too far away for the fit to feel its way there.
 */
export function outlineGap(
  model: BodyModel,
  view: Outlook,
  field: Float32Array,
  placement: Placement,
  values: ReadonlyArray<number>,
): number {
  const projected = project(model.pose(values), model.orbit(view.azimuth), placement)
  const own = signedDistance(silhouette(projected, model.triangles, view.width, view.height), REACH)
  let sum = 0
  for (let p = 0; p < own.length; p++) sum += Math.min(12, Math.abs(own[p]! - field[p]!))
  return sum / own.length
}

export const wantedField = (view: Outlook) => signedDistance(view.wanted, REACH)
