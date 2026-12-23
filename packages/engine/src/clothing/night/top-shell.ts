// The block behind shirts, sweaters and dresses: trunk and sleeves drafted over the wearer's own surface
// in the fitting pose, arms out. Lengths are millimetres; ease and openings are circumferences.
import {Vector3} from 'three'
import type {NightBody, NightFrame} from '../../types/night-outerwear.ts'
import {shell, skinLimb, type ClothPoint, type Shell, type ShellNode} from '../shell.ts'
import {bell, crease, mix, smooth} from '../sand-finish.ts'
import {outline, profile, reach} from './trouser-block.ts'

const {PI, abs, atan2, cos, hypot, max, min, sin} = Math

export type TopFit = {
  length: number
  sleeve: number
  chestEase: number
  waistEase: number
  hipEase: number
  sleeveEase: number
  wrist: number
  neckWidth: number
  neckDrop: number
}
/** Lowest, highest and starting value. `length` is a percentage of the design's own, `sleeve` of the arm. */
export const topRanges: Readonly<Record<keyof TopFit, readonly [number, number, number]>> = {
  length: [60, 140, 100],
  sleeve: [0, 106, 100],
  chestEase: [0, 320, 80],
  waistEase: [0, 420, 90],
  hipEase: [0, 420, 60],
  sleeveEase: [0, 220, 70],
  wrist: [130, 460, 230],
  neckWidth: [110, 290, 140],
  neckDrop: [-20, 160, 10],
}
export const topStart = (values: Partial<TopFit> = {}): TopFit => ({
  ...(Object.fromEntries(Object.entries(topRanges).map(([key, [, , value]]) => [key, value])) as TopFit),
  ...values,
})
export function topSettings(input: Readonly<Record<string, unknown>>, start: TopFit): TopFit {
  const out = {...start}
  for (const key of Object.keys(topRanges) as (keyof TopFit)[]) {
    const value = input[key],
      [low, high] = topRanges[key]
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = max(low, min(high, value))
  }
  return out
}

export interface TopDraft {
  /** The hem below the waist at 100 % length, for a body of the usual size. */
  drop: number
  /** How much higher the hem lies at an angle from the front, 0 to PI. */
  hemRise?(angle: number): number
  /** Comes in to the waist and lies close below it, to go into a waistband. */
  close?: boolean
  /** Half the gap of an open front at a height above the waist. */
  open?(height: number): number
  /** How steeply the cloth may come in below the fullest point: 0.05 hangs straight, 0.6 follows the body. */
  hang: number
  /** How steeply the front falls from the collarbone to the fullest point of the chest. Left out: as the body does. */
  tent?: number
  /** How far down the arm the armhole seam lies from the shoulder joint. */
  shoulder?: number
  /** The share of the arm over which the sleeve narrows to the wrist. */
  gather?: number
  /** Extra space over the hips, for the waistband of what is worn under it. */
  over?: number
  /** Space between cloth and skin where it lies closest. */
  gap?: number
  /** Widths of the ribbed bands at the edges, which stand a little proud of the cloth. */
  bands?: {neck?: number; hem?: number; cuff?: number; lift?: number}
}

type Hull = ReturnType<typeof outline>
interface Section {
  hull: Hull
  girth: number
  cx: number
  cy: number
}
function section(points: (readonly [number, number])[]): Section | null {
  if (points.length < 4) return null
  const hull = outline(points),
    xs = hull.map(q => q[0]),
    ys = hull.map(q => q[1])
  let girth = 0
  for (const [i, q] of hull.entries()) {
    const next = hull[(i + 1) % hull.length]
    girth += hypot(next[0] - q[0], next[1] - q[1])
  }
  return {hull, girth, cx: (min(...xs) + max(...xs)) / 2, cy: (min(...ys) + max(...ys)) / 2}
}

