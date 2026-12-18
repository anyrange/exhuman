import {
  FOOT_CONTROLS,
  FOOT_PRESETS,
  HAND_CONTROLS,
  HAND_PRESETS,
  InvalidInput,
  POSE_JOINTS,
  type CommandInputDecoded,
  type CommandOutput,
  type DigitControl,
  type DigitParams,
  type DigitPresetValues,
  type Vec3,
} from '@exhuman/contracts'
import {FOOT_SHAPES, HAND_SHAPES, type ShapeControl} from '~/components/digits/shapes'
import {digitValue} from '~/components/digits/digits'
import {humanize} from '~/components/inspector/numbers'
import {FIGURES, type FigurePose} from '~/components/pose/figure'

export interface Digits {
  left: Record<string, number>
  right: Record<string, number>
  [key: string]: number | Record<string, number>
}

export type PoseState = {
  pose: string
  amount: number
  correctives: boolean
  angles: Record<string, Vec3>
  translations: Record<string, Vec3>
  poseOffsets: null
  digits: Digits
  playback: {clip: string; time: number; playing: boolean} | null
}

const POSES = {
  study: 'Studio',
  relaxed: 'Relaxed',
  a: 'A-pose',
  t: 'T-pose',
  contrapposto: 'Contrapposto',
  stride: 'Stride',
  squat: 'Squat',
  reach: 'Reach',
  asianReference: 'Petite · Reference',
  asianFitted: 'Petite · Fitted',
  kawaii: 'Kawaii',
}

const CLIPS = [
  {id: 'Idle', seconds: 8},
  {id: 'Sway', seconds: 3.2},
]

export const initialPose = (preset: string): PoseState => ({
  pose: preset === 'asian' ? 'asianFitted' : 'study',
  amount: 100,
  correctives: true,
  angles: {},
  translations: {},
  poseOffsets: null,
  digits: {left: {}, right: {}},
  playback: null,
})

const ids = (values: object) => Object.keys(values).map(id => ({id}))

export const poseCatalogs = {
  poses: Object.entries(POSES).map(([id, name]) => ({id, name})),
  clips: CLIPS,
  handPresets: ids(HAND_PRESETS),
  footPresets: ids(FOOT_PRESETS),
}

const invalid = (command: string, reason: string) =>
  new InvalidInput({
    reason,
    command,
    hint: 'Valid keys and ranges: `exh describe <command>`, `exh catalog.list <kind>`.',
  })

interface PoseCtx {
  readonly state: PoseState
}

const setDigits =
  (
    command: 'hands.set' | 'feet.set',
    area: 'hands' | 'feet',
    poses: ReadonlyArray<DigitControl>,
    shapes: ReadonlyArray<ShapeControl>,
    presets: Readonly<Record<string, DigitPresetValues>>,
  ) =>
  ({state}: PoseCtx, input: CommandInputDecoded<'hands.set'>) => {
    const controls: ReadonlyArray<DigitControl | ShapeControl> = input.kind === 'shape' ? shapes : poses
    let values: Record<string, number> = {...input.values}
    if (input.preset !== undefined) {
      const preset = presets[input.preset]
      if (preset === undefined) {
        throw invalid(command, `Unknown ${area} preset "${input.preset}". Valid: ${Object.keys(presets).join(', ')}`)
      }
      const neutral = Object.fromEntries(controls.map(control => [control.key, 0]))
      values = {...neutral, ...preset, ...values}
    }
    const entries = Object.entries(values).map(([key, value]) => {
      const control = controls.find(entry => entry.key.toLowerCase() === key.toLowerCase())
      if (control === undefined) throw invalid(command, `Unknown ${area} control "${key}".`)
      if (value < control.min || value > control.max) {
        throw invalid(
          command,
          `${control.label} (${control.key}) must be within ${control.min}–${control.max} ${control.unit}.`,
        )
      }
      return [control.key, value] as const
    })
    if (entries.length === 0) throw invalid(command, 'Give a --preset or key=value controls (see describe).')
    const {digits} = state
    for (const [key, value] of entries) {
      if (input.side === 'both') {
        delete digits.left[key]
        delete digits.right[key]
        if (value === 0) delete digits[key]
        else digits[key] = value
      } else digits[input.side][key] = value
    }
    const read = (side: 'left' | 'right', key: string) => {
      const shared = digits[key]
      return digits[side][key] ?? (typeof shared === 'number' ? shared : 0)
    }
    return {
      side: input.side,
      values: Object.fromEntries(entries.map(([key]) => [key, read(input.side === 'right' ? 'right' : 'left', key)])),
    }
  }

const ZERO: Vec3 = [0, 0, 0]

const write = (target: Record<string, Vec3>, joint: string, value: Vec3) => {
  if (value.some(axis => Math.abs(axis) > 1e-8)) target[joint] = value
  else delete target[joint]
}

const otherSide = (joint: string) =>
  joint.endsWith('_l') ? `${joint.slice(0, -2)}_r` : joint.endsWith('_r') ? `${joint.slice(0, -2)}_l` : undefined

const EXTRA_JOINTS = ['spine_01', 'spine_03', 'spine_05', 'neck_02']

const digitParams = (
  {digits}: PoseState,
  controls: ReadonlyArray<DigitControl>,
  presets: Readonly<Record<string, DigitPresetValues>>,
): DigitParams => ({
  controls: controls.map(control => ({
    ...control,
    step: 1,
    left: digitValue(digits, 'left', control.key),
    right: digitValue(digits, 'right', control.key),
  })),
  presets: Object.entries(presets).map(([id, values]) => ({id, label: humanize(id), values})),
})

