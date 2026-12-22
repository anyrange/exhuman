import {assert, describe, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as FrameRenderer from '~/fake/FrameRenderer'
import {layerClient} from '~/fake/layer'
import {invoke} from '~/rpc/commands'
import {humanize} from '~/components/inspector/numbers'
import {changedKeys} from '~/components/inspector/touched'
import {
  changeLabels,
  groomGroups,
  groomSpec,
  hairValues,
  overriddenZones,
  styleGroups,
  styleName,
  zoneValue,
} from './hair'

const web = {client: 'web.test', session: 'hero'}
const layer = () => layerClient({latency: 0, sessions: [{name: 'hero', preset: 'asian'}]}, FrameRenderer.layerStub)
const readHair = invoke('hair.params', {}, web).pipe(Effect.map(result => result.output))

describe('hair mapping', () => {
  it('turns command keys into labels', () => {
    assert.strictEqual(humanize('UpperLength'), 'Upper length')
    assert.strictEqual(humanize('snake_case-key'), 'Snake case key')
    assert.strictEqual(groomSpec('part').label, 'Sweep')
    assert.deepStrictEqual(groomSpec('newThing'), {
      label: 'New thing',
      unit: '',
      step: 1,
      hybridOnly: false,
    })
  })

  it('groups controls the daemon adds later under Other instead of dropping them', () => {
    const control = {min: 0, max: 100, value: 1}
    assert.deepStrictEqual(
      groomGroups([
        {...control, key: 'curl', zoned: true},
        {...control, key: 'gloss', zoned: false},
        {...control, key: 'sparkle', zoned: false},
      ]).map(group => [group.name, group.controls.map(({key}) => key)]),
      [
        ['Shape', ['curl']],
        ['Finish', ['gloss']],
        ['Other', ['sparkle']],
      ],
    )
  })

  it('splits the library by where a style comes from and drops empty groups', () => {
    const silk = {id: 'silk', name: 'Silk', color: null, source: 'procedural'}
    assert.deepStrictEqual(
      styleGroups([silk]).map(group => group.title),
      ['Procedural cuts'],
    )
  })

  it.effect('reports the lash dye as a color, and drops a root color and a zone value again', () =>
    Effect.gen(function* () {
      assert.isNull((yield* readHair).lashes.dye)
      yield* invoke('lashes.set', {color: '#5b4a86'}, web)
      assert.strictEqual((yield* readHair).lashes.dye, '#5b4a86')
      yield* invoke('hair.color', {color: '#452b21', rootColor: '#14110f'}, web)
      assert.strictEqual((yield* readHair).rootColor, '#14110f')
      yield* invoke('hair.color', {color: '#452b21', rootLength: 60, accent: '#d9a860', streaks: 40}, web)
      const {rootLength, accent, streaks} = yield* readHair
      assert.deepStrictEqual({rootLength, accent, streaks}, {rootLength: 60, accent: '#d9a860', streaks: 40})
      yield* invoke('hair.color', {color: '#452b21', rootColor: 'none'}, web)
      assert.isNull((yield* readHair).rootColor)
      yield* invoke('hair.groom', {values: {curl: 60}, zone: 'back'}, web)
      yield* invoke('hair.groom', {clear: ['curl'], zone: 'back'}, web)
      assert.isNull((yield* readHair).zones?.back.curl)
    }).pipe(Effect.provide(layer())),
  )

  it.effect("shows a zone's own value over the whole head's", () =>
    Effect.gen(function* () {
      const before = yield* readHair
      assert.strictEqual(overriddenZones(before).size, 0)
      const whole = before.groom.find(entry => entry.key === 'curl')
      const start = whole?.value ?? Number.NaN
      yield* invoke('hair.groom', {values: {curl: start + 20}, zone: 'fringe'}, web)
      const after = yield* readHair
      const control = after.groom.find(entry => entry.key === 'curl')
      assert.isDefined(control)
      assert.deepStrictEqual(zoneValue(after, 'fringe', control), {
        value: start + 20,
        inherited: start,
        overridden: true,
      })
      assert.strictEqual(zoneValue(after, 'back', control).overridden, false)
      assert.deepStrictEqual([...overriddenZones(after)], ['fringe'])
      assert.deepStrictEqual(changeLabels(changedKeys(hairValues(before), hairValues(after))), ['fringe curl'])
    }).pipe(Effect.provide(layer())),
  )

  it.effect('describes a new style without listing the groom values that came with it', () =>
    Effect.gen(function* () {
      const before = yield* readHair
      yield* invoke('hair.set', {style: 'waves', color: '#5b4a86'}, web)
      const after = yield* readHair
      const labels = changeLabels(changedKeys(hairValues(before), hairValues(after)))
      assert.includeMembers([...labels], ['style', 'hair color'])
      assert.notInclude(labels, 'curl')
      yield* invoke('hair.set', {style: 'none'}, web)
      const bald = yield* readHair
      assert.strictEqual(styleName(bald), 'No hair')
      assert.isNull(bald.color)
      assert.deepStrictEqual(bald.groom, [])
    }).pipe(Effect.provide(layer())),
  )

  it.effect('names a beard by its style, then by the value that changed', () =>
    Effect.gen(function* () {
      const shaved = yield* readHair
      assert.strictEqual(shaved.beard?.style, 'none')
      yield* invoke('beard.set', {style: 'full'}, web)
      const full = yield* readHair
      assert.deepStrictEqual(changeLabels(changedKeys(hairValues(shaved), hairValues(full))), ['beard style'])
      yield* invoke('beard.set', {gray: 30, values: {cheeks: 40}}, web)
      yield* invoke('stubble.set', {amount: 25}, web)
      const grayed = yield* readHair
      assert.deepStrictEqual(changeLabels(changedKeys(hairValues(full), hairValues(grayed))), [
        'beard gray',
        'beard cheeks',
        'stubble',
      ])
    }).pipe(Effect.provide(layer())),
  )

  it.effect('names brow and lash edits', () =>
    Effect.gen(function* () {
      const before = yield* readHair
      yield* invoke('brows.set', {density: 91}, web)
      yield* invoke('lashes.set', {shape: 'LongCurl', values: {UpperLength: 0.9}}, web)
      const after = yield* readHair
      assert.deepStrictEqual(changeLabels(changedKeys(hairValues(before), hairValues(after))), [
        'brow density',
        'lash shape',
        'lash upper length',
      ])
    }).pipe(Effect.provide(layer())),
  )
})
