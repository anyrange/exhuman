// The block behind jeans and chinos: hips, fork and two legs drafted over the wearer's own surface.
// Lengths are millimetres; ease and the opening are circumferences of one leg.
import {Vector3} from 'three'
import type {NightBody, NightFrame} from '../../types/night-outerwear.ts'
import {shell, trace, type ClothPoint, type Shell, type ShellNode} from '../shell.ts'
import {bell, crease, mix, smooth} from '../sand-finish.ts'
import {legSection, measureTrousers, profile} from './trouser-block.ts'

const {PI, abs, atan2, cos, hypot, max, min, sin, sqrt} = Math

export type LegFit = {
  length: number
  waistHeight: number
  hipEase: number
  thighEase: number
  kneeEase: number
  hem: number
  break: number
  /** Depth of a turned-up hem, or 0. */
  turnUp: number
}
/** Lowest, highest and starting value of every setting. `length` is a percentage of the inseam. */
export const legRanges: Readonly<Record<keyof LegFit, readonly [number, number, number]>> = {
  length: [60, 106, 100],
  waistHeight: [-60, 80, 0],
  hipEase: [0, 80, 14],
  thighEase: [10, 260, 70],
  kneeEase: [10, 260, 58],
  hem: [220, 650, 380],
  break: [0, 25, 6],
  turnUp: [0, 60, 0],
}
export const legStart = (values: Partial<LegFit> = {}): LegFit => ({
  ...(Object.fromEntries(Object.entries(legRanges).map(([key, [, , value]]) => [key, value])) as LegFit),
  ...values,
})
export function legSettings(input: Readonly<Record<string, unknown>>, start: LegFit): LegFit {
  const out = {...start}
  for (const key of Object.keys(legRanges) as (keyof LegFit)[]) {
    const value = input[key],
      [low, high] = legRanges[key]
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = max(low, min(high, value))
  }
  return out
}

export interface LegBlock {
  sheet: Shell
  s: number
  /** Heights above the floor, mm. */
  top: number
  fork: number
  knee: number
  hem: number
  /** The end of a leg, `t` turns around it as in `leg`. */
  edge(t: number): number
  /** The bit of the faces of the back, and of the left half. */
  back: number
  left: number
  /** The waist line at an angle from the front, mm. */
  waistline(angle: number): number
  /** On the hips: `a` radians from the front towards one side, `y` mm above the floor. */
  hip(side: number, a: number, y: number): ClothPoint | null
  /** On a leg, `t` turns from the inseam (0) over the front (0.25) and the outseam (0.5) to the back (0.75). */
  leg(side: number, t: number, y: number): ClothPoint | null
  /** Down the side of the hip and the leg, `d` mm behind the middle. */
  outseam(side: number, d: number, y: number): ClothPoint | null
  /** Straight from the front or the back, `x` mm from the middle. */
  flat(back: boolean, x: number, y: number): ClothPoint | null
  /** A leg's fabric: length around it and height, metres. */
  chart(back: boolean): (node: ShellNode) => [number, number]
}

/** Which leg or half of the hips a point of cloth belongs to: touching thighs can lie across the middle. */
export function across({skin, limb}: ShellNode): number {
  return limb === 'leg_l' ? max(skin.x, 5e-4) : limb === 'leg_r' ? min(skin.x, -5e-4) : skin.x
}
/**
 * The fork itself, from the middle line of the body, mm. Between touching thighs a slice finds it too low, and
 * so does a thigh whose skin was stopped at the middle: only the middle line has skin on both sides.
 */
function forkHeight({triangles}: NightBody, {positions: p}: NightFrame, knee: number, hip: number, s: number): number {
  const beside = new Map<number, number>()
  for (let f = 0; triangles && f < triangles.length; f += 3) {
    const ring = [triangles[f], triangles[f + 1], triangles[f + 2]],
      mark = ring.reduce((sum, v) => sum | (p[3 * v] > 2e-5 ? 1 : p[3 * v] < -2e-5 ? 2 : 0), 0)
    for (const v of ring) if (abs(p[3 * v]) < 2e-5) beside.set(v, (beside.get(v) ?? 0) | mark)
  }
  let low = Infinity
  for (const [v, sides] of beside) {
    const y = p[3 * v + 1] * 1000
    if (sides === 3 && y > knee + 0.45 * (hip - knee) && y < low) low = y
  }
  return low < hip - 40 * s ? low : hip - 110 * s
}

