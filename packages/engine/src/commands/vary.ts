// character.vary: another person from the one on the stage, the same one for the same seed (after Humanoit's
// seeded variations, 96c8124). Related features move together: a wide face is wide at the temples and the jaw,
// and a heavier body has fuller cheeks. Circumferences are left to the body solver.
import {pinned} from '../app/fit-targets.ts'
import {rangeOf} from '../head/ranges.ts'
import {bodyHandlers} from './body.ts'
import {character, findControl, keyOf, matchControl, round} from './controls.ts'
import {faceHandlers} from './face.ts'
import type {CommandHandlers} from './handler.ts'

export interface VaryControl {
  readonly area: 'body' | 'face'
  readonly key: string
  readonly value: number
  readonly min: number
  readonly max: number
  /** Somebody set this measurement, so only an explicit range moves it. */
  readonly pinned?: boolean
}
export interface VaryOptions {
  readonly seed: number
  readonly strength: number
  readonly scope: 'both' | 'body' | 'face'
  /** Keys as in `VaryControl`. */
  readonly keep: readonly string[]
  readonly ranges: Readonly<Record<string, readonly [number, number]>>
}

/** How far each measurement goes at full strength, in its own units. */
const bodySpan = {height: 16, 'masculine-feminine': 0.8, muscularity: 1.8, fat: 2.4}
/** Draws rarely come near 1, so this is wide: at 38, as in Humanoit, every seed looks like a sister. */
const FACE_SPAN = 130

