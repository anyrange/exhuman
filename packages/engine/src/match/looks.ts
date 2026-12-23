// The nose by its looks. On a render the finder hardly notices how high, wide or tilted a nose is, so here the
// pixels decide: the character is drawn with its nose moved a little in each way it can move, and the mix of
// those that comes closest to the portrait is what the nose should do.
import {character} from '../commands/controls.ts'
import {packLikeness, REGION} from '../head/likeness.ts'
import {meshCurve} from '../head/curves.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {EditorState} from '../types/state.ts'
import {edges, type Frame} from './dense.ts'
import {view} from './face.ts'
import {faceLength, type Face} from './face-points.ts'
import {blur, ramp} from './planes.ts'
import type {Pixels} from './picture.ts'
import {nearestTriangles, project} from './project.ts'
import {joinSteps, type Row} from './sculpt.ts'
import {canvasOf, HEAD_VERTICES, shoot, solved, type Shot} from './stage.ts'

/** Pixels per millimetre and the side of the window around the nose. */
export const WINDOW: Frame = {scale: 2.5, size: 150}
const CHANNELS = 16

type Similarity = readonly [a: number, b: number, x: number, y: number]
export const through = ([a, b, x, y]: Similarity, [u, v]: readonly [number, number]): [number, number] => [
  a * u - b * v + x,
  b * u + a * v + y,
]

/** What one picture needs to be compared with renders around the nose. */
export interface NoseView {
  readonly wanted: Pixels
  /** From the pixels of the render to the window. */
  readonly ownTo: Similarity
  /** 0..1 for each pixel of the window: how much it is nose. */
  readonly nose: Float32Array
  /** Where a vertex of the head lies in the window. */
  readonly place: (vertex: number) => [number, number]
  readonly shifts: ReadonlyArray<NoseShift> | null
  /** Millimetres of the window in pixels of the portrait. */
  readonly toPicture: number
}

export const cutOut = (canvas: HTMLCanvasElement, [a, b, x, y]: Similarity): Pixels => {
  const {size} = WINDOW,
    {g} = canvasOf(size, size)
  g.fillStyle = '#808080'
  g.fillRect(0, 0, size, size)
  g.setTransform(a, b, -b, a, x, y)
  g.drawImage(canvas, 0, 0)
  g.setTransform(1, 0, 0, 1, 0, 0)
  return g.getImageData(0, 0, size, size)
}

/** Dark, but not because of hair. */
const IN_NOSTRILS: ReadonlySet<number> = new Set([
  1, 2, 4, 19, 20, 44, 45, 48, 59, 60, 64, 75, 79, 94, 97, 98, 99, 115, 125, 141, 166, 218, 219, 220, 235, 237, 238,
  239, 240, 241, 242, 250, 274, 275, 278, 289, 290, 294, 305, 309, 326, 327, 328, 344, 354, 370, 392, 438, 439, 440,
  455, 457, 458, 459, 460, 461, 462,
])