/** How far forward (`side` 1) or back (-1) a cloth drawn taut across the skin at height `y` lies at `x`, mm. */
function outline({triangles}: NightBody, {positions}: NightFrame, low: number, high: number, wide: number) {
  const cell = 4,
    cols = Math.ceil((2 * wide) / cell),
    rows = Math.ceil((high - low) / cell)
  const ends = {
    1: new Float32Array(cols * rows).fill(-Infinity),
    [-1]: new Float32Array(cols * rows).fill(Infinity),
  }
  const at = (v: number, axis: number) => positions[3 * v + axis] * 1000
  for (let f = 0; triangles && f < triangles.length; f += 3) {
    const [a, b, c] = [triangles[f], triangles[f + 1], triangles[f + 2]]
    if (max(at(a, 1), at(b, 1), at(c, 1)) < low || min(at(a, 1), at(b, 1), at(c, 1)) > high) continue
    const spread = max(
      ...[0, 1].flatMap(k => [abs(at(a, k) - at(b, k)), abs(at(b, k) - at(c, k)), abs(at(c, k) - at(a, k))]),
    )
    const n = Math.ceil(spread / (cell * 0.6)) + 1
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const [x, y, z] = [0, 1, 2].map(k => (at(a, k) * i + at(b, k) * j + at(c, k) * (n - i - j)) / n)
        const col = Math.floor((x + wide) / cell),
          row = Math.floor((y - low) / cell)
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue
        const k = row * cols + col
        ends[1][k] = max(ends[1][k], z)
        ends[-1][k] = min(ends[-1][k], z)
      }
  }
  // The taut line over each row: the upper hull of its cells, or the lower one behind.
  for (const side of [1, -1] as const)
    for (let row = 0; row < rows; row++) {
      const line = ends[side].subarray(row * cols, (row + 1) * cols),
        hull: number[] = []
      for (let k = 0; k < cols; k++) {
        if (!Number.isFinite(line[k])) continue
        while (hull.length > 1) {
          const [i, j] = hull.slice(-2)
          if (side * ((line[j] - line[i]) * (k - i) - (line[k] - line[i]) * (j - i)) > 0) break
          hull.pop()
        }
        hull.push(k)
      }
      for (let n = 1; n < hull.length; n++)
        for (let [i, j] = [hull[n - 1], hull[n]], k = i + 1; k < j; k++)
          line[k] = mix(line[i], line[j], (k - i) / (j - i))
    }
  return (x: number, y: number, side: number): number | null => {
    const col = max(0, min(cols - 1.001, (x + wide) / cell - 0.5)),
      row = max(0, min(rows - 1.001, (y - low) / cell - 0.5)),
      i = Math.floor(col),
      j = Math.floor(row),
      field = ends[side > 0 ? 1 : -1]
    const read = (r: number) => mix(field[r * cols + i], field[r * cols + i + 1], col - i)
    const z = mix(read(j), read(j + 1), row - j)
    return side && Number.isFinite(z) ? z : null
  }
}

