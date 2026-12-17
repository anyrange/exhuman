import {
  FOOT_CONTROLS,
  HAND_CONTROLS,
  POSE_JOINTS,
  type CommandOutput,
  type DigitParams,
  type DigitPreset,
  type DigitState,
  type Side,
  type Vec3,
} from '@exhuman/contracts'
import {digitValue, digitValues, sidesOf, type Digits} from '~/components/digits/digits'
import type {Values} from '~/components/inspector/touched'

export type PoseParams = CommandOutput<'pose.params'>

/** `pose.params` as the panels use it: only what was adjusted, by joint name. */
export interface PoseState extends Pick<PoseParams, 'pose' | 'amount' | 'correctives' | 'offsets' | 'hands' | 'feet'> {
  /** Degrees */
  readonly angles: Readonly<Record<string, Vec3>>
  /** Centimetres */
  readonly translations: Readonly<Record<string, Vec3>>
  readonly digits: Digits
}

const moved = (vector: Vec3) => vector.some(value => value !== 0)

const side = (name: 'left' | 'right', ...areas: ReadonlyArray<DigitParams>) =>
  Object.fromEntries(areas.flatMap(area => area.controls.map(control => [control.key, control[name]] as const)))

export const poseState = ({joints, clip: _, ...params}: PoseParams): PoseState => ({
  ...params,
  angles: Object.fromEntries(joints.flatMap(({id, rotation}) => (moved(rotation) ? [[id, rotation] as const] : []))),
  translations: Object.fromEntries(
    joints.flatMap(({id, translation}) => (moved(translation) ? [[id, translation] as const] : [])),
  ),
  digits: {left: side('left', params.hands, params.feet), right: side('right', params.hands, params.feet)},
})

export const ZERO: Vec3 = [0, 0, 0]

export const matchesPreset = (
  digits: Digits,
  side: Side,
  controls: ReadonlyArray<Pick<DigitState, 'key'>>,
  preset: DigitPreset['values'],
) =>
  sidesOf(side).every(entry =>
    controls.every(({key}) => Math.abs(digitValue(digits, entry, key) - (preset[key] ?? 0)) < 0.005),
  )

export const NEUTRAL = 'neutral'

export const activePreset = (
  digits: Digits,
  side: Side,
  controls: ReadonlyArray<Pick<DigitState, 'key'>>,
  presets: ReadonlyArray<Pick<DigitPreset, 'id' | 'values'>>,
) =>
  matchesPreset(digits, side, controls, {})
    ? NEUTRAL
    : presets.find(preset => matchesPreset(digits, side, controls, preset.values))?.id

export const adjustedJoints = (state: Pick<PoseState, 'angles' | 'translations'>) => [
  ...new Set([...Object.keys(state.angles), ...Object.keys(state.translations)]),
]

export const hasAdjustments = (state: PoseState) => adjustedJoints(state).length > 0 || state.offsets

export const withAxis = (vector: Vec3, axis: 0 | 1 | 2, value: number): Vec3 => [
  axis === 0 ? value : vector[0],
  axis === 1 ? value : vector[1],
  axis === 2 ? value : vector[2],
]

export const sideJoint = (joint: string) => (joint.endsWith('_l') ? 'left' : joint.endsWith('_r') ? 'right' : undefined)

export const jointLabel = (id: string) => POSE_JOINTS.find(joint => joint.id === id)?.label ?? id

const DIGITS = [...HAND_CONTROLS, ...FOOT_CONTROLS]
const DIGIT_KEYS = DIGITS.map(control => control.key)

const vectors = (area: string, values: Readonly<Record<string, Vec3>>) =>
  Object.entries(values).map(([joint, vector]) => [`${area}.${joint}`, vector.join(' ')] as const)

// Keyed by state path, so `changedNames` reads these and an event's paths alike.
export const poseValues = (state: PoseState): Values => ({
  pose: state.pose,
  amount: state.amount,
  correctives: state.correctives,
  ...Object.fromEntries(vectors('angles', state.angles)),
  ...Object.fromEntries(vectors('translations', state.translations)),
  ...digitValues(state.digits, DIGIT_KEYS),
})

export const changedNames = (changed: ReadonlyArray<string>) => {
  const names = changed.flatMap(path => {
    const [top = '', second, third] = path.split('.')
    switch (top) {
      case 'pose':
        return ['the pose']
      case 'amount':
        return ['Strength']
      case 'correctives':
        return ['Corrective shapes']
      case 'angles':
      case 'translations':
        return [second === undefined ? 'joints' : jointLabel(second)]
      case 'digits': {
        const key = second === 'left' || second === 'right' ? third : second
        const control = DIGITS.find(entry => entry.key === key)
        if (control === undefined) return []
        return [`${control.group} ${control.label.toLowerCase()}`]
      }
      default:
        return []
    }
  })
  return names.length === 0 && changed.some(path => path.startsWith('digits')) ? ['hands or feet'] : [...new Set(names)]
}