export function noseView(
  h: EngineApi,
  {
    face,
    canvas,
    covered,
    shot,
    camera,
    center,
    positions,
    triangles,
  }: {
    readonly face: Face
    readonly canvas: HTMLCanvasElement
    readonly covered: ReadonlySet<number>
    readonly shot: Shot
    readonly camera: ReadonlyArray<number>
    readonly center: readonly [number, number, number]
    readonly positions: Float32Array
    readonly triangles: Uint32Array
  },
): NoseView {
  const {scale, size} = WINDOW,
    k = (scale * 112) / faceLength(face),
    [tip, base] = [face.points[4]!, face.points[2]!]
  const wantedTo: Similarity = [k, 0, size / 2 - (k * (tip[0] + base[0])) / 2, size / 2 - (k * (tip[1] + base[1])) / 2]
  const place = view(camera, center),
    drawn = project(positions, shot.orbit, shot.placement, undefined, HEAD_VERTICES)
  // Both are the same camera, so any few vertices far apart tell the similarity between them.
  const ownTo = overlay(
    [16958, 2935, 17468, 11424, 5111].map(v => [
      [drawn[3 * v]!, drawn[3 * v + 1]!],
      through(wantedTo, place(positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!)),
    ]),
  )
  const onWindow = new Float32Array(3 * HEAD_VERTICES)
  for (let v = 0; v < HEAD_VERTICES; v++) {
    const [x, y] = through(ownTo, [drawn[3 * v]!, drawn[3 * v + 1]!])
    onWindow.set([x, y, drawn[3 * v + 2]!], 3 * v)
  }
  const patch = noseOf(h).patch,
    ids = nearestTriangles(onWindow, triangles, size, size)
  const share = Float32Array.from(ids, id => {
    const row = id < 0 ? -1 : patch.row[triangles[3 * id]!]!
    return row < 0 ? 0 : ramp(0.15, 0.6, patch.weights[row]!)
  })
  // Hair over the lip or the nose is not its shape.
  const marks = [...covered].filter(i => !IN_NOSTRILS.has(i)).map(i => through(wantedTo, face.points[i]!))
  // The surroundings tell where the nose ends.
  const nose = blur(share, size, size, 1.5 * scale).map((v, i) => {
    const [x, y] = [i % size, Math.floor(i / size)]
    return marks.some(p => Math.hypot(p[0] - x, p[1] - y) < 4 * scale) ? 0 : Math.min(1, 1.5 * v)
  })
  const seen = {
    wanted: cutOut(canvas, wantedTo),
    ownTo,
    nose,
    place: (v: number): [number, number] => [onWindow[3 * v]!, onWindow[3 * v + 1]!],
  }
  return {...seen, shifts: noseShifts(shot, seen), toPicture: scale / k}
}

function overlay(pairs: ReadonlyArray<readonly [readonly [number, number], readonly [number, number]]>): Similarity {
  const n = pairs.length,
    mean = (side: 0 | 1, c: 0 | 1) => pairs.reduce((sum, p) => sum + p[side][c], 0) / n,
    [fx, fy, tx, ty] = [mean(0, 0), mean(0, 1), mean(1, 0), mean(1, 1)]
  let [re, im, long] = [0, 0, 0]
  for (const [p, q] of pairs) {
    const [u, v, s, t] = [p[0] - fx, p[1] - fy, q[0] - tx, q[1] - ty]
    re += u * s + v * t
    im += u * t - v * s
    long += u * u + v * v
  }
  const [a, b] = [re / long, im / long]
  return [a, b, tx - a * fx + b * fy, ty - b * fx - a * fy]
}

const noseOf = (h: EngineApi) => {
  const {patches} = character(h).head.regions()
  let start = 0
  for (const patch of patches) {
    if (patch.id === 'nose') return {patch, patches, start}
    start += REGION + patch.modes
  }
  throw Error('The head has no nose region.')
}

/** Shows the character with these numbers, without a step in its history. The caller puts back what was there. */
function show(h: EngineApi, data: string | null, kept: EditorState['head']['likeness']) {
  const {head} = h.ctx.s
  if (data) head.likeness = {version: 1, data, strength: 100, from: []}
  else if (kept) head.likeness = kept
  else delete head.likeness
  solved(h, h.ctx.s)
  h.ctx.draw()
}

/** The ways a nose is tried: which number, and by how much. Up, forward, tilt, size, then its first modes. */
const TRIES: ReadonlyArray<readonly [number, number]> = [
  [1, 0.8],
  [2, 1.5],
  [3, 3],
  [6, 0.04],
  ...Array.from({length: 10}, (_, m) => [REGION + m, 0.8] as const),
]

