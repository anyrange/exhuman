// A skirt hung from the waist: a free grid of cloth that falls from the fullest part of the hips, flared
// with soft waves or folded into knife pleats. It follows the pelvis, and lower down the thighs.
import {Vector3} from 'three'
import type {NightBody, NightFrame} from '../../types/night-outerwear.ts'
import type {Panel, Shell, ShellNode} from '../shell.ts'
import {mix, smooth} from '../sand-finish.ts'
import {measureTrousers, profile} from './trouser-block.ts'

const {PI, abs, atan2, cos, max, min, round, sin} = Math

export type SkirtFit = {length: number; waistHeight: number; hipEase: number; flare: number; pleats: number}
/** Lowest, highest and starting value. At `length` 100 the hem lies at the knee; `flare` is in percent. */
export const skirtRanges: Readonly<Record<keyof SkirtFit, readonly [number, number, number]>> = {
  length: [45, 170, 100],
  waistHeight: [-90, 60, 0],
  hipEase: [0, 220, 40],
  flare: [0, 100, 30],
  pleats: [8, 48, 26],
}
export function skirtSettings(input: Readonly<Record<string, unknown>>, start: SkirtFit): SkirtFit {
  const out = {...start}
  for (const key of Object.keys(skirtRanges) as (keyof SkirtFit)[]) {
    const value = input[key],
      [low, high] = skirtRanges[key]
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = max(low, min(high, value))
  }
  return out
}

export interface SkirtDraft {
  /** Height of the upper edge above the floor, mm. */
  top: number
  /** Lower edge at 100 % length measured from the knee, mm above it. */
  knee: number
  length: number
  ease: number
  flare: number
  /** Knife pleats around the body, or soft waves. */
  pleats?: number
  waves?: {count: number; depth: number}
  /** How far the upper edge lies off the skin. */
  gap: number
  /** What it is sewn to. */
  joined: readonly ShellNode[]
}
export interface Skirt {
  cz: number
  hem: number
  s: number
  /** Whether a face belongs to the skirt. */
  has(face: number): boolean
  panel(face: number, region: string, folds?: string): Panel
  /** The edge of the hem, from node to node. */
  edge: number[]
}

/** One pleat: how far along its width each fold lies, and how far it stands out. */
const knife = [
  [0, -0.8],
  [0.22, 0.05],
  [0.5, 0.62],
  [0.78, 0.92],
  [0.94, 1],
  [0.995, 0.7],
  [0.72, -0.5],
  [0.62, -1],
] as const

export function hangSkirt(sheet: Shell, body: NightBody, frame: NightFrame, draft: SkirtDraft): Skirt {
  const m = measureTrousers(body, frame),
    s = m.scale,
    {top} = draft
  const cz = m.section(m.hip - 10 * s, false).z
  const hem = top - ((top - (m.knee + draft.knee * s)) * draft.length) / 100
  const long = top - hem,
    rows = max(12, round(long / 21))
  const slope = 0.004 + (draft.flare / 100) * 0.34
  const drafted = profile(
    Math.ceil(long / 12) + 2,
    12,
    36,
    (h, a) =>
      m.section(max(m.ankle, top - h), false).reach(0, cz, sin(a), cos(a)) +
      draft.gap +
      (draft.ease / (2 * PI)) * smooth(h / (130 * s)),
    () => -slope,
  )
  const pleats = draft.pleats ?? 0,
    cols = pleats ? pleats * knife.length : 132
  const place = new Map<ShellNode, [number, number]>()
  const first = sheet.faces.length / 3
  // Fabric from the middle of the back, taken at the hips so that the grain stays straight.
  const wide = [0]
  const angle = (i: number): {a: number; out: number} => {
    if (!pleats) return {a: (2 * PI * i) / cols - PI, out: 0}
    const k = Math.floor(i / knife.length),
      [along, out] = knife[i % knife.length]
    return {a: (2 * PI * (k + along)) / pleats - PI, out}
  }
  const hipDepth = min(long, 190 * s)
  for (let i = 1; i <= cols; i++) {
    const from = angle(i - 1),
      to = angle(i)
    wide.push(wide[i - 1] + abs(to.a - from.a) * drafted(hipDepth, abs(to.a)))
  }
  // The upper edge moves with the cloth it is sewn to.
  const near = (x: number, z: number) => {
    let best = draft.joined[0],
      least = Infinity
    for (const node of draft.joined) {
      const d = (node.p.x - x) ** 2 + (node.p.z - z) ** 2
      if (d < least) [best, least] = [node, d]
    }
    return best
  }
  const grid = sheet.weave(cols, rows, (u, v) => {
    const i = round(u * cols),
      h = v * long,
      {a, out} = angle(i)
    let r = drafted(h, min(PI, abs(a)))
    if (pleats) {
      // Pressed flat over the hips, the pleats open towards the hem, each a little differently.
      const k = Math.floor(i / knife.length),
        own = 1 + 0.28 * sin(2.4 * k + 1) * v
      r += out * own * (mix(1.7, 8.5, v ** 1.15) * smooth(h / 26)) + 3 - 8 * max(0, 1 - h / 21)
      r += 3.5 * v * v * sin(5 * a + 0.6 * sin(3 * a))
    } else if (draft.waves) {
      const {count, depth} = draft.waves
      r +=
        depth *
        smooth((h - 90 * s) / (long * 0.8)) *
        (0.75 * cos(count * a + 0.4 * sin(2 * a)) + 0.35 * cos((count + 3) * a + 1))
    }
    const p = new Vector3(sin(a) * r, top - h, cz + cos(a) * r).multiplyScalar(0.001)
    // A raised thigh lifts the front of the skirt, while the back hangs on.
    const front = smooth((cos(a) + 0.5) / 1.2),
      thigh = mix(0.62 * smooth((h - 90 * s) / (300 * s)), 0.96 * smooth((h - 50 * s) / (130 * s)), front),
      left = smooth((p.x * 1000 + 75) / 150)
    return {
      p,
      out: new Vector3(sin(a), 0, cos(a)),
      limb: 'trunk',
      joined: {weights: near(p.x, p.z).weights, share: 1 - smooth((h - 12) / (120 * s))},
      weights: {pelvis: 1 - thigh, thigh_l: thigh * left, thigh_r: thigh * (1 - left)},
    }
  })
  for (const row of grid)
    for (let i = 0; i < cols; i++) place.set(sheet.nodes[row[i]], [wide[i] * 0.001, sheet.nodes[row[i]].p.y])
  const last = sheet.faces.length / 3,
    total = wide[cols] * 0.001
  return {
    cz,
    hem,
    s,
    has: face => face >= first && face < last,
    panel(face, region, folds = region) {
      const i = Math.floor(((face - first) / 2) % cols),
        closing = i === cols - 1
      return {
        region: pleats && i % knife.length > 4 ? folds : region,
        key: closing ? 'skirt-end' : 'skirt',
        chart(node) {
          const [u, v] = place.get(node) ?? [atan2(node.p.x, node.p.z), node.p.y]
          return [closing && u < total / 2 ? u + total : u, v]
        },
      }
    },
    edge: grid[rows].slice(0, cols),
  }
}