const sideOf = (joint: string) => (joint.endsWith('_l') ? 'left' : joint.endsWith('_r') ? 'right' : null)

export const poseHandlers = {
  'pose.params': ({state}: PoseCtx): CommandOutput<'pose.params'> => {
    const labels = new Map(POSE_JOINTS.map(joint => [joint.id, joint.label]))
    const ids = new Set([...labels.keys(), ...Object.keys(state.angles), ...Object.keys(state.translations)])
    const {playback} = state
    return {
      pose: state.pose,
      amount: state.amount,
      correctives: state.correctives,
      offsets: false,
      joints: [...ids].map(id => {
        const [x, y, z] = state.translations[id] ?? ZERO
        return {
          id,
          label: labels.get(id) ?? id,
          side: sideOf(id),
          common: labels.has(id),
          rotation: state.angles[id] ?? ZERO,
          translation: [x * 100, y * 100, z * 100],
        }
      }),
      hands: digitParams(state, HAND_CONTROLS, HAND_PRESETS),
      feet: digitParams(state, FOOT_CONTROLS, FOOT_PRESETS),
      clip:
        playback === null
          ? null
          : {
              id: playback.clip,
              time: playback.time,
              seconds: CLIPS.find(({id}) => id === playback.clip)?.seconds ?? null,
              playing: playback.playing,
            },
    }
  },
  'pose.set': ({state}: PoseCtx, input: CommandInputDecoded<'pose.set'>) => {
    if (input.pose !== undefined) {
      if (!(input.pose in POSES)) {
        throw invalid('pose.set', `Unknown pose "${input.pose}". Valid: ${Object.keys(POSES).join(', ')}`)
      }
      state.pose = input.pose
      state.playback = null
    }
    if (input.amount !== undefined) state.amount = input.amount
    if (input.correctives !== undefined) state.correctives = input.correctives
    return {pose: state.pose, amount: state.amount, correctives: state.correctives}
  },
  'pose.joint': ({state}: PoseCtx, input: CommandInputDecoded<'pose.joint'>) => {
    const known = [...POSE_JOINTS.map(joint => joint.id), ...EXTRA_JOINTS]
    if (!known.includes(input.joint)) {
      throw invalid(
        'pose.joint',
        `Unknown joint "${input.joint}". Common: ${POSE_JOINTS.map(joint => joint.id).join(', ')}`,
      )
    }
    if (input.rotation === undefined && input.translation === undefined)
      throw invalid('pose.joint', 'Give --rotation and/or --translation.')
    if (input.rotation !== undefined) {
      write(state.angles, input.joint, input.rotation)
      const other = otherSide(input.joint)
      if (input.mirror && other !== undefined) write(state.angles, other, input.rotation)
    }
    if (input.translation !== undefined) {
      const [x, y, z] = input.translation
      write(state.translations, input.joint, [x / 100, y / 100, z / 100])
    }
    const [x, y, z] = state.translations[input.joint] ?? ZERO
    return {
      joint: input.joint,
      rotation: state.angles[input.joint] ?? ZERO,
      translation: [x * 100, y * 100, z * 100] as const,
    }
  },
  'pose.clear': ({state}: PoseCtx) => {
    state.angles = {}
    state.translations = {}
    return {cleared: true}
  },
  'hands.set': setDigits('hands.set', 'hands', HAND_CONTROLS, HAND_SHAPES, HAND_PRESETS),
  'feet.set': setDigits('feet.set', 'feet', FOOT_CONTROLS, FOOT_SHAPES, FOOT_PRESETS),
  'animation.play': ({state}: PoseCtx, input: CommandInputDecoded<'animation.play'>) => {
    const clip = CLIPS.find(entry => entry.id === input.clip)
    if (clip === undefined) {
      throw invalid('animation.play', `Unknown clip "${input.clip}". Valid: ${CLIPS.map(entry => entry.id).join(', ')}`)
    }
    state.playback = {
      clip: clip.id,
      time: Math.min(input.time, clip.seconds),
      playing: input.play,
    }
    return state.playback
  },
  'animation.stop': ({state}: PoseCtx) => {
    state.playback = null
    return {stopped: true}
  },
}

const REST: FigurePose = {
  arms: {left: {upper: 20, lower: 20}, right: {upper: 20, lower: 20}},
  legs: {left: {upper: 0, lower: 0}, right: {upper: 0, lower: 0}},
  lean: 0,
}

const blend = (from: number, to: number, amount: number) => from + (to - from) * amount

export const syntheticFigure = (state: PoseState): FigurePose => {
  const {playback} = state
  const swing = playback === null ? 0 : Math.sin(playback.time * 2) * 14
  const target = playback === null ? (FIGURES[state.pose] ?? REST) : REST
  const amount = playback === null ? state.amount / 100 : 1
  const roll = (joint: string) => (playback === null ? (state.angles[joint]?.[2] ?? 0) : 0)
  const arm = (side: 'left' | 'right') => {
    const suffix = side === 'left' ? '_l' : '_r'
    const raise = roll(`upperarm${suffix}`)
    const lift = side === 'left' ? swing : -swing
    return {
      upper: blend(20, target.arms[side].upper, amount) + raise + lift,
      lower: blend(20, target.arms[side].lower, amount) + raise + roll(`lowerarm${suffix}`) + lift,
    }
  }
  const leg = (side: 'left' | 'right') => ({
    upper: blend(0, target.legs[side].upper, amount),
    lower: blend(0, target.legs[side].lower, amount),
  })
  return {
    arms: {left: arm('left'), right: arm('right')},
    legs: {left: leg('left'), right: leg('right')},
    lean: roll('head'),
  }
}
