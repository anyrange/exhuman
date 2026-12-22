import {toes} from '../extremities/controls.ts'
import {createToeRelax} from '../extremities/relax.ts'
import {restProfile} from '../extremities/rest-profile.ts'
import {smooth} from '../math/mesh.ts'
import type {Vec3} from '../types/geometry.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {EditorState} from '../types/state-link.ts'
import type {DigitSide, Digits} from '../types/state.ts'
import type {AirToePose, DynamicsSource} from '../types/posing.ts'
import type {RelaxModel} from '../types/feet.ts'

const sides: ('left' | 'right')[] = ['left', 'right']
const keyed = (pose: ArrayLike<number> | undefined, id: number) => Math.abs(pose?.[id * 3 + 2] ?? 0) > 1e-6
const bendKeys = toes.flatMap(name => [name + 'Mtp', name + 'Ip', name + 'Dip'])

// Only transfer actual solver inputs, retaining zeros that override shared
// poses. Geometry already participates in the fitted body cache separately.
export function motionToeInputs(digits: Digits | null | undefined): Pick<Digits, 'left' | 'right'> | undefined {
  if (!sides.some(side => digits?.[side]?.relax?.enabled === true)) return
  const result: Pick<Digits, 'left' | 'right'> = {left: {}, right: {}}
  for (const side of sides) {
    const profile = restProfile(digits, side)
    if (!profile.enabled) continue
    const local = result[side]
    local.relax = profile
    for (const key of ['toeCurl', 'toeLift', ...bendKeys]) {
      const value = digits![side][key] ?? digits![key]
      if (Number.isFinite(value)) local[key] = value as number
    }
  }
  return result
}

// An airborne toe can still be part of a heel strike, toe-off or swing.
// Measure clearance of the entire sole and pitch relative to this foot's
// own rest frame. Absolute-time inputs keep a seek identical to playback.
export function airToes(
  body: Pick<EpicArchive, 'jointNames' | 'anchor' | 'triangles'>,
  model: Pick<EpicFrame, 'restJoints' | 'digits'> & RelaxModel,
  digits = model.digits,
): ((source: DynamicsSource, moving?: boolean) => DynamicsSource) | undefined {
  if (!sides.some(side => digits?.[side]?.relax?.enabled === true)) return
  const {jointNames, anchor} = body
  const feet = sides.map((side, index) => {
    const suffix = index ? '_r' : '_l'
    const joint = (name: string) => jointNames.indexOf(name + suffix)
    const sole: number[] = []
    for (let k = 1; k < anchor.length; k += 3) if (anchor[k] < 0.132 && anchor[k - 1] < 0 === !!index) sole.push(k)
    const ankle = joint('foot') * 3,
      ball = joint('ball') * 3
    const grade = (j: ArrayLike<number>) =>
      (j[ankle + 1] - j[ball + 1]) /
      Math.max(0.001, Math.hypot(j[ankle] - j[ball], j[ankle + 1] - j[ball + 1], j[ankle + 2] - j[ball + 2]))
    const neutral = grade(model.restJoints)
    const rays = toes.map(name => [joint(name + '_01'), joint(name + '_02')])
    return {side, sole, grade, neutral, rays}
  })
  let relax: ReturnType<typeof createToeRelax> | undefined
  return function apply(source: DynamicsSource, moving = false): DynamicsSource {
    if (source.seated || source.baked || source.airToes || source.stance != null) return source
    const gap = feet.map(({sole}) => {
      let y = Infinity
      for (const k of sole) y = Math.min(y, source.positions[k])
      return y
    })
    // A planted clip may still be waiting for the leg solver to register
    // its support plane. Don't curl both feet above a translated floor.
    const floor = source.planted ? Math.min(...gap) : 0
    const pose: AirToePose = {}
    let frame = source
    for (const [i, {side, rays, grade, neutral}] of feet.entries()) {
      if (i === 1 && source.rightToe) continue
      const profile = restProfile(digits, side)
      if (!profile.enabled) continue
      const clear = smooth(0.012, 0.058, gap[i] - floor)
      if (!clear) continue
      // Keep a level or toe-up passing foot nearly open. A downward
      // pointing toe with room beneath it can approach its full rest pose.
      const release = moving ? 0.28 + 0.72 * smooth(0.025, 0.18, grade(source.joints) - neutral) : 1
      const amount = clear * release
      const value = (k: string) => digits![side]?.[k] ?? digits![k]
      if (value('toeCurl') || value('toeLift')) continue
      for (const [d, [base, tip]] of rays.entries()) {
        const named = ['Mtp', 'Ip', 'Dip'].some(key => Number.isFinite(value(toes[d] + key)))
        if (named || keyed(source.poseEuler, base) || keyed(source.poseEuler, tip)) profile.curl[d] = 0
      }
      if (!profile.curl.some(Boolean)) continue
      relax ??= createToeRelax(body, model)
      pose[side] = {}
      frame = relax(frame, side, amount, profile, pose[side])
    }
    // A stable marker keeps the stocking toe envelope bound while the foot
    // passes through contact, and keeps Dynamics from adding the pose twice.
    return {...frame, airToes: true, airToePose: pose}
  }
}

// Keep stores native rotations as local channels. Re-entering them through
// gesture sliders would reapply their automatic spread correction. Only the
// virtual end hinge has to travel through editable surface controls.
export function keepAirToes(project: EditorState, pose: AirToePose): void {
  for (const side in pose) {
    const suffix = side === 'left' ? '_l' : '_r'
    for (const toe of toes) {
      const values = pose[side]
      for (const [joint, deg] of [
        ['_01', values[toe + 'Mtp']],
        ['_02', -values[toe + 'Ip']],
      ] as [string, number][]) {
        if (!deg) continue
        const angles = (project.angles[toe + joint + suffix] ??= [0, 0, 0]) as Vec3
        angles[2] += deg
      }
      const dip = values[toe + 'Dip']
      if (dip) (project.digits[side] as DigitSide)[toe + 'Dip'] = dip
    }
  }
}
