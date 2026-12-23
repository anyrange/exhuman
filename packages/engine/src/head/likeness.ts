// What a person's face has beyond the reach of the sliders: a correction of every region of the head, in the
// same modes the sliders and presets move. Found from pictures (match/sculpt.ts), added after all of them.
import {Quaternion, Vector3} from 'three'
import type {HeadPatch, PatchState} from '../types/head.ts'
import type {Likeness} from '../types/state.ts'

/** Before the weights of a region: its move in mm, its turn in degrees, its growth. */
export const REGION = 7
/** What one step of a stored number means. */
const UNITS = [0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.0001] as const
const WEIGHT = 0.001
const LARGEST = 32767

type Regions = ReadonlyArray<Pick<HeadPatch, 'modes'>>

export const likenessSize = (patches: Regions): number => patches.reduce((sum, p) => sum + REGION + p.modes, 0)

/** Calls `each` with the unit of every number of a correction. */
function units(patches: Regions, each: (index: number, unit: number) => void) {
  let i = 0
  for (const {modes} of patches) {
    for (const unit of UNITS) each(i++, unit)
    for (let k = 0; k < modes; k++) each(i++, WEIGHT)
  }
}

export function packLikeness(values: ArrayLike<number>, patches: Regions): string {
  const bytes = new Uint8Array(2 * likenessSize(patches)),
    view = new DataView(bytes.buffer)
  units(patches, (i, unit) =>
    view.setInt16(2 * i, Math.max(-LARGEST, Math.min(LARGEST, Math.round((values[i] ?? 0) / unit))), true),
  )
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

export function unpackLikeness(data: string, patches: Regions): Float64Array {
  const text = atob(data),
    size = likenessSize(patches)
  if (text.length !== 2 * size) throw Error('The likeness of this face does not fit the head model.')
  const view = new DataView(Uint8Array.from(text, c => c.charCodeAt(0)).buffer),
    out = new Float64Array(size)
  units(patches, (i, unit) => {
    out[i] = view.getInt16(2 * i, true) * unit
  })
  return out
}

/** A project file may hold anything: throws unless this is a likeness that can be drawn. */
export function checkLikeness(value: unknown): asserts value is Likeness | undefined {
  if (value === undefined) return
  const own = value as Partial<Likeness> | null
  if (
    own?.version !== 1 ||
    typeof own.data !== 'string' ||
    own.data.length > 20_000 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(own.data) ||
    typeof own.strength !== 'number' ||
    !(own.strength >= 0 && own.strength <= 100) ||
    !Array.isArray(own.from) ||
    own.from.length > 8 ||
    own.from.some(f => typeof f?.picture !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256))
  )
    throw Error('Invalid likeness of a face.')
}

let last: {data: string; values: Float64Array} | undefined

/** Adds the correction to the solved regions, which it changes. */
export function applyLikeness(patches: Regions, state: PatchState[], likeness: Likeness | undefined): PatchState[] {
  if (!likeness?.strength) return state
  if (last?.data !== likeness.data) last = {data: likeness.data, values: unpackLikeness(likeness.data, patches)}
  return addLikeness(patches, state, last.values, likeness.strength / 100)
}

export function addLikeness(
  patches: Regions,
  state: PatchState[],
  values: ArrayLike<number>,
  amount = 1,
): PatchState[] {
  const axis = new Vector3(),
    turn = new Quaternion()
  let at = 0
  for (const [i, {modes}] of patches.entries()) {
    const region = state[i]!
    for (let k = 0; k < 3; k++) region.translation[k]! += amount * values[at + k]!
    axis.set(values[at + 3]!, values[at + 4]!, values[at + 5]!).multiplyScalar((amount * Math.PI) / 180)
    const angle = axis.length()
    if (angle > 0) region.quaternion.premultiply(turn.setFromAxisAngle(axis.divideScalar(angle), angle)).normalize()
    region.scale *= 1 + amount * values[at + 6]!
    for (let k = 0; k < modes; k++) region.weights[k]! += amount * values[at + REGION + k]!
    at += REGION + modes
  }
  return state
}