export function legBlock(body: NightBody, frame: NightFrame, fit: LegFit): LegBlock {
  const m = measureTrousers(body, frame),
    s = m.scale
  const top = m.hip + 96 * s + fit.waistHeight,
    low = m.ankle + 34 * s
  const rise = forkHeight(body, frame, m.knee, m.hip, s)
  const floor = m.ankle - 34 * s,
    hem = rise - ((rise - floor) * fit.length) / 100
  const thigh = m.section(rise - 45 * s, true).girth
  /** From 0 for a leg that follows the body to 1 for a baggy one, which hangs from the hip. */
  const baggy = smooth((fit.thighEase - 95) / 40)
  // The waist dips a little in front.
  const waistline = (a: number) => top - 7 * cos(a)
  const cz = m.section(m.hip - 20 * s, false).z
  const angle = (x: number, z: number) => atan2(abs(x), z - cz)
  const sheet = shell(body, frame, p => {
    const y = p.y * 1000
    return min(waistline(angle(p.x * 1000, p.z * 1000)) - y, y - low, 330 * s - abs(p.x * 1000)) * 0.001
  })
  // Seam lines first: the middle, then the sides of the hips and of each leg.
  const axis = (y: number) => ({x: m.axis(y, 'x'), z: m.axis(y, 'z')})
  const left = sheet.split(across)
  const back = sheet.split(({skin}) => {
    const y = skin.y * 1000,
      w = smooth((rise + 60 * s - y) / (90 * s))
    return mix(cz, axis(min(y, rise)).z, w) * 0.001 - skin.z
  })

  const waist = profile(
    40,
    12,
    32,
    (h, a) =>
      m.section(top + 12 - h, false).reach(0, cz, sin(a), cos(a)) +
      2.5 +
      (fit.hipEase / (2 * PI)) * smooth((h - 30) / 110),
    a => mix(mix(0.2, mix(0.55, 0.2, smooth(fit.hipEase / 50)), smooth((a - 1.6) / 1)), 0.03, baggy),
  )
  const stretch = (m.knee - hem) / (m.knee - low)
  const lowered = (y: number) => (y < m.knee ? m.knee - (m.knee - y) * stretch : y)
  const drafted = (y: number) =>
    y > m.knee
      ? mix(m.calf * 1.04 + fit.kneeEase, thigh + fit.thighEase, max(0, min(1.2, (y - m.knee) / (rise - m.knee))))
      : mix(fit.hem, m.calf * 1.04 + fit.kneeEase, max(0, (y - hem) / (m.knee - hem)))
  const sections = new Map<string, ReturnType<typeof m.section>>()
  const slice = (y: number, leg: boolean) => {
    const k = Math.round(y / 6),
      key = k + String(leg)
    let found = sections.get(key)
    if (!found) sections.set(key, (found = m.section(k * 6, leg)))
    return found
  }
  // A close leg follows the thigh, the knee and the calf. A loose one hangs past them.
  const close = (y: number) => {
    if (y > rise - 20 * s || y < m.ankle + 60 * s) return Infinity
    const ease = mix(fit.kneeEase, fit.thighEase, smooth((y - m.knee) / (rise - m.knee)))
    return slice(y, true).girth + ease + 0.05 * ease ** 2
  }
  const table = Array.from({length: Math.ceil((rise + 120 * s - hem) / 10) + 2}, (_, k) => {
    const y = hem - 100 * s + 10 * k
    return [-90, -60, -30, 0, 30, 60, 90].reduce((sum, d) => sum + min(drafted(y + d), close(y + d)), 0) / 7
  })
  const opening = (y: number) => {
    const v = max(0, min(table.length - 1.001, (y - hem + 100 * s) / 10)),
      k = Math.floor(v)
    return mix(table[k], table[k + 1], v - k)
  }
  // A baggy leg falls straight from the widest point of the hip. Its width goes inwards and to the front.
  let flank = 0
  if (baggy)
    for (let y = rise - 70 * s; y < m.hip + 40 * s; y += 10) flank = max(flank, slice(y, false).reach(0, cz, 1, 0))
  flank += 7 + fit.hipEase / (2 * PI)
  const centre = (y: number) => {
    const down = smooth((rise - y) / (rise - m.knee)),
      {rx, rz} = legSection(opening(y), mix(0.95, 0.93, down)),
      c = axis(max(y, m.ankle))
    const x = max(rx + 2.5, c.x),
      z = c.z + mix(2, -5, down) * s + 10 * smooth((hem + 170 - y) / 170)
    if (!baggy) return {rx, rz, x, z}
    const narrow = min(rx, (flank - 16 * s * down) / 2 - 2),
      deep = legSection(opening(y), narrow / (opening(y) / (2 * PI))).rz
    return {rx: mix(rx, narrow, baggy), rz: mix(rz, deep, baggy), x: mix(x, flank - narrow - 16 * s * down, baggy), z}
  }
  // Feet turn out: a shoe points from the ankle to the ball of the foot.
  const joint = (name: string) =>
    new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name)).multiplyScalar(1000)
  const ankle = joint('foot_l'),
    toward = joint('ball_l').sub(ankle).setY(0).normalize()
  /** From the middle of a leg to the outside of the tongue and laces of a low shoe, `y` above the floor. */
  const tongue = (y: number, x: number, z: number, dx: number, dz: number) => {
    const ahead = dx * toward.x + dz * toward.z,
      aside = abs(dx * toward.z - dz * toward.x)
    if (ahead < 0.05) return 0
    const reach =
      (98 + 20 * baggy - 0.4 * max(0, y / s - 95)) * s - ((x - ankle.x) * toward.x + (z - ankle.z) * toward.z)
    return (
      ((ahead / reach) ** 4 + (aside / (54 * s)) ** 4) ** -0.25 *
      smooth((ahead - 0.05) / 0.3) *
      smooth((175 * s - y) / (70 * s))
    )
  }
  /** The foot where the heel stands out most. */
  const backOf = m.section(m.ankle - 46 * s, true)
  /** How far the cloth of a leg lies from its centre. */
  const radius = (y: number, dx: number, dz: number) => {
    const {rx, rz, x, z} = centre(y),
      r = 1 / hypot(dx / rx, dz / rz)
    // Near the floor the leg clears the ankle, and leaves the shoe below it alone.
    const shoe = tongue(y, x, z, dx, dz)
    // Behind it falls outside the back of the shoe, which stands off the heel.
    const behind = smooth((-dz - 0.1) / 0.5) * smooth((150 * s - y) / (50 * s)),
      heel = behind > 0 ? (backOf.reach(x, z, dx, dz) + 14 * s) * behind : 0
    const need = max(shoe, heel, 3.5 + slice(max(y, m.ankle + 30 * s), true).reach(x, z, dx, dz))
    return r + 0.5 * (need - r + sqrt((need - r) ** 2 + 30)) - 1
  }
  // The hem rises over the instep and drops at the heel.
  // A leg longer than that piles up on the shoe in front, and only behind it reaches the floor.
  const spare = max(0, floor - hem)
  const rising = (dz: number) => (dz > 0 ? 20 : -6) * smooth(abs(dz) / 44) + spare * smooth((dz + 24) / 60)
  for (const node of sheet.nodes) {
    const {skin, p, out} = node,
      side = across(node) < 0 ? -1 : 1,
      x = side * max(0, side * skin.x * 1000),
      y = skin.y * 1000,
      z = skin.z * 1000
    const a = angle(x, z),
      r = hypot(x, z - cz) || 1,
      own = slice(y, false).reach(0, cz, sin(a), cos(a)) || r
    const w = smooth((rise + 26 * s - y) / (125 * s))
    // Between the thighs the skin faces down: only the outside of the hips takes the drafted shape.
    // Cloth spans the crease of the groin and the fold under the seat, which face the front or the back.
    const outer = max(
      smooth((r / own - 0.7) / 0.24),
      smooth((abs(out.z) - 0.12) / 0.3) * smooth((r / own - 0.3) / 0.22),
    )
    const push = max(0, waist(top + 12 - y, a) - r) * outer
    const hx = abs(x) + sin(a) * push + (1 - outer) * abs(out.x) * 3,
      hz = z + cos(a) * push + (1 - outer) * out.z * 4
    let lx = abs(x),
      lz = z
    const to = lowered(y)
    if (w > 0) {
      const c = centre(to),
        from = axis(y)
      const dx = abs(x) - from.x,
        dz = z - from.z,
        d = hypot(dx, dz) || 1,
        l = radius(to, dx / d, dz / d)
      lx = max(1.6, c.x + (dx / d) * l)
      lz = c.z + (dz / d) * l
    }
    let hang = mix(hz, lz, w)
    // The front falls from the hips past the fork without a step, and so does the seat behind.
    const ahead = w > 0 ? (z > axis(y).z ? 1 : -1) : z > cz ? 1 : -1,
      start = rise + (ahead > 0 ? 78 : 40) * s,
      depth = start - to,
      facing = smooth((ahead * out.z + (ahead > 0 ? 0.42 : 0.5)) / 0.42)
    if (depth > 0 && facing) {
      const b = angle(mix(hx, lx, w), hang),
        line = waist(top + 12 - start, b) * abs(cos(b)) - (ahead > 0 ? 0.08 : 0.3) * depth,
        own = (hang - cz) * ahead,
        past = 0.5 * (own + line + hypot(own - line, 6)) - 1,
        share = facing * smooth(depth / (30 * s)) * (1 - smooth((depth - (ahead > 0 ? 100 : 50) * s) / (230 * s)))
      hang = cz + ahead * mix(own, max(own, past), share)
    }
    // The fork hangs a little below the body.
    const drop = 9 * bell((y - rise) / 38) * bell(x / 45)
    const lift = rising(z - axis(y).z) * smooth((hem + 90 - to) / 90)
    // Both legs start at the seam of the fork, however far apart the thighs are.
    const inner =
      smooth((-side * out.x - 0.05) / 0.5) *
      smooth((to - rise + 170 * s) / (150 * s)) *
      smooth((rise + 30 * s - to) / 24)
    p.set(side * mix(mix(hx, lx, w), 1.8, inner), to - drop + lift, hang).multiplyScalar(0.001)
    if (abs(across(node)) < 1e-6) p.x = 0
  }
  sheet.normals()
  sheet.relax(10, {hold: 0.35, gap: ({skin}) => (skin.y * 1000 > top - 40 ? 0.0016 : 0.0028)})

  // Pulled over the groin and between the legs, the cloth keeps no crease of the body.
  sheet.relax(10, {
    hold: 0.25,
    gap: () => 0.0034,
    only: ({skin}) => abs(skin.y * 1000 - rise - 12 * s) < 72 * s && abs(skin.x * 1000) < 105 * s,
  })
  // Where thighs touch or the belly hangs over, a crease is left at the groin and under the seat. The cloth
  // spans it: each point comes out to the middle of its neighbours, and never goes in.
  const spans = sheet.nodes.map(({skin}) => {
    const y = skin.y * 1000 - rise,
      ahead = skin.z * 1000 - cz
    return (
      smooth((y + 22 * s) / (26 * s)) *
      smooth((105 * s - y) / (40 * s)) *
      smooth((abs(ahead) - 14 * s) / (26 * s)) *
      smooth((125 * s - abs(skin.x * 1000)) / (30 * s)) *
      Math.sign(ahead)
    )
  })
  for (let pass = 0; pass < 90; pass++)
    for (const [i, node] of sheet.nodes.entries()) {
      if (!spans[i] || !node.near.length) continue
      const middle = node.near.reduce((sum, k) => sum + sheet.nodes[k].p.z, 0) / node.near.length
      node.p.z += spans[i] * max(0, (middle - node.p.z) * Math.sign(spans[i]))
    }
  // Between the thighs it is drawn straight from one to the other, down to where it turns under.
  const reach = outline(body, frame, rise - 60 * s, rise + 110 * s, 130 * s)
  for (const {skin, p} of sheet.nodes) {
    const y = p.y * 1000 - rise,
      ahead = skin.z * 1000 - cz,
      side = Math.sign(ahead)
    const share =
      smooth((abs(ahead) - (side > 0 ? 6 : 40) * s) / ((side > 0 ? 50 : 30) * s)) *
      smooth((y + 58 * s) / (46 * s)) *
      smooth((90 * s - abs(p.x * 1000)) / (45 * s)) *
      smooth((100 * s - y) / (50 * s))
    const line = share > 0 ? reach(p.x * 1000, p.y * 1000, side) : null
    if (line !== null) p.z += 0.001 * share * side * max(0, (line - p.z * 1000) * side + 3.2)
  }
  sheet.normals()
  // Small, even triangles again: a long one would cut through the skin between its corners.
  sheet.relax(12, {
    hold: 0.3,
    gap: () => 0.0034,
    only: ({skin}) => abs(skin.y * 1000 - rise - 4 * s) < 62 * s && abs(skin.x * 1000) < 60 * s,
  })
  sheet.normals()
  const from = new Vector3(),
    along = new Vector3()
  const block: LegBlock = {
    sheet,
    s,
    top,
    fork: rise,
    knee: m.knee,
    hem,
    edge: t => hem + rising(40 * sin(2 * PI * t)),
    back,
    left,
    waistline,
    hip(side, a, y) {
      return sheet.trim.cast(from.set(0, y, cz).multiplyScalar(0.001), along.set(side * sin(a), 0, cos(a)))
    },
    leg(side, t, y) {
      const c = centre(y),
        a = 2 * PI * t
      return sheet.trim.cast(
        from.set(side * c.x, y, c.z).multiplyScalar(0.001),
        along.set(-side * cos(a), 0, sin(a)),
        node => across(node) * side >= 0,
      )
    },
    flat(behind, x, y) {
      return sheet.trim.cast(from.set(x, y, cz).multiplyScalar(0.001), along.set(0, 0, behind ? -1 : 1))
    },
    outseam(side, d, y) {
      const w = smooth((rise + 40 * s - y) / (150 * s)),
        c = centre(min(y, rise))
      return sheet.trim.cast(
        from.set(side * c.x * w * 0.8, y, mix(cz, c.z, w) - d).multiplyScalar(0.001),
        along.set(side, 0, 0),
        node => across(node) * side >= 0,
      )
    },
    chart: behind => node => {
      const {p} = node
      const y = p.y * 1000,
        w = smooth((rise + 26 * s - y) / (125 * s)),
        c = centre(min(y, rise)),
        side = across(node) < 0 ? -1 : 1
      const around = atan2(abs(p.x) * 1000, p.z * 1000 - cz) * 150 * s
      const inLeg = atan2(p.z * 1000 - c.z, -(side * p.x * 1000 - c.x))
      // The panels meet at the inseam and the outseam, so neither wraps in its middle.
      const turn = (inLeg < (behind ? 0.5 : -PI / 2) ? inLeg + 2 * PI : inLeg) * (opening(y) / (2 * PI))
      return [side * mix(around, turn, w) * 0.001, p.y]
    },
  }
  return block
}