/** Even draws from 0 to 1 (mulberry32). Seeds in a row must not give people in a row, as a plain LCG would. */
function draws(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

/** New values for a seed. The draws come in a fixed order, so keeping one control does not change the others. */
export function variationPlan(
  controls: readonly VaryControl[],
  {seed, strength, scope, keep, ranges}: VaryOptions,
): {readonly body: Record<string, number>; readonly face: Record<string, number>} {
  const rand = draws(seed)
  const noise = () => rand() + rand() - 1
  const known = new Map(controls.map(c => [c.key, c])),
    held = new Set(keep)
  const wanted = (area: VaryControl['area']) => scope === 'both' || scope === area
  for (const [key, [low, high]] of Object.entries(ranges)) {
    const c = known.get(key)
    if (!c || !wanted(c.area) || held.has(key)) throw Error('The range of ' + key + ' conflicts with keep or scope.')
    if (low > high || low < c.min || high > c.max)
      throw Error('The range of ' + key + ' must ascend within ' + round(c.min) + '..' + round(c.max) + '.')
  }
  const out = {body: {} as Record<string, number>, face: {} as Record<string, number>}
  /** Returns the share of its span that the control really moved, -1 to 1. */
  const add = (key: string, factor: number, span: number): number => {
    const c = known.get(key)
    if (!c || !wanted(c.area) || held.has(key)) return 0
    const range = ranges[key]
    if (!range && c.pinned) return 0
    const [low, high] = range ?? [c.min, c.max]
    const start = Math.max(low, Math.min(high, c.value))
    const target = range ? low + ((high - low) * (factor + 1)) / 2 : start + span * factor
    const value = Math.max(low, Math.min(high, round(start + strength * (target - start), c.area === 'body' ? 2 : 0)))
    if (value === c.value) return 0
    out[c.area][key] = value
    return Math.max(-1, Math.min(1, (value - c.value) / (span * strength)))
  }

  const breadth = noise(),
    height = noise(),
    build = noise(),
    muscle = noise(),
    sex = noise()
  add('height', height, bodySpan.height)
  add('masculine-feminine', sex, bodySpan['masculine-feminine'])
  const muscled = add('muscularity', muscle, bodySpan.muscularity),
    fuller = add('fat', build, bodySpan.fat)
  // The face follows the body as far as that really changed, or its own draw when the body stays.
  const mass = scope === 'face' ? build : fuller,
    power = scope === 'face' ? muscle : muscled
  const length = noise(),
    nose = noise(),
    lip = noise(),
    arch = noise()
  /** Weighted draws, as spread out as a single one. */
  const mix = (...parts: [weight: number, draw: number][]) =>
    parts.reduce((sum, [w, v]) => sum + w * v, 0) / Math.hypot(...parts.map(([w]) => w))
  const shape = {
    faceWidth: mix([0.6, breadth], [0.4, mass]),
    temples: mix([0.65, breadth], [0.35, noise()]),
    forehead: mix([0.65, length], [0.35, noise()]),
    cheekVolume: mix([0.8, mass], [0.2, noise()]),
    cheekbone: mix([0.45, breadth], [0.55, noise()]),
    cheekHeight: noise(),
    jawWidth: mix([0.45, breadth], [0.35, power], [0.2, mass]),
    chinWidth: mix([0.6, breadth], [0.4, noise()]),
    chinLength: mix([0.6, length], [0.4, noise()]),
    browHeight: arch,
    browArch: mix([0.35, arch], [0.65, noise()]),
    eyeSize: noise(),
    eyeSpace: mix([0.55, breadth], [0.45, noise()]),
    eyeTilt: noise(),
    noseWidth: mix([0.4, breadth], [0.6, noise()]),
    noseLength: mix([0.5, length], [0.5, nose]),
    bridge: nose,
    noseDepth: mix([0.5, nose], [0.5, noise()]),
    mouthWidth: mix([0.55, breadth], [0.45, noise()]),
    upperLip: lip,
    lowerLip: mix([0.7, lip], [0.3, noise()]),
  }
  for (const [key, factor] of Object.entries(shape)) add(key, factor, FACE_SPAN)
  for (const key of Object.keys(ranges).sort())
    if (!Object.hasOwn(bodySpan, key) && !Object.hasOwn(shape, key)) add(key, noise(), 1)
  return out
}

export const varyHandlers = {
  'character.vary': async (h, input) => {
    const {ctx} = h
    const {body, model, head} = character(h)
    const fitted = model.creatorValues || model.values
    const controls: VaryControl[] = [
      ...body.controls
        .filter(c => !c.diagnostic)
        .map(c => ({
          area: 'body' as const,
          key: keyOf(c.label),
          value: ctx.s.targets[c.id] ?? fitted[c.id] ?? NaN,
          min: ctx.bounds[c.id]?.min ?? c.min,
          max: ctx.bounds[c.id]?.max ?? c.max,
          pinned: pinned(ctx.s, String(c.id)),
        })),
      ...head.controls.map(c => ({
        area: 'face' as const,
        key: c.id,
        value: ctx.s.head.values?.[c.id] ?? 0,
        min: rangeOf(c.id)[0],
        max: rangeOf(c.id)[1],
      })),
    ]
    const names = [...body.controls, ...head.controls]
    const known = (key: string) => {
      const shape = matchControl(head.controls, key)
      if (shape && !matchControl(body.controls, key)) return shape.id
      return keyOf(findControl(names, key, 'body or face control').label)
    }
    const keep = input.keep.map(known)
    const plan = variationPlan(controls, {
      ...input,
      keep,
      ranges: Object.fromEntries(Object.entries(input.ranges).map(([key, range]) => [known(key), range])),
    })
    const count = Object.keys(plan.body).length + Object.keys(plan.face).length
    if (!count) throw Error('Nothing may change. Raise strength, or give fewer keep and scope limits.')
    // A measurement drifts when its neighbours are solved, so the kept ones are pinned.
    const pin = keep.filter(key => controls.some(c => c.key === key && c.area === 'body'))
    if (Object.keys(plan.body).length) {
      const free = Object.keys(plan.body).filter(key => !controls.some(c => c.key === key && c.pinned))
      await bodyHandlers['body.set'](h, {values: plan.body, pin, force: false})
      // A seed picks these, not a person: they hold, but do not count as pinned for the next seed.
      await h.edit(s => {
        for (const c of body.controls) {
          const value = s.targets[c.id]
          if (value !== undefined && free.includes(keyOf(c.label))) s.fitTargets = {...s.fitTargets, [c.id]: value}
        }
      })
    }
    if (Object.keys(plan.face).length)
      await faceHandlers['face.set'](h, {values: plan.face, side: 'both', anatomy: false})
    return {seed: input.seed, ...plan}
  },
} satisfies CommandHandlers