/** Convex slices of part of the skin, across `axis`, every `step` mm. */
function slices(
  p: ArrayLike<number>,
  triangles: ArrayLike<number>,
  axis: 0 | 1,
  step: number,
  use: (a: number, b: number, c: number) => boolean,
) {
  const bins = new Map<number, number[]>()
  for (let f = 0; f < triangles.length; f += 3) {
    const [a, b, c] = [triangles[f], triangles[f + 1], triangles[f + 2]]
    if (!use(a, b, c)) continue
    const values = [a, b, c].map(i => p[3 * i + axis] * 1000)
    for (let k = Math.ceil(min(...values) / step); k <= Math.floor(max(...values) / step); k++) {
      const list = bins.get(k)
      if (list) list.push(f)
      else bins.set(k, [f])
    }
  }
  const made = new Map<number, Section | null>()
  const across = axis === 1 ? 0 : 1
  const at = (k: number): Section | null => {
    let found = made.get(k)
    if (found !== undefined) return found
    const points: [number, number][] = []
    for (const f of bins.get(k) ?? [])
      for (let c = 0; c < 3; c++) {
        const i = 3 * triangles[f + c],
          j = 3 * triangles[f + ((c + 1) % 3)]
        const u = p[i + axis] * 1000 - k * step,
          v = p[j + axis] * 1000 - k * step
        if (u > 0 === v > 0) continue
        const t = u / (u - v),
          x = (p[i + across] + (p[j + across] - p[i + across]) * t) * 1000,
          z = (p[i + 2] + (p[j + 2] - p[i + 2]) * t) * 1000
        points.push([x, z])
        // The trunk is measured symmetric.
        if (axis === 1) points.push([-x, z])
      }
    found = section(points)
    made.set(k, found)
    return found
  }
  const keys = [...bins.keys()]
  const low = min(...keys),
    high = max(...keys)
  return (value: number): Section => {
    const k = max(low, min(high, Math.round(value / step)))
    for (let d = 0; d <= high - low; d++) {
      const found = (k - d >= low ? at(k - d) : null) ?? (k + d <= high ? at(k + d) : null)
      if (found) return found
    }
    throw Error('Cannot measure this body for a top.')
  }
}

/** The least radii that never bend inwards along the limb, one column for each direction, softly rounded. */
function bridged(rows: number[][]): number[][] {
  const out = rows.map(row => row.slice()),
    last = rows.length - 1
  for (let i = 0; i < rows[0].length; i++) {
    const hull: number[] = []
    for (let k = 0; k <= last; k++) {
      while (hull.length > 1) {
        const a = hull[hull.length - 2],
          b = hull[hull.length - 1]
        if ((rows[b][i] - rows[a][i]) * (k - a) > (rows[k][i] - rows[a][i]) * (b - a)) break
        hull.pop()
      }
      hull.push(k)
    }
    for (let h = 1; h < hull.length; h++)
      for (let k = hull[h - 1]; k <= hull[h]; k++)
        out[k][i] = mix(rows[hull[h - 1]][i], rows[hull[h]][i], (k - hull[h - 1]) / (hull[h] - hull[h - 1]))
  }
  let soft = out
  for (let pass = 0; pass < 6; pass++)
    soft = soft.map((row, k) =>
      row.map((r, i) => max(rows[k][i], 0.5 * r + 0.25 * (soft[max(0, k - 1)][i] + soft[min(last, k + 1)][i]))),
    )
  return soft
}

/** Symmetric convex slices of the trunk and the legs, without the arms, by height in mm. */
export function bodySlices(body: NightBody, frame: NightFrame): (y: number) => Section {
  const limb = skinLimb(body, frame),
    {positions: p} = frame,
    reachOfArm = 1000 * frame.joints[3 * body.jointNames.indexOf('upperarm_l')] - 6
  const armed = (i: number) => (limb ? limb[i].startsWith('arm') : abs(p[3 * i]) * 1000 > reachOfArm)
  return slices(p, body.triangles ?? [], 1, 8, (a, b, c) => !armed(a) && !armed(b) && !armed(c))
}

export interface TopBlock {
  sheet: Shell
  s: number
  waist: number
  /** Height of the notch between the collarbones. */
  pit: number
  hem(angle: number): number
  shoulder: {x: number; y: number; z: number}
  /** The x of the end of a sleeve. */
  sleeveEnd: number
  cz: number
  /** Bits of the faces: the back half, and beyond the armhole. */
  back: number
  sleeve: number
  left: number
  /** Bits of the faces outside each band; 0 where there is none. */
  bands: {neck: number; hem: number; cuff: number}
  /** Below the neck: `a` radians from the front towards one side, at a height. */
  torso(side: number, a: number, y: number): ClothPoint | null
  /** Straight from the front or the back. */
  flat(back: boolean, x: number, y: number): ClothPoint | null
  /** Around the arm at `x`: turn 0 on top, a quarter in front, a half beneath. */
  arm(side: number, turn: number, x: number): ClothPoint | null
  armhole(side: number, turn: number): ClothPoint | null
  onSleeve(node: ShellNode): number
  /** The neck edge from the right of the front, around the back, to the left. */
  neckLine(count?: number): ClothPoint[]
  /** The fabric of a band around the neck. */
  neckChart(node: ShellNode): [number, number]
  chart(back: boolean): (node: ShellNode) => [number, number]
}