/** What the portrait says about the numbers of the nose, as equations for a step from `now`. */
export async function noseRows(
  h: EngineApi,
  shot: Shot,
  seen: NoseView,
  now: ArrayLike<number>,
  /** mm by which edges are smoothed: how far off a nose may be and still be found. */
  spread: number,
  trust: number,
): Promise<Row[]> {
  const {patches, start} = noseOf(h),
    {size, scale} = WINDOW,
    kept = h.ctx.s.head.likeness
  const describe = (pixels: Pixels) => edges(pixels, size, spread, scale)
  const draw = async (id: number, by: number) => {
    const step = new Float64Array(now.length)
    step[id] = by
    show(h, packLikeness(joinSteps({patches}, now, step), patches), kept)
    const {canvas} = await shoot(h, shot.orbit, shot.canvas.width, shot.canvas.height)
    return describe(cutOut(canvas, seen.ownTo))
  }
  const wanted = describe(seen.wanted),
    base = describe(cutOut(shot.canvas, seen.ownTo))
  const ways: {id: number; change: Float32Array[]}[] = []
  try {
    for (const [k, by] of TRIES) {
      const moved = await draw(start + k, by)
      ways.push({
        id: start + k,
        change: moved.map((plane, c) => plane.map((v, i) => (v - base[c]![i]!) / by)),
      })
    }
  } finally {
    show(h, null, kept)
  }
  const n = ways.length,
    matrix = new Float64Array(n * n),
    right = new Float64Array(n)
  let sum = 0,
    total = 0
  for (let y = 0; y < size; y += 2)
    for (let x = 0; x < size; x += 2) {
      const i = y * size + x,
        w = seen.nose[i]!
      if (w < 0.02) continue
      total += w
      for (let c = 0; c < CHANNELS; c++) {
        const gap = wanted[c]![i]! - base[c]![i]!
        sum += w * gap * gap
        for (let a = 0; a < n; a++) {
          const v = ways[a]!.change[c]![i]! * w
          right[a]! += v * gap
          for (let b = 0; b <= a; b++) matrix[a * n + b]! += v * ways[b]!.change[c]![i]!
        }
      }
    }
  if (total < 40) return []
  // Pixels closer than the smoothing say the same, and what no move of the nose explains is noise.
  const alike = Math.max(1, (Math.PI * (spread * scale) ** 2) / 4)
  const weight = (trust * CHANNELS * total) / (sum * alike)
  return rowsOf(
    matrix,
    right,
    n,
    ways.map(w => w.id),
    weight,
  )
}

/** AᵀA and Aᵀb as the rows they could have come from (Cholesky). */
export function rowsOf(
  matrix: Float64Array,
  right: Float64Array,
  n: number,
  ids: ReadonlyArray<number>,
  weight: number,
): Row[] {
  const l = new Float64Array(n * n),
    z = new Float64Array(n),
    rows: Row[] = []
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let v = matrix[i * n + j]! + (i === j ? 1e-9 * (1 + matrix[i * n + i]!) : 0)
      for (let k = 0; k < j; k++) v -= l[i * n + k]! * l[j * n + k]!
      l[i * n + j] = i === j ? Math.sqrt(Math.max(1e-12, v)) : v / l[j * n + j]!
    }
    let v = right[i]!
    for (let k = 0; k < i; k++) v -= l[i * n + k]! * z[k]!
    z[i] = v / l[i * n + i]!
  }
  for (let j = 0; j < n; j++)
    rows.push({
      by: new Map(Array.from({length: n - j}, (_, k) => [ids[j + k]!, l[(j + k) * n + j]!])),
      wanted: z[j]!,
      weight: Math.sqrt(weight),
    })
  return rows
}

/** The widest places of the wings: their edge says how wide a nose is, not how high it sits. */
const WIDEST = [17468, 11424] as const

export interface NoseShift {
  readonly vertices: ReadonlyArray<number>
  /** mm from the character's to the person's, to the right and down in the picture. */
  readonly by: readonly [number, number]
  /** Whether it also tells how high the place sits. */
  readonly upright: boolean
}
/** How nostrils and wings lie to those of the portrait; null when hair hides them. */
export function noseShifts(
  shot: Shot,
  {wanted, ownTo, nose, place}: Omit<NoseView, 'shifts' | 'toPicture'>,
): NoseShift[] | null {
  const middle = (ids: ReadonlyArray<number>) => {
    const all = ids.map(place)
    return [0, 1].map(c => all.reduce((sum, p) => sum + p[c]!, 0) / all.length) as [number, number]
  }
  const nostrils = [meshCurve('crv_nostril_l'), meshCurve('crv_nostril_r')],
    at = [...nostrils.map(middle), ...WIDEST.map(place)]
  if (at.slice(0, 2).some(([x, y]) => !((nose[Math.round(y) * WINDOW.size + Math.round(x)] ?? 0) > 0.5))) return null
  const compare = comparer(cutOut(shot.canvas, ownTo), wanted),
    found = [findPlace(compare, at[0]!), findPlace(compare, at[1]!)] as const,
    middleOff = [0, 1].map(c => (found[0][c]! + found[1][c]!) / 2) as [number, number],
    out = findWings(compare, [at[2]!, at[3]!], middleOff)
  return [
    ...found.map((by, i) => ({vertices: nostrils[i]!, by, upright: true})),
    {vertices: [WIDEST[0]], by: [middleOff[0] - out, 0], upright: false},
    {vertices: [WIDEST[1]], by: [middleOff[0] + out, 0], upright: false},
  ]
}
/** mm */
export const noseOff = (shifts: ReadonlyArray<NoseShift>): number =>
  shifts.reduce((sum, {by, upright}) => sum + (upright ? Math.hypot(...by) : Math.abs(by[0])), 0) / shifts.length