/** Soft pulls of a trouser leg: from the fork over the thigh, under the seat, at the knee and above the shoe. */
export function legFolds(block: LegBlock, fit: LegFit, strength = 1): (node: ShellNode) => number {
  const {fork, knee, hem, s} = block
  const loose = smooth((fit.thighEase - 10) / 90)
  return node => {
    const {p} = node
    const y = p.y * 1000,
      sign = across(node) < 0 ? -1 : 1,
      x = abs(p.x * 1000) / s,
      front = smooth((p.z * 1000 + 10) / 40),
      behind = 1 - front
    const down = (fork - y) / s,
      above = (y - hem) / s,
      // No two legs crease alike.
      own = sign > 0 ? 0 : 1,
      wobble = 5 * sin(x * 0.05 + sign) + sign * 4
    /** One pull that starts at a point and fades along its way. */
    const pull = (from: number, slope: number, at: number, wide: number, broad: number, line: number) =>
      bell((x - at) / wide) * crease((line - from - slope * (x - at)) / broad)
    // From the fork up to the hip, and over the front of the thigh.
    const lap =
      front *
      (1.1 * pull(8 + 6 * own, -0.12, 74, 40, 15, down) +
        1.5 * pull(46 - 8 * own, 0.3, 74, 46, 17, down) +
        0.7 * pull(-34, -0.2, 96, 40, 15, down) +
        1.1 * pull(104 + 14 * own, 0.46, 84, 48, 19, down))
    const under =
      behind *
      (1.9 * pull(14, 0.12, 80, 52, 16, down) +
        1.7 * pull(52 + 6 * own, -0.2, 78, 54, 18, down) +
        1.3 * pull(98, 0.3, 90, 48, 20, down))
    const k = (y - knee) / s
    // Behind the knee the cloth folds, in front it only slackens.
    const bend =
      behind *
        (2.1 * pull(8 + 6 * own, 0.3, 92, 50, 15, k) +
          1.9 * pull(48, -0.26, 86, 52, 17, k) +
          1.7 * pull(-34 - 8 * own, -0.3, 88, 52, 16, k) +
          1.2 * pull(-80, 0.24, 90, 50, 19, k)) +
      front *
        (1.6 * pull(-16 + 10 * own, 0.42, 96, 46, 17, k) +
          1.4 * pull(38, -0.4, 76, 46, 18, k) +
          1.3 * pull(-68 - 10 * own, -0.34, 98, 48, 19, k))
    const stack =
      (fit.break / 6 + 0.4 * max(0, fit.length - 100)) *
      (1.6 * crease((above - 34 + 0.24 * (x - 85) * sign + wobble) / 14) +
        1.8 * crease((above - 70 - 0.2 * (x - 85) * sign) / 17) * (0.5 + 0.5 * bell((x - 100) / 50)) +
        1.3 * crease((above - 112 + 0.3 * (x - 85) * sign + wobble) / 19) * bell((x - 75) / 46)) *
      smooth((above - 14) / 16)
    // Long soft waves down the leg.
    const drape =
      smooth(down / 160) *
      smooth((above - 30) / 90) *
      loose *
      (1.8 * sin(0.013 * y + x * 0.07 + 2 * sign) + 1.4 * sin(0.009 * y - 0.1 * x + own))
    return strength * ((0.45 + 0.55 * loose) * (lap + under + bend) + stack + drape)
  }
}

/** A line of the cloth on the hips and legs. */
export const line = (count: number, place: (t: number) => ClothPoint | null): ClothPoint[] => trace(count, place)