export function topBlock(
  body: NightBody,
  frame: NightFrame,
  waistHeight: number,
  fit: TopFit,
  draft: TopDraft,
): TopBlock {
  const {positions: p} = frame,
    triangles = body.triangles
  if (!triangles) throw Error('A body mesh is required to cut a top.')
  const joint = (name: string) =>
    new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name)).multiplyScalar(1000)
  const waist = waistHeight * 1000,
    neck = joint('neck_01'),
    shoulder = joint('upperarm_l'),
    wrist = joint('hand_l'),
    s = (neck.y - waist) / 345,
    pit = neck.y - 18 * s,
    gap = draft.gap ?? 3
  if (!(s > 0.5 && s < 2)) throw Error('A fitted body with waist, neck and arm joints is required.')
  const limb = skinLimb(body, frame)
  const armed = (i: number) => (limb ? limb[i].startsWith('arm') : abs(p[3 * i]) * 1000 > shoulder.x - 6)
  const trunk = slices(
    p,
    triangles,
    1,
    8,
    (a, b, c) => !armed(a) && !armed(b) && !armed(c) && p[3 * a + 1] * 1000 < neck.y + 90 * s,
  )
  const arms = slices(p, triangles, 0, 10, (a, b, c) => p[3 * a] > 0 && armed(a) && armed(b) && armed(c))
  const cz = trunk(waist + 150 * s).cy

  // The hem. Cloth below the fork is cut from the hips above it and drawn down.
  const hem = (a: number) =>
    waist -
    draft.drop * s -
    ((fit.length - 100) / 100) * (neck.y - waist + draft.drop * s) +
    (draft.hemRise?.(a) ?? 0) * s
  let fork = Infinity
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1] * 1000
    if (abs(p[i]) < 2e-5 && y > waist - 330 * s && y < fork) fork = y
  }
  if (!Number.isFinite(fork)) fork = waist - 250 * s
  const lowest = min(...Array.from({length: 13}, (_, i) => hem((i * PI) / 12))),
    from = waist - 70 * s,
    limit = fork + 34 * s,
    stretch = lowest < limit ? (from - lowest) / (from - limit) : 1
  const lowered = (y: number) => (y < from ? from - (from - y) * stretch : y)

  // The neckline: half an ellipse in front and a shallow one behind, meeting on the shoulder ridge.
  const half = (fit.neckWidth / 2) * s
  let ridge = -Infinity,
    ridgeZ = 0
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1] * 1000
    if (
      abs(abs(p[i]) * 1000 - half) < 7 * s &&
      y < neck.y + 62 * s &&
      y > ridge &&
      abs(p[i + 2] * 1000 - neck.z) < 55 * s
    ) {
      ridge = y
      ridgeZ = p[i + 2] * 1000
    }
  }
  const front = max(14, ridge - (pit - fit.neckDrop * s)),
    behind = max(9, ridge - (neck.y + (6 - 0.18 * max(0, fit.neckDrop)) * s))
  const opening = (x: number, y: number, z: number) => {
    const deep = mix(behind, front, smooth((z - ridgeZ + 22) / 44))
    if (y >= ridge) return min(abs(x) - half, ridge + 30 * s - y)
    return (hypot(x / half, (ridge - y) / deep) - 1) * min(half, deep)
  }
  const bare = fit.sleeve < 3
  /** The smaller of two distances, with the corner between the lines rounded. */
  const round2 = (a: number, b: number, r: number) => 0.5 * (a + b - hypot(a - b, r))
  const armX = shoulder.x + (draft.shoulder ?? -6) * s
  const holeX = (turn: number) => armX + 9 * s * cos(2 * PI * turn)
  const turnAt = (y: number, z: number) => atan2(z - shoulder.z, y - shoulder.y) / (2 * PI)
  const beyond = (x: number, y: number, z: number) =>
    round2(abs(x) - holeX(turnAt(y, z)), y - (shoulder.y - (bare ? 92 : 105) * s), (bare ? 46 : 22) * s)
  const sleeveEnd = shoulder.x + ((wrist.x - shoulder.x) * fit.sleeve) / 100
  const angle = (x: number, z: number) => atan2(abs(x), z - cz)

  const sheet = shell(body, frame, q => {
    const x = q.x * 1000,
      y = q.y * 1000,
      z = q.z * 1000
    const a = angle(x, z)
    let inside = min(opening(x, y, z), lowered(y) - hem(a), y - limit + 1)
    inside = min(inside, bare ? -beyond(x, y, z) : sleeveEnd - abs(x))
    // Over a full chest the throat lies behind the middle of the trunk.
    if (draft.open && z > (y > shoulder.y - 90 * s ? min(cz, neck.z) : cz))
      inside = min(inside, abs(x) - draft.open(y - waist) * s)
    return inside * 0.001
  })
  const armShare = (x: number, y: number) =>
    smooth((abs(x) - shoulder.x + 4) / (62 * s)) * smooth((y - shoulder.y + 125 * s) / 30)
  const left = sheet.split(({skin}) => skin.x)
  const sleeve = bare ? 0 : sheet.split(({skin}) => beyond(skin.x * 1000, skin.y * 1000, skin.z * 1000) * 0.001)
  const back = sheet.split(({skin}) => {
    const x = skin.x * 1000,
      y = skin.y * 1000
    // The side seam, the ridge of the shoulder and the middle of the sleeve.
    const high = smooth((y - shoulder.y + 20 * s) / (50 * s)),
      w = armShare(x, y)
    return (mix(mix(cz - 6, ridgeZ - 4, high), arms(abs(x)).cy, w) - skin.z * 1000) * 0.001
  })

  const {neck: neckBand = 0, hem: hemBand = 0, cuff: cuffBand = 0, lift: bandLift = 1.4} = draft.bands ?? {}
  // How far a point lies from each edge, along the cloth.
  const fromNeck = ({skin}: ShellNode) => opening(skin.x * 1000, skin.y * 1000, skin.z * 1000)
  const fromHem = ({skin}: ShellNode) => lowered(skin.y * 1000) - hem(angle(skin.x * 1000, skin.z * 1000))
  const fromCuff = ({skin}: ShellNode) => sleeveEnd - abs(skin.x * 1000)
  const line = (width: number, field: (node: ShellNode) => number) =>
    width ? sheet.split(node => (field(node) - width * s) * 0.001) : 0
  const bands = {neck: line(neckBand, fromNeck), hem: line(hemBand, fromHem), cuff: bare ? 0 : line(cuffBand, fromCuff)}

  const chest = shoulder.y - 62 * s,
    hips = waist - 165 * s,
    top = shoulder.y + 24
  const room = (y: number) =>
    y > waist
      ? mix(fit.waistEase, fit.chestEase, smooth((y - waist) / (chest - waist)))
      : mix(fit.waistEase, fit.hipEase, smooth((waist - y) / (waist - hips)))
  const ease = (y: number) =>
    draft.close ? mix(fit.hipEase, room(y), smooth((y - waist - 18 * s) / (75 * s))) : room(y)
  // Under a tented chest the front hangs free, and its hem lies against the belly.
  const lean = (y: number) => (draft.tent === undefined ? 0 : mix(-0.6, 0.35, smooth((y - hips) / (chest - hips))))
  const rows = Math.ceil((top - min(lowest, waist) + 30) / 10)
  const round = profile(
    rows,
    10,
    40,
    (h, a) => {
      const y = top - h
      return (
        reach(trunk(y).hull, 0, cz, sin(a), cos(a)) +
        gap +
        (ease(y) / (2 * PI)) * (1 + lean(y) * max(0, cos(a))) +
        (draft.over ?? 0) * smooth((waist + 15 * s - y) / (60 * s))
      )
    },
    () => draft.hang,
    a => mix(draft.tent ?? 1.4, 1.4, smooth((a - 1) / 0.7)),
  )
  // Cloth does not follow the arm into the hollows below the shoulder and at the elbow. In every
  // direction the sleeve runs straight from one fullest point to the next.
  const armStep = 10,
    armFrom = shoulder.x - 40 * s,
    armCount = Math.ceil((wrist.x - armFrom) / armStep) + 1
  // Nearer the shoulder a slice is no whole ring, or still holds a part of the chest.
  const whole = Math.ceil((shoulder.x + 42 * s - armFrom) / armStep)
  const own = Array.from({length: armCount}, (_, k) => arms(armFrom + max(whole, k) * armStep))
  const axisAt = own.map((_, k) => {
    const near = own.slice(max(0, k - 5), k + 6)
    return {
      cx: near.reduce((sum, c) => sum + c.cx, 0) / near.length,
      cy: near.reduce((sum, c) => sum + c.cy, 0) / near.length,
    }
  })
  const turns = 32
  const bareArm = own.map(({hull}, k) =>
    Array.from({length: turns}, (_, i) => {
      const a = (2 * PI * i) / turns
      return reach(hull, axisAt[k].cx, axisAt[k].cy, cos(a), sin(a))
    }),
  )
  const tense = bridged(bareArm.slice(whole))
  const taut = bareArm.map((row, k) =>
    k < whole ? row : row.map((r, i) => r + smooth((k - whole) / 7) * min(tense[k - whole][i] - r, 16 * s)),
  )
  /** The skin and the taut line over it at a place along the arm, `a` radians from the top to the front. */
  const armAt = (x: number, dy: number, dz: number) => {
    const v = max(0, min(armCount - 1.001, (abs(x) - armFrom) / armStep)),
      k = Math.floor(v),
      f = v - k,
      u = ((atan2(dz, dy) / (2 * PI) + 1) % 1) * turns,
      i = Math.floor(u) % turns,
      j = (i + 1) % turns,
      g = u - Math.floor(u)
    const read = (t: number[][]) => mix(mix(t[k][i], t[k][j], g), mix(t[k + 1][i], t[k + 1][j], g), f)
    return {skin: read(bareArm), taut: read(taut), girth: mix(own[k].girth, own[k + 1].girth, f)}
  }
  const armAxis = (x: number) => {
    const v = max(0, min(armCount - 1.001, (abs(x) - armFrom) / armStep)),
      k = Math.floor(v)
    return {cx: mix(axisAt[k].cx, axisAt[k + 1].cx, v - k), cy: mix(axisAt[k].cy, axisAt[k + 1].cy, v - k)}
  }
  const armReach = (x: number, dy: number, dz: number) => {
    const t = (abs(x) - shoulder.x) / (wrist.x - shoulder.x),
      end = max(0.05, fit.sleeve / 100),
      gather = draft.gather ?? 0.62,
      // A short sleeve keeps its width.
      narrow = fit.sleeve < 60 ? 0 : smooth((t - end * (1 - gather)) / (end * gather)),
      {skin, taut: straight, girth} = armAt(x, dy, dz)
    const room = mix(fit.sleeveEase, max(fit.wrist - girth, 6), narrow) / (2 * PI)
    // The sleeve hangs from the arm: most of its room lies below, and none at the armhole.
    return (
      mix(straight, skin, narrow ** 2) + gap + room * smooth((abs(x) - shoulder.x + 30) / (110 * s)) * (1 - 0.72 * dy)
    )
  }
  for (const {skin, p: q, out} of sheet.nodes) {
    const x = skin.x * 1000,
      y = skin.y * 1000,
      z = skin.z * 1000,
      w = bare ? 0 : armShare(x, y)
    const to = lowered(y),
      a = angle(x, z),
      r = hypot(x, z - cz) || 1
    // On the shoulders the cloth rests on the body; the draft takes over at the chest.
    const share = (1 - w) * smooth((shoulder.y + 14 * s - y) / ((draft.tent === undefined ? 70 : 125) * s))
    const push = max(0, round(top - to, a) - r) * share
    q.set(x + (x / r) * push, to, z + ((z - cz) / r) * push)
    if (w > 0) {
      const {cx, cy} = armAxis(x),
        dy = y - cx,
        dz = z - cy,
        d = hypot(dy, dz) || 1
      const lift = max(0, armReach(x, dy / d, dz / d) - d) * w
      q.y += (dy / d) * lift
      q.z += (dz / d) * lift
    }
    q.addScaledVector(out, gap * (1 - share) * (1 - w)).multiplyScalar(0.001)
  }
  sheet.normals()
  sheet.relax(12, {hold: 0.35, gap: () => gap * 0.001})
  if (draft.bands)
    sheet.fold(node => {
      const inBand =
        (neckBand && fromNeck(node) < neckBand * s - 0.6) ||
        (hemBand && fromHem(node) < hemBand * s - 0.6) ||
        (cuffBand && !bare && fromCuff(node) < cuffBand * s - 0.6)
      return inBand ? bandLift : 0
    })

  const o = new Vector3(),
    along = new Vector3()
  const cast = (
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    only?: (node: ShellNode) => boolean,
  ) => sheet.trim.cast(o.set(x, y, z).multiplyScalar(0.001), along.set(dx, dy, dz), only)
  const onSleeve = ({skin}: ShellNode) => beyond(skin.x * 1000, skin.y * 1000, skin.z * 1000)
  const trunkOnly = (node: ShellNode) => onSleeve(node) <= 1
  // One table of the cloth around the chest gives every height its grain, so that ribs and checks run
  // straight: at one angle below the chest, and at one distance from the middle above it.
  const arc = [0],
    across = [0]
  for (let i = 1; i <= 96; i++) {
    const a = (i * PI) / 96,
      r = round(top - chest, a),
      r0 = round(top - chest, a - PI / 96)
    arc.push(arc[i - 1] + hypot(r - r0, ((r + r0) / 2) * (PI / 96)))
    across.push(r * sin(a))
  }
  const widest = across.indexOf(max(...across))
  const byAngle = (a: number) => {
    const u = min(95.999, (a / PI) * 96),
      i = Math.floor(u)
    return mix(arc[i], arc[i + 1], u - i)
  }
  const byWidth = (x: number, behindIt: boolean) => {
    const step = behindIt ? -1 : 1
    let i = behindIt ? 96 : 0
    while (i !== widest && across[i + step] < x) i += step
    if (i === widest) return arc[i] + step * (x - across[i])
    return mix(arc[i], arc[i + step], (x - across[i]) / max(1e-6, across[i + step] - across[i]))
  }
  const neckLine = (count = 72): ClothPoint[] => {
    const edge = sheet
      .loops()
      .flat()
      .filter(i => abs(fromNeck(sheet.nodes[i])) < 1.2 && sheet.nodes[i].skin.y * 1000 > pit - 190 * s)
      .map(i => ({at: sheet.trim.at(i), turn: atan2(sheet.nodes[i].p.x * 1000, neck.z - sheet.nodes[i].p.z * 1000)}))
      .sort((a, b) => a.turn - b.turn)
      .map(({at}) => at)
    const far = [0]
    for (let i = 1; i < edge.length; i++) far.push(far[i - 1] + edge[i].p.distanceTo(edge[i - 1].p))
    let k = 0
    return Array.from({length: count + 1}, (_, i) => {
      const d = (far[far.length - 1] * i) / count
      while (k < edge.length - 2 && far[k + 1] < d) k++
      const f = max(0, min(1, (d - far[k]) / max(1e-7, far[k + 1] - far[k]))),
        near = f < 0.5 ? edge[k] : edge[k + 1]
      return {...near, p: edge[k].p.clone().lerp(edge[k + 1].p, f)}
    })
  }
  const sleeveRadius = (arms(shoulder.x + 0.3 * (wrist.x - shoulder.x)).girth + fit.sleeveEase * 0.8) / (2 * PI)
  return {
    sheet,
    s,
    waist,
    pit,
    hem,
    shoulder: {x: shoulder.x, y: shoulder.y, z: shoulder.z},
    sleeveEnd,
    cz,
    back,
    sleeve,
    left,
    bands,
    neckChart: ({skin}) => [atan2(skin.x * 1000, skin.z * 1000 - ridgeZ - 12) * half * 1.12 * 0.001, skin.y],
    torso: (side, a, y) => cast(0, y, cz, side * sin(a), 0, cos(a), trunkOnly),
    flat(behindIt, x, y) {
      const found = cast(x, y, cz, 0, 0, behindIt ? -1 : 1, trunkOnly)
      // Through an opening the ray meets the other side of the garment.
      return found && found.normal.z * (behindIt ? -1 : 1) > 0 ? found : null
    },
    arm(side, turn, x) {
      const {cx, cy} = arms(x),
        a = 2 * PI * turn
      return cast(side * x, cx, cy, 0, cos(a), sin(a))
    },
    armhole(side, turn) {
      const x = holeX(turn) + 1.5,
        {cx, cy} = arms(x),
        a = 2 * PI * turn
      return cast(side * x, cx, cy, 0, cos(a), sin(a), node => onSleeve(node) > -6)
    },
    onSleeve,
    chart: behindIt => node => {
      const {skin, p: q} = node,
        x = q.x * 1000,
        y = q.y * 1000,
        z = q.z * 1000,
        side = skin.x < 0 ? -1 : 1
      if (!bare && onSleeve(node) > 0) {
        const t = (abs(x) - shoulder.x) / (wrist.x - shoulder.x),
          a = atan2(z - mix(shoulder.z, wrist.z, t) + (behindIt ? -0.5 : 0.5), y - mix(shoulder.y, wrist.y, t))
        return [side * a * sleeveRadius * 0.001, -abs(x) * 0.001]
      }
      const u = mix(byAngle(angle(x, z)), byWidth(abs(x), behindIt), smooth((y - chest + 25 * s) / (60 * s)))
      return [side * (behindIt ? arc[96] - u : u) * 0.001, y * 0.001]
    },
    neckLine,
  }
}

