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
  kneeEase: [10, 260, 78],
  hem: [220, 650, 400],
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
  chart(node: ShellNode): [number, number]
}

/** Which leg or half of the hips a point of cloth belongs to: touching thighs can lie across the middle. */
export function across({skin, limb}: ShellNode): number {
  return limb === 'leg_l' ? max(skin.x, 5e-4) : limb === 'leg_r' ? min(skin.x, -5e-4) : skin.x
}
/** The fork itself, from the middle line of the body, mm. Between touching thighs a slice finds it too low. */
function forkHeight({positions: p}: NightFrame, knee: number, hip: number, s: number): number {
  let low = Infinity
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1] * 1000
    if (abs(p[i]) < 2e-5 && y > knee + 0.45 * (hip - knee) && y < low) low = y
  }
  return low < hip - 40 * s ? low : hip - 110 * s
}

export function legBlock(body: NightBody, frame: NightFrame, fit: LegFit): LegBlock {
  const m = measureTrousers(body, frame),
    s = m.scale
  const top = m.hip + 96 * s + fit.waistHeight,
    low = m.ankle + 34 * s
  const rise = forkHeight(frame, m.knee, m.hip, s)
  const floor = m.ankle - 34 * s,
    hem = rise - ((rise - floor) * fit.length) / 100
  const thigh = m.section(rise - 45 * s, true).girth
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
    a => mix(0.2, mix(0.55, 0.2, smooth(fit.hipEase / 50)), smooth((a - 1.6) / 1)),
  )
  const stretch = (m.knee - hem) / (m.knee - low)
  const lowered = (y: number) => (y < m.knee ? m.knee - (m.knee - y) * stretch : y)
  const drafted = (y: number) =>
    y > m.knee
      ? mix(m.calf * 1.04 + fit.kneeEase, thigh + fit.thighEase, max(0, min(1.2, (y - m.knee) / (rise - m.knee))))
      : mix(fit.hem, m.calf * 1.04 + fit.kneeEase, max(0, (y - hem) / (m.knee - hem)))
  const opening = (y: number) => [-90, -60, -30, 0, 30, 60, 90].reduce((sum, d) => sum + drafted(y + d), 0) / 7
  const sections = new Map<string, ReturnType<typeof m.section>>()
  const slice = (y: number, leg: boolean) => {
    const k = Math.round(y / 6),
      key = k + String(leg)
    let found = sections.get(key)
    if (!found) sections.set(key, (found = m.section(k * 6, leg)))
    return found
  }
  const centre = (y: number) => {
    const down = smooth((rise - y) / (rise - m.knee)),
      {rx, rz} = legSection(opening(y), mix(0.95, 0.93, down)),
      c = axis(max(y, m.ankle))
    return {rx, rz, x: max(rx + 2.5, c.x), z: c.z + mix(2, -5, down) * s + 10 * smooth((hem + 170 - y) / 170)}
  }
  /** The foot where the heel stands out most. */
  const backOf = m.section(m.ankle - 46 * s, true)
  /** How far the cloth of a leg lies from its centre. */
  const radius = (y: number, dx: number, dz: number) => {
    const {rx, rz, x, z} = centre(y),
      r = 1 / hypot(dx / rx, dz / rz)
    // Near the floor the leg clears the ankle, and leaves the shoe below it alone.
    const face = max(0, dz),
      shoe = (76 * s + 0.45 * min(0, 105 * s - y)) * face * smooth((130 * s - y) / (40 * s))
    // Behind it falls outside the back of the shoe, which stands off the heel.
    const behind = smooth((-dz - 0.1) / 0.5) * smooth((150 * s - y) / (50 * s)),
      heel = behind > 0 ? (backOf.reach(x, z, dx, dz) + 13 * s) * behind : 0
    const need = max(shoe, heel, 3.5 + slice(max(y, m.ankle + 30 * s), true).reach(x, z, dx, dz))
    return r + 0.5 * (need - r + sqrt((need - r) ** 2 + 30)) - 1
  }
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
    const outer = smooth((r / own - 0.7) / 0.24)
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
    // The fork hangs a little below the body.
    const drop = (5 + fit.thighEase * 0.09) * bell((y - rise) / 38) * bell(x / 45)
    // The hem rises over the instep and drops at the heel.
    const lift = (z > axis(y).z ? 13 : -6) * smooth(abs(z - axis(y).z) / 40) * smooth((hem + 90 - to) / 90)
    p.set(side * mix(hx, lx, w), to - drop + lift, mix(hz, lz, w)).multiplyScalar(0.001)
    if (abs(across(node)) < 1e-6) p.x = 0
  }
  sheet.normals()
  sheet.relax(10, {hold: 0.35, gap: ({skin}) => (skin.y * 1000 > top - 40 ? 0.0016 : 0.0028)})

  const from = new Vector3(),
    along = new Vector3()
  const block: LegBlock = {
    sheet,
    s,
    top,
    fork: rise,
    knee: m.knee,
    hem,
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
    chart(node) {
      const {p} = node
      const y = p.y * 1000,
        w = smooth((rise + 26 * s - y) / (125 * s)),
        c = centre(min(y, rise)),
        side = across(node) < 0 ? -1 : 1
      const around = atan2(abs(p.x) * 1000, p.z * 1000 - cz) * 150 * s
      const inLeg = atan2(p.z * 1000 - c.z, -(side * p.x * 1000 - c.x))
      const turn = (inLeg < -PI / 2 ? inLeg + 2 * PI : inLeg) * (opening(y) / (2 * PI))
      return [side * mix(around, turn, w) * 0.001, p.y]
    },
  }
  return block
}