/** How unlike the surroundings of a place of the character and a place of the portrait are, both in pixels. */
export function comparer(own: Pixels, wanted: Pixels) {
  const {size, scale} = WINDOW,
    [a, b] = [edges(own, size, 0.7, scale), edges(wanted, size, 0.7, scale)],
    half = Math.round(4 * scale)
  return ([x0, y0]: readonly [number, number], dx: number, dy: number) => {
    let sum = 0,
      total = 0
    for (let y = -half; y <= half; y += 2)
      for (let x = -half; x <= half; x += 2) {
        const [px, py] = [Math.round(x0 + x), Math.round(y0 + y)],
          [qx, qy] = [px + dx, py + dy]
        if (px < 0 || py < 0 || px >= size || py >= size || qx < 0 || qy < 0 || qx >= size || qy >= size) continue
        const w = Math.exp((-2 * (x * x + y * y)) / (half * half))
        total += w
        for (let c = 0; c < CHANNELS; c++) sum += w * (a[c]![py * size + px]! - b[c]![qy * size + qx]!) ** 2
      }
    return sum / Math.max(1e-9, total)
  }
}
/** A little for going far: 0.0004 for each pixel, squared. */
const FARTHER = 0.0004
/** Between the steps of a search: where the parabola through three costs is lowest. */
const between = (left: number, here: number, right: number) => {
  const bend = left + right - 2 * here
  return bend > 1e-9 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * bend))) : 0
}
type Compare = ReturnType<typeof comparer>

/** Where the portrait has a place that looks like nothing else around it, in mm from where the character has it. */
export function findPlace(compare: Compare, at: readonly [number, number]): [number, number] {
  const reach = Math.round(5 * WINDOW.scale)
  const cost = (dx: number, dy: number) => compare(at, dx, dy) + FARTHER * (dx * dx + dy * dy)
  let [x, y, least] = [0, 0, Infinity]
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const c = cost(dx, dy)
      if (c < least) [x, y, least] = [dx, dy, c]
    }
  return [
    (x + between(cost(x - 1, y), least, cost(x + 1, y))) / WINDOW.scale,
    (y + between(cost(x, y - 1), least, cost(x, y + 1))) / WINDOW.scale,
  ]
}

/**
 * How far the wings lie outwards of the character's, in mm. One edge alone is easily taken for another, so both
 * are looked for at once, around where the nostrils are.
 */
function findWings(
  compare: Compare,
  [right, left]: readonly [readonly [number, number], readonly [number, number]],
  nostrils: readonly [number, number],
): number {
  const {scale} = WINDOW,
    reach = Math.round(6 * scale),
    [mx, my] = nostrils.map(v => Math.round(v * scale)) as [number, number]
  let [best, least] = [0, Infinity]
  const costs = new Map<number, number>()
  for (let out = -reach; out <= reach; out++) {
    let own = Infinity
    for (let dy = my - 4; dy <= my + 4; dy += 2)
      for (let dx = mx - 2; dx <= mx + 2; dx += 2)
        own = Math.min(own, compare(right, dx - out, dy) + compare(left, dx + out, dy) + FARTHER * (dy - my) ** 2)
    own += FARTHER * out * out
    costs.set(out, own)
    if (own < least) [best, least] = [out, own]
  }
  return (best + between(costs.get(best - 1) ?? least, least, costs.get(best + 1) ?? least)) / scale
}