/** Soft pulls of a top: from the armpit over the chest, at the elbow, above the cuff and at the waist. */
export function topFolds(
  block: TopBlock,
  {sleeve = 1, body = 1, cuff = 1}: {sleeve?: number; body?: number; cuff?: number} = {},
): (node: ShellNode) => number {
  const {shoulder, sleeveEnd, waist, s, cz} = block,
    elbow = shoulder.x + 0.46 * (sleeveEnd - shoulder.x)
  return node => {
    const x = abs(node.skin.x * 1000),
      y = node.skin.y * 1000,
      z = node.skin.z * 1000,
      sign = node.skin.x < 0 ? -1 : 1
    if (block.onSleeve(node) > 0) {
      const a = atan2(z - shoulder.z, y - shoulder.y),
        far = smooth((x - shoulder.x) / 70),
        wobble = 6 * sin(2.2 * a + sign) + 4 * sin(3.7 * a)
      const bend =
        (0.55 + 0.45 * cos(a - 1.2)) *
        (1.2 * crease((x - elbow + wobble) / 11) +
          crease((x - elbow - 34 + 0.6 * wobble) / 12) +
          0.9 * crease((x - elbow + 36 - wobble) / 13))
      const stack =
        1.1 * crease((sleeveEnd - x - 92 + wobble) / 10) +
        1.2 * crease((sleeveEnd - x - 122 - 0.8 * wobble) / 11) +
        0.8 * crease((sleeveEnd - x - 156 + wobble) / 13)
      const cap = (1 - far) * 0.6 * sin(5 * a + sign)
      return far * (sleeve * bend + cuff * stack) + cap * sleeve
    }
    const front = z > cz ? 1 : 0.8,
      low = smooth((shoulder.y - 60 * s - y) / 60)
    // From the armpit down to the middle.
    const d = (shoulder.y - 95 * s - y) / s,
      in_ = (shoulder.x - x) / s
    const pull =
      bell((in_ - 30) / 46) * (1.1 * crease((d - 10 - 0.55 * in_) / 9) + 0.9 * crease((d - 42 - 0.42 * in_) / 11)) * low
    const w = (y - waist) / s,
      wave = 7 * sin(0.045 * x * sign + (z > cz ? 0.6 : 2.4)) + 4 * sin(0.09 * x + 1)
    const gather =
      (1.1 * crease((w - 6 + wave + 0.1 * x) / 11) +
        1.0 * crease((w - 40 - wave + 0.14 * x) / 13) +
        0.8 * crease((w + 34 + wave) / 13)) *
      (0.35 + 0.65 * smooth((x - 30) / 80))
    return front * body * (pull + 0.8 * gather)
  }
}
export {bell, mix, smooth}
