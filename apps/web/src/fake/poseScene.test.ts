import {assert, describe, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {digitValue} from '~/components/digits/digits'
import {activePreset, poseState} from '~/components/pose/state'
import {HAND_CONTROLS, HAND_PRESETS} from '@exhuman/contracts'
import {glbLine} from '~/shell/exportForm'
import {invoke} from '~/rpc/commands'
import * as FrameRenderer from './FrameRenderer'
import {layerClient} from './layer'

const layer = () => layerClient({latency: 0, sessions: [{name: 'hero', preset: 'asian'}]}, FrameRenderer.layerStub)

const PRESETS = Object.entries(HAND_PRESETS).map(([id, values]) => ({id, values}))

const web = {client: 'web.test', session: 'hero'}

const readPose = Effect.gen(function* () {
  return poseState((yield* invoke('pose.params', {}, web)).output)
})

describe('fake pose, scene and export commands', () => {
  it.effect('shows a pose edit in the state the Pose section reads', () =>
    Effect.gen(function* () {
      const set = yield* invoke('pose.set', {pose: 'stride', amount: 60}, web)
      assert.deepStrictEqual(set.output, {pose: 'stride', amount: 60, correctives: true})
      assert.deepStrictEqual(set.change?.changed, ['amount', 'pose'])
      const state = yield* readPose
      assert.strictEqual(state.pose, 'stride')
      assert.strictEqual(state.amount, 60)
    }).pipe(Effect.provide(layer())),
  )

  it.effect('stores joint offsets and mirrors only the rotation', () =>
    Effect.gen(function* () {
      const set = yield* invoke(
        'pose.joint',
        {joint: 'hand_l', rotation: [10, 0, 5], translation: [2, 0, 0], mirror: true},
        web,
      )
      assert.deepStrictEqual(set.output.translation, [2, 0, 0])
      const state = yield* readPose
      assert.deepStrictEqual(state.angles, {hand_l: [10, 0, 5], hand_r: [10, 0, 5]})
      assert.deepStrictEqual(state.translations, {hand_l: [2, 0, 0]})
      yield* invoke('pose.clear', {}, web)
      assert.deepStrictEqual((yield* readPose).angles, {})
    }).pipe(Effect.provide(layer())),
  )

  it.effect('gives one hand a preset, then lets both hands overrule it', () =>
    Effect.gen(function* () {
      yield* invoke('hands.set', {preset: 'fist', side: 'right'}, web)
      const split = (yield* readPose).digits
      assert.strictEqual(activePreset(split, 'right', HAND_CONTROLS, PRESETS), 'fist')
      assert.strictEqual(activePreset(split, 'left', HAND_CONTROLS, PRESETS), 'neutral')
      assert.isUndefined(activePreset(split, 'both', HAND_CONTROLS, PRESETS))
      yield* invoke('hands.set', {values: {grip: 35}}, web)
      const shared = (yield* readPose).digits
      assert.strictEqual(digitValue(shared, 'left', 'grip'), 35)
      assert.strictEqual(digitValue(shared, 'right', 'grip'), 35)
    }).pipe(Effect.provide(layer())),
  )

  it.effect('rejects unknown names and values out of range', () =>
    Effect.gen(function* () {
      const errors = yield* Effect.all([
        Effect.flip(invoke('pose.set', {pose: 'cartwheel'}, web)),
        Effect.flip(invoke('pose.joint', {joint: 'tail_01', rotation: [0, 0, 0]}, web)),
        Effect.flip(invoke('hands.set', {values: {grip: 500}}, web)),
        Effect.flip(invoke('scene.light', {values: {exposure: 9}}, web)),
        Effect.flip(invoke('scene.backdrop', {color: 'bluish'}, web)),
        Effect.flip(invoke('animation.play', {clip: 'Moonwalk'}, web)),
      ])
      assert.deepStrictEqual(
        errors.map(error => error._tag),
        errors.map(() => 'InvalidInput'),
      )
    }).pipe(Effect.provide(layer())),
  )

  it.effect('plays a clip without a revision, clamped to its length', () =>
    Effect.gen(function* () {
      const play = yield* invoke('animation.play', {clip: 'Sway', time: 60}, web)
      assert.deepStrictEqual(play.output, {clip: 'Sway', time: 3.2, playing: false})
      assert.isUndefined(play.change)
      assert.deepStrictEqual((yield* invoke('pose.params', {}, web)).output.clip, {
        id: 'Sway',
        time: 3.2,
        seconds: 3.2,
        playing: false,
      })
      assert.isTrue((yield* invoke('animation.stop', {}, web)).output.stopped)
      assert.isNull((yield* invoke('pose.params', {}, web)).output.clip)
    }).pipe(Effect.provide(layer())),
  )

  it.effect('reports lights, ground shadow and backdrop the way they were set', () =>
    Effect.gen(function* () {
      const before = (yield* invoke('scene.params', {}, web)).output
      assert.strictEqual(before.floor, null)
      assert.strictEqual(before.backdrop, null)
      yield* invoke('scene.light', {mood: 'sand', values: {keyWarmth: 40}, floor: false}, web)
      yield* invoke('scene.backdrop', {color: '#203040'}, web)
      const after = (yield* invoke('scene.params', {}, web)).output
      assert.strictEqual(after.mood, 'sand')
      assert.strictEqual(after.floor, false)
      assert.strictEqual(after.backdrop, '#203040')
      assert.strictEqual(after.controls.find(({key}) => key === 'keyWarmth')?.value, 40)
      assert.deepStrictEqual(after.drawn, {style: 'realistic', lines: 50, shadow: 100})
      yield* invoke('scene.style', {style: 'toon', lines: 80}, web)
      const {drawn} = (yield* invoke('scene.params', {}, web)).output
      assert.deepStrictEqual(drawn, {style: 'toon', lines: 80, shadow: 100})
      yield* invoke('scene.backdrop', {color: 'none'}, web)
      assert.strictEqual((yield* invoke('scene.params', {}, web)).output.backdrop, null)
    }).pipe(Effect.provide(layer())),
  )

  it.effect('exports with notices, without them for measurements, and not an animation', () =>
    Effect.gen(function* () {
      const glb = (yield* invoke('export', {format: 'glb', resolution: 1024}, web)).output
      assert.isAbove(glb.notices.length, 0)
      assert.strictEqual(glbLine(glb.glb), '3 meshes, 2 skins, 24 joints, 5 materials')
      const csv = (yield* invoke('export', {format: 'csv'}, web)).output
      assert.deepStrictEqual(csv.notices, [])
      const refused = yield* Effect.flip(invoke('export', {format: 'animation'}, web))
      assert.strictEqual(refused._tag, 'FeatureUnavailable')
    }).pipe(Effect.provide(layer())),
  )
})
