import {assert, describe, it} from '@effect/vitest'
import type {CommandInput, KnownCommandName} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {faceControls, resetFace} from '~/components/face/model'
import {foundationColor} from '~/components/look/foundation'
import {lookControls} from '~/components/look/model'
import {commandOf, invoke, invokeAny} from '~/rpc/commands'
import * as FrameRenderer from './FrameRenderer'
import {layerClient} from './layer'

const layer = () => layerClient({latency: 0, sessions: [{name: 'hero', preset: 'asian'}]}, FrameRenderer.layerStub)
const web = {client: 'web.test', session: 'hero'}
const run = <N extends KnownCommandName>(name: N, input: CommandInput<N>) => invoke(name, input, web)

const faceNow = run('face.params', {}).pipe(Effect.map(({output}) => faceControls(output)))
const setNow = faceNow.pipe(
  Effect.map(controls =>
    controls
      .filter(control => control.left !== 0 || control.right !== 0)
      .map(control => `${control.id} ${control.left} ${control.right}`),
  ),
)
const foundation = run('look.params', {}).pipe(Effect.map(({output}) => output.makeup?.layers.Foundation))

describe('fake face commands', () => {
  it.effect('reports a catalog the size of a real one', () =>
    Effect.gen(function* () {
      const controls = yield* faceNow
      const count = (kind: string) => controls.filter(control => control.kind === kind).length
      assert.deepStrictEqual([count('shape'), count('anatomy'), count('expression')], [35, 173, 33])
      assert.strictEqual(new Set(controls.map(control => control.id)).size, controls.length)
    }).pipe(Effect.provide(layer())),
  )

  it.effect('filters by section and group', () =>
    Effect.gen(function* () {
      const {output} = yield* run('face.params', {section: 'anatomy', group: 'lips'})
      assert.deepStrictEqual(Object.keys(output), ['anatomy'])
      assert.deepStrictEqual(Object.keys(output.anatomy ?? {}), ['Lips'])
    }).pipe(Effect.provide(layer())),
  )

  it.effect('edits one side, both sides and expressions, and resets them as one step', () =>
    Effect.gen(function* () {
      yield* run('face.set', {values: {'Nose length': 20}})
      yield* run('face.set', {values: {lipsUpperLipRoll: 30}, anatomy: true, side: 'left'})
      yield* run('face.expression', {preset: 'smile', gaze: [0.2, -0.1]})
      assert.deepStrictEqual(yield* setNow, [
        'shape:noseLength 20 20',
        'anatomy:lipsUpperLipRoll 30 0',
        'expression:raiseCheeks 0.2 0.2',
        'expression:lookX 0.2 0.2',
        'expression:lookY -0.1 -0.1',
        'expression:smile 0.7 0.7',
      ])
      const reset = resetFace(yield* faceNow)
      if (reset === undefined) return assert.fail('nothing to reset')
      yield* invokeAny(commandOf(reset.name), reset.input, web)
      assert.deepStrictEqual(yield* setNow, [])
      yield* run('undo', {})
      assert.strictEqual((yield* setNow).length, 6)
    }).pipe(Effect.provide(layer())),
  )

  it.effect('rejects unknown names and empty expression edits', () =>
    Effect.gen(function* () {
      const unknown = yield* run('face.set', {values: {tail: 1}}).pipe(Effect.flip)
      assert.strictEqual(unknown._tag, 'InvalidInput')
      const empty = yield* run('face.expression', {}).pipe(Effect.flip)
      assert.strictEqual(empty._tag, 'InvalidInput')
    }).pipe(Effect.provide(layer())),
  )
})

describe('fake look commands', () => {
  it.effect('changes tone, finish and single controls', () =>
    Effect.gen(function* () {
      yield* run('skin.set', {tone: 2, finish: 'Dewy', values: {skinWarmth: 12}})
      const {output} = yield* run('look.params', {})
      const values = new Map(lookControls(output).map(control => [control.id, control.value]))
      assert.strictEqual(values.get('skin:tone'), output.skin?.tones[2])
      assert.strictEqual(values.get('skin:skinOil'), 55)
      assert.strictEqual(values.get('skin:skinWarmth'), 12)
      assert.strictEqual(output.skin?.finish, 'Dewy')
    }).pipe(Effect.provide(layer())),
  )

  it.effect('reports a surface whose package is missing as unavailable and changes nothing', () =>
    Effect.gen(function* () {
      const error = yield* run('skin.set', {library: 'sample-b'}).pipe(Effect.flip)
      assert.strictEqual(error._tag, 'FeatureUnavailable')
      const {output} = yield* run('look.params', {})
      assert.strictEqual(output.skin?.library, 'procedural')
    }).pipe(Effect.provide(layer())),
  )

  it.effect('switches between eye presets and procedural eyes', () =>
    Effect.gen(function* () {
      yield* run('eyes.preset', {index: 4})
      assert.strictEqual((yield* run('look.params', {})).output.eyes?.source, 'creator')
      assert.deepStrictEqual((yield* run('look.params', {})).output.eyes?.preset, {left: 4, right: 4})
      yield* run('eyes.set', {values: {eyePupil: 60}, side: 'right'})
      const {eyes} = (yield* run('look.params', {})).output
      assert.strictEqual(eyes?.source, 'studio')
      assert.deepStrictEqual([eyes?.sides.left.eyePupil, eyes?.sides.right.eyePupil], [40, 60])
    }).pipe(Effect.provide(layer())),
  )

  it.effect('derives the foundation color from shade and tone until it is set by hand', () =>
    Effect.gen(function* () {
      yield* run('makeup.set', {layer: 'Foundation', values: {PresetIndex: 10}})
      yield* run('skin.set', {tone: '#653b29'})
      assert.strictEqual((yield* foundation)?.Color, foundationColor('#653b29', 10))
      yield* run('makeup.set', {layer: 'Foundation', values: {Color: '#aa7755'}})
      assert.strictEqual((yield* foundation)?.Color, '#aa7755')
      yield* run('makeup.set', {layer: 'Foundation', values: {PresetIndex: 10}})
      assert.strictEqual((yield* foundation)?.Color, foundationColor('#653b29', 10))
    }).pipe(Effect.provide(layer())),
  )

  it.effect('rejects makeup the engine would not accept', () =>
    Effect.gen(function* () {
      for (const values of [{Glitter: 1}, {Type: 'Neon'}, {Opacity: 4}, {Opacity: 'high'}]) {
        const error = yield* run('makeup.set', {layer: 'Lips', values}).pipe(Effect.flip)
        assert.strictEqual(error._tag, 'InvalidInput')
      }
    }).pipe(Effect.provide(layer())),
  )
})
