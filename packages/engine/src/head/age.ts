import type {Vector3} from 'three'
import type {FaceShape} from '../types/head.ts'
import {within} from './ranges.ts'

// exhuman: an age in years. It is a layer: the face and skin values stay the person's own, and what age
// adds is worked out when the face is fitted (here) and shaded (skin/detail.ts).
export interface AgeSettings {
  /** 18..90 */
  years: number
  /** The strength of each part, 0..200 %. */
  lines: number
  texture: number
  tone: number
  shape: number
}
export const ageParts = ['lines', 'texture', 'tone', 'shape'] as const
export const ageRange = [18, 90] as const

const bounded = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback
/** Reads the stored layer; without one (or with a damaged one) the face has no age. */
export function ageOf(value: unknown): AgeSettings {
  const row = (value && typeof value === 'object' ? value : {}) as Partial<AgeSettings>
  const part = (k: (typeof ageParts)[number]) => bounded(row[k], 0, 200, 100)
  return {
    years: bounded(row.years, ageRange[0], ageRange[1], ageRange[0]),
    lines: part('lines'),
    texture: part('texture'),
    tone: part('tone'),
    shape: part('shape'),
  }
}
/** How far the face has aged: 0 up to 24 (the face as modelled), about 0.5 at 45, 0.9 at 60, 1.5 at 90. */
export const ageAmount = (years: number): number => (years <= 24 ? 0 : 1.5 * ((years - 24) / 66) ** 0.95)

const bell = (d: number, w: number) => Math.exp(-((d / w) ** 2))
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
const lobe = (x: number, y: number, z: number, at: number[]) =>
  Math.exp(-(((x - at[0]!) / at[3]!) ** 2) - ((y - at[1]!) / at[4]!) ** 2 - ((z - at[2]!) / at[5]!) ** 2)

/** The row value that stands for amount 1; it leaves room up to 100 for older faces. */
export const ageUnit = 60

/**
 * Displacements at amount 1 (about 67 years) on the resting template: x outward, y up from
 * 1.6 m, z forward, in millimetres. head/anatomy.ts applies them like its own fields. The folds
 * follow the same curves as the creases skin/detail.ts draws along them.
 */
export const ageFields: Record<string, (x: number, y: number, z: number, out: Vector3) => void> = {
  // The cheek hangs over a groove from the nose to the corner of the mouth.
  ageFold(x, y, z, out) {
    if (y > -20 || y < -84 || z < 80 || x < 12) return
    const t = Math.max(0, Math.min(1, (-28 - y) / 40))
    const d = (x - 19.5 - 15 * Math.sin(1.45 * t) * (0.86 + 0.14 * t)) * 0.84
    const ends = ease((-25 - y) / 11) * ease((y + 82) / 20)
    const over = 1.7 * bell(d - 6, 5.5) - 1.5 * bell(d + 0.4, 2.6)
    out.x += 0.35 * over * ends
    out.y -= 0.5 * bell(d - 6, 5.5) * ends
    out.z += over * ends
  },
  // Bag under the eye, with the hollow below it running down from the inner corner.
  ageBag(x, y, z, out) {
    if (y > 1 || y < -30 || x < 10 || x > 56 || z < 70) return
    const u = (x - 31) / 16
    const rim = -10.4 + 5.2 * u * u + 1.2 * u
    const ends = ease((x - 12) / 9) * ease((54 - x) / 13)
    const bag = 1.5 * bell(y - rim - 4.6, 3.4) * ease((-0.5 - y) / 3)
    const hollow = -1.5 * bell(y - rim + 1.6, 3.2)
    out.z += (bag + hollow) * ends
    out.y -= 0.5 * bell(y - rim - 4, 4) * ease((-0.5 - y) / 3) * ends
  },
  // The cheek flattens above and gathers along the jaw; the temples and the side of the cheek sink.
  ageSag(x, y, z, out) {
    const high = lobe(x, y, z, [42, -20, 104, 17, 13, 24])
    const low = lobe(x, y, z, [41, -62, 95, 15, 17, 26])
    const jowl = lobe(x, y, z, [40, -90, 84, 12, 12, 22])
    const notch = lobe(x, y, z, [23, -99, 100, 8, 11, 17])
    const temple = lobe(x, y, z, [64, 34, 66, 17, 28, 34])
    const side = lobe(x, y, z, [54, -44, 86, 13, 15, 24])
    out.x += 0.9 * low + 1.7 * jowl - 0.7 * notch - 2.6 * temple - 1.6 * side
    out.y += -1.2 * high - 1.6 * low - 2.7 * jowl + 0.6 * notch
    out.z += -1.7 * high + 1.1 * low + 0.9 * jowl - 1 * notch - 0.8 * temple - 0.9 * side
  },
  // Slack under the chin, a lower nose tip and mouth corners that turn down.
  ageDrop(x, y, z, out) {
    const chin = lobe(x, y, z, [0, -116, 72, 26, 11, 24])
    const tip = lobe(x, y, z, [0, -30, 137, 12, 9, 13])
    const corner = lobe(x, y, z, [27, -67, 110, 7, 6, 13])
    out.y += -3.6 * chin - 1.3 * tip - 1.1 * corner
    out.z -= 0.7 * corner
  },
}

// What age adds in the units of face.set, at amount 1.
const rows: Record<string, number> = {
  ...Object.fromEntries(Object.keys(ageFields).map(id => [id, ageUnit])),
  lidHood: 30,
  browPeakY: -14,
  browOuterY: -22,
}
const values: Record<string, number> = {upperLip: -22, lowerLip: -14, earSize: 10}
function added(own: Record<string, number> | undefined, add: Record<string, number>, amount: number) {
  const out = {...own}
  for (const [id, v] of Object.entries(add)) out[id] = within(id, (Number(own?.[id]) || 0) + v * amount)
  return out
}
/** The face settings with the age worked in, and without the layer itself. */
export function agedFace<S extends FaceShape>(settings: S): S {
  if (settings.age === undefined) return settings
  const {age, ...rest} = settings
  const {years, shape} = ageOf(age)
  const amount = ageAmount(years) * shape * 0.01
  if (!amount) return rest as unknown as S
  const sides = rest.anatomy as Partial<Record<'left' | 'right', Record<string, number>>> | undefined
  return {
    ...rest,
    values: added(rest.values as Record<string, number> | undefined, values, amount),
    anatomy: {...sides, left: added(sides?.left, rows, amount), right: added(sides?.right, rows, amount)},
  } as unknown as S
}