/** Soft pulls of a trouser leg: from the fork over the thigh, under the seat, at the knee and above the shoe. */
export function legFolds(block: LegBlock, fit: LegFit, strength = 1): (node: ShellNode) => number {
  const {fork, knee, hem, s} = block
  const loose = smooth((fit.thighEase - 10) / 120)
  return node => {
    const {p} = node
    const y = p.y * 1000,
      sign = across(node) < 0 ? -1 : 1,
      x = abs(p.x * 1000),
      front = smooth((p.z * 1000 + 10) / 40),
      behind = 1 - front
    const down = (fork - y) / s,
      above = (y - hem) / s,
      wobble = 5 * sin(x * 0.05 + sign) + sign * 4
    // Whiskers fan out from the fork towards the hip.
    const fan = (y - fork) / s - 0.55 * x
    const lap =
      front *
      bell((x - 62) / 50) *
      (1.1 * crease((fan + 4 + wobble) / 9) + 0.9 * crease((fan + 32 + wobble) / 10) + 0.6 * crease((fan - 26) / 9))
    const under =
      behind *
      bell((x - 85 * s) / 48) *
      (1.5 * crease((down - 12 + 0.12 * x) / 10) + 1.1 * crease((down - 40 - 0.1 * x + wobble) / 12))
    const k = (y - knee) / s
    const bend =
      behind *
        (1.3 * crease((k - 8 + 0.16 * (x - 85) + wobble) / 9) +
          1.1 * crease((k - 34 - 0.1 * (x - 85)) / 10) +
          0.9 * crease((k + 26 + wobble) / 10)) +
      front * 0.7 * (crease((k + 12 + 0.2 * (x - 85) * sign) / 12) + crease((k - 40 + wobble) / 14))
    const stack =
      (fit.break / 6 + 0.35 * max(0, fit.length - 100)) *
      (0.8 * crease((above - 30 + 0.14 * (x - 85) * sign + wobble) / 9) +
        0.95 * crease((above - 62 - 0.12 * (x - 85) * sign) / 11) +
        0.6 * crease((above - 98 + wobble) / 13)) *
      smooth((above - 14) / 16)
    const drape =
      smooth(down / 160) *
      smooth((above - 30) / 90) *
      loose *
      (1.5 * sin(0.034 * y * 0.4 + x * 0.05 + sign) + 0.8 * sin(0.011 * y - 0.09 * x))
    return strength * (lap + under + bend + stack + drape)
  }
}

/** A line of the cloth on the hips and legs. */
export const line = (count: number, place: (t: number) => ClothPoint | null): ClothPoint[] => trace(count, place)
