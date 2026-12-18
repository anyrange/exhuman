import {HAND_CONTROLS, HAND_PRESETS, POSE_JOINTS, type Vec3} from '@exhuman/contracts'
import {describe, expect, it} from 'vite-plus/test'
import type {ActivityEntry} from '~/state/eventLog'
import {FIGURES, figurePoints} from './figure'
import {digitValue, setKeys} from '~/components/digits/digits'
import {playbackOf} from './playback'
import {
  activePreset,
  adjustedJoints,
  changedNames,
  hasAdjustments,
  poseState,
  withAxis,
  ZERO,
  type PoseParams,
} from './state'

const digits = (values: Readonly<Record<string, readonly [left: number, right: number]>>) => ({
  controls: HAND_CONTROLS.map(control => {
    const [left, right] = values[control.key] ?? [0, 0]
    return {...control, step: 1, left, right}
  }),
  presets: [],
})

const joint = (id: string, rotation: Vec3, translation: Vec3) => ({
  id,
  label: id,
  side: null,
  common: true,
  rotation,
  translation,
})

const params: PoseParams = {
  pose: 'relaxed',
  amount: 80,
  correctives: true,
  offsets: false,
  joints: [joint('head', [0, 10, 0], [0, 1, 0]), joint('neck_01', ZERO, ZERO), joint('hand_l', ZERO, [2, 0, 0])],
  hands: digits({grip: [40, 0]}),
  feet: {controls: [], presets: []},
  clip: null,
}

const HAND_KEYS = HAND_CONTROLS.map(control => control.key)
const PRESETS = Object.entries(HAND_PRESETS).map(([id, values]) => ({id, values}))

describe('pose state', () => {
  it('keeps the joints that were adjusted', () => {
    const state = poseState(params)
    expect(adjustedJoints(state)).toEqual(['head', 'hand_l'])
    expect(state.angles).toEqual({head: [0, 10, 0]})
    expect(hasAdjustments(state)).toBe(true)
    expect(hasAdjustments(poseState({...params, joints: []}))).toBe(false)
    expect(hasAdjustments(poseState({...params, joints: [], offsets: true}))).toBe(true)
  })

  it('reads each hand by itself', () => {
    const {digits} = poseState(params)
    expect(digitValue(digits, 'left', 'grip')).toBe(40)
    expect(digitValue(digits, 'right', 'grip')).toBe(0)
    expect(setKeys(digits, 'both', HAND_KEYS)).toEqual(['grip'])
    expect(setKeys(digits, 'right', HAND_KEYS)).toEqual([])
  })

  it('recognises every hand preset from its values', () => {
    for (const [id, values] of Object.entries(HAND_PRESETS))
      expect(activePreset({left: {}, right: {}, ...values}, 'both', HAND_CONTROLS, PRESETS)).toBe(id)
    expect(activePreset({left: {}, right: {}}, 'both', HAND_CONTROLS, PRESETS)).toBe('neutral')
    expect(activePreset({left: {}, right: {}, grip: 1}, 'both', HAND_CONTROLS, PRESETS)).toBeUndefined()
  })

  it('changes one axis and keeps the others', () => {
    expect(withAxis([1, 2, 3], 1, 9)).toEqual([1, 9, 3])
  })
})

const entry = (seq: number, command: string, input: unknown, rest: Partial<ActivityEntry> = {}): ActivityEntry => ({
  seq,
  at: '2026-01-01T00:00:00.000Z',
  session: 'hero',
  command,
  client: 'cli',
  source: 'cli',
  readOnly: false,
  ok: true,
  ms: 1,
  input,
  error: undefined,
  changed: [],
  diff: [],
  revision: undefined,
  coalesce: undefined,
  repeats: 1,
  ...rest,
})

describe('the clip on show', () => {
  const clip = {id: 'Idle', time: 1.5, seconds: 8, playing: true}
  const play = entry(1, 'animation.play', {clip: 'Idle', time: 1.5, play: true})

  it('names who put it up, when this page saw it', () => {
    const edit = entry(2, 'body.set', {values: {waist: 70}})
    expect(playbackOf(clip, [edit, play], 'hero')).toEqual({...clip, by: {source: 'cli', client: 'cli'}})
    expect(playbackOf(clip, [play], 'other')).toEqual({...clip, by: undefined})
    expect(playbackOf(clip, [], 'hero')?.by).toBeUndefined()
  })

  it('is what the daemon says, not what the log suggests', () => {
    expect(playbackOf(null, [play], 'hero')).toBeUndefined()
  })
})

describe('names of outside changes', () => {
  it('names what changed in the words the panel uses', () => {
    expect(changedNames(['pose', 'angles.head', 'translations.head', 'digits.right.grip'])).toEqual([
      'the pose',
      POSE_JOINTS.find(({id}) => id === 'head')?.label,
      'Gesture grip',
    ])
    expect(changedNames(['digits.right'])).toEqual(['hands or feet'])
    expect(changedNames(['look.light'])).toEqual([])
  })
})

describe('pose figures', () => {
  it('keeps every figure inside its picture, standing on the ground', () => {
    for (const [id, figure] of Object.entries(FIGURES)) {
      const points = figurePoints(figure)
      const all = [points.head, points.neck, points.pelvis, ...points.arms.flat(), ...points.legs.flat()]
      for (const [x, y] of all) {
        expect(x, id).toBeGreaterThanOrEqual(-3)
        expect(x, id).toBeLessThanOrEqual(27)
        expect(y, id).toBeGreaterThanOrEqual(1)
        expect(y, id).toBeLessThanOrEqual(36.001)
      }
      expect(Math.max(...points.legs.map(([, , foot]) => foot[1])), id).toBeCloseTo(36)
    }
  })
})
