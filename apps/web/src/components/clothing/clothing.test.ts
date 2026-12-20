import {assert, describe, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {rowsOf} from '~/components/inspector/catalog'
import {changedKeys} from '~/components/inspector/touched'
import * as FrameRenderer from '~/fake/FrameRenderer'
import {layerClient} from '~/fake/layer'
import {invoke} from '~/rpc/commands'
import {
  byCategory,
  categoryOf,
  changedItems,
  clothingValues,
  filterGarments,
  fitControls,
  fitNote,
  fitStatus,
  flatOf,
  garmentOf,
  regionColor,
  regionFabric,
  wornLook,
} from './clothing'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {GarmentPicture, pictureState} from './GarmentPicture'

const web = {client: 'web.test', session: 'hero'}
const layer = () => layerClient({latency: 0, sessions: [{name: 'hero', preset: 'asian'}]}, FrameRenderer.layerStub)
const readClothes = invoke('clothing.list', {regions: true}, web).pipe(Effect.map(result => result.output))
const readGarments = invoke('catalog.list', {kind: 'garments'}, web).pipe(
  Effect.map(result => rowsOf('garments', result.output) ?? []),
)
const readLooks = invoke('catalog.list', {kind: 'looks'}, web).pipe(
  Effect.map(result => rowsOf('looks', result.output) ?? []),
)

const garment = (id: string, type: string, slot: string | null, name = id, picture: string | null = null) => ({
  id,
  name,
  type,
  slot,
  accessory: slot === null && type === id,
  picture,
})

describe('garment catalog', () => {
  it('sorts garments into categories, with or without a slot', () => {
    assert.strictEqual(categoryOf(garment('parka', 'parka', 'coat')), 'Tops')
    assert.strictEqual(categoryOf(garment('plaid', 'skirt', null)), 'Bottoms')
    assert.strictEqual(categoryOf(garment('stud', 'stud', null)), 'Accessories')
    assert.strictEqual(categoryOf(garment('cape', 'cape', 'somethingNew')), 'Accessories')
  })

  it('draws a fitting flat for each kind of garment', () => {
    assert.strictEqual(flatOf(garment('tee', 'tee', 'top', 'Cotton T-shirt')), 'tee')
    assert.strictEqual(flatOf(garment('hoodie', 'hoodie', 'top')), 'longSleeve')
    assert.strictEqual(flatOf(garment('longTee', 'longTee', 'top', 'Long tee')), 'longSleeve')
    assert.strictEqual(flatOf(garment('plaid', 'skirt', null)), 'skirt')
    assert.strictEqual(flatOf(garment('run', 'run', 'bottom', 'Running shorts')), 'shorts')
    assert.strictEqual(flatOf(garment('chelsea', 'chelsea', 'feet', 'Chelsea boots')), 'boot')
    assert.strictEqual(flatOf(garment('signet', 'signet', null, 'Signet ring')), 'ring')
  })

  it.effect('searches within a category and keeps every garment reachable', () =>
    Effect.gen(function* () {
      const garments = yield* readGarments
      assert.strictEqual(byCategory(garments).flatMap(group => group.garments).length, garments.length)
      assert.deepStrictEqual(
        filterGarments(garments, ' BOOT ', 'All').map(({id}) => id),
        ['ankleBoots'],
      )
      assert.deepStrictEqual(filterGarments(garments, 'boot', 'Tops'), [])
    }).pipe(Effect.provide(layer())),
  )
})

describe('garment pictures', () => {
  const boots = '/thumbs/garments/boots.webp'
  const draw = (item: ReturnType<typeof garment>) =>
    renderToStaticMarkup(createElement(GarmentPicture, {garment: item}))

  it('takes the picture the daemon names for the garment a worn piece came from', () => {
    const catalog = [garment('boots', 'boots', 'feet', 'Lace-up boots', boots)]
    const worn = {preset: 'boots', type: 'boots', name: 'Lace-up boots'}
    assert.strictEqual(garmentOf(worn, catalog).picture, boots)
    const imported = {preset: null, type: 'custom', name: 'Imported coat'}
    assert.isNull(garmentOf(imported, catalog).picture)
  })

  it('counts a load or a failure only for the address it came from', () => {
    assert.strictEqual(pictureState(null, undefined), 'none')
    assert.strictEqual(pictureState(boots, undefined), 'loading')
    assert.strictEqual(pictureState(boots, {src: boots, loaded: true}), 'loaded')
    assert.strictEqual(pictureState(boots, {src: boots, loaded: false}), 'failed')
    assert.strictEqual(pictureState(boots, {src: '/thumbs/garments/cargo.webp', loaded: true}), 'loading')
  })

  it('shows the drawing under a hidden picture until it loads, and only the drawing without one', () => {
    const loading = draw(garment('boots', 'boots', 'feet', 'Lace-up boots', boots))
    assert.include(loading, '<svg')
    assert.match(loading, /<img[^>]*src="\/thumbs\/garments\/boots\.webp"/)
    assert.match(loading, /<img[^>]*alt=""/)
    assert.match(loading, /<img[^>]*class="[^"]*absolute inset-0[^"]*opacity-0/)
    const none = draw(garment('packRing', 'accessory', null))
    assert.include(none, '<svg')
    assert.notInclude(none, '<img')
  })
})

describe('fitControls', () => {
  it('takes ranges from the daemon, then known ones, then widens to the value', () => {
    const {sliders, switches} = fitControls(
      {ease: 12, inclination: 3, novelty: 140, autoSize: true, cut: 'slim'},
      {ease: [-40, 80]},
    )
    assert.deepStrictEqual(
      sliders.map(({key, label, min, max, neutral}) => [key, label, min, max, neutral]),
      [
        ['ease', 'Ease', -40, 80, 0],
        ['inclination', 'Band tilt', -15, 15, 0],
        ['novelty', 'Novelty', 0, 140, undefined],
      ],
    )
    assert.deepStrictEqual(switches, [{key: 'autoSize', label: 'Follow body size', value: true}])
  })

  it('steps finely over narrow ranges', () => {
    assert.strictEqual(fitControls({thickness: 1}, {thickness: [0.4, 3]}).sliders[0]?.step, 0.05)
  })
})

describe('fitStatus and fitNote', () => {
  it('relabels engine Fit unavailable and Companion as truthful Settling unavailable when visible', () => {
    assert.strictEqual(fitStatus({visible: true, fit: 'Fit unavailable'}, true), 'Settling unavailable')
    assert.strictEqual(fitStatus({visible: true, fit: 'Companion'}, true), 'Settling unavailable')
    assert.strictEqual(fitStatus({visible: true, fit: 'Settling unavailable'}, true), 'Settling unavailable')
    assert.strictEqual(
      fitNote(fitStatus({visible: true, fit: 'Fit unavailable'}, true)),
      'Cloth settling is unavailable here; using the authored fit.',
    )
  })

  it('hides stale rest-settling states when the garment or all clothing is hidden', () => {
    assert.isUndefined(fitStatus({visible: false, fit: 'Fit unavailable'}, true))
    assert.isUndefined(fitStatus({visible: false, fit: 'Companion'}, true))
    assert.isUndefined(fitStatus({visible: false, fit: 'Settling unavailable'}, true))
    assert.isUndefined(fitStatus({visible: false, fit: 'Waiting'}, true))
    assert.isUndefined(fitStatus({visible: false, fit: 'Settling…'}, true))
    assert.isUndefined(fitStatus({visible: true, fit: 'Settling unavailable'}, false))
    assert.isUndefined(fitNote(fitStatus({visible: false, fit: 'Fit unavailable'}, true)))
  })

  it('preserves active and explicit fit statuses without an unavailable note', () => {
    assert.strictEqual(fitStatus({visible: true, fit: 'Settled'}, true), 'Settled')
    assert.strictEqual(fitStatus({visible: true, fit: 'Pinned'}, true), 'Pinned')
    assert.strictEqual(fitStatus({visible: true, fit: 'Waiting'}, true), 'Waiting')
    assert.strictEqual(fitStatus({visible: true, fit: 'Settling…'}, true), 'Settling…')
    assert.strictEqual(fitStatus({visible: false, fit: 'Pinned'}, true), 'Pinned')
    assert.isUndefined(fitStatus({visible: true, fit: null}, true))
    assert.isUndefined(fitNote('Settled'))
    assert.isUndefined(fitNote('Pinned'))
    assert.isUndefined(fitNote(undefined))
  })
})

describe('worn garments', () => {
  it.effect('recognises the outfit being worn until a piece changes', () =>
    Effect.gen(function* () {
      const looks = yield* readLooks
      assert.isUndefined(wornLook((yield* readClothes).items, looks))
      yield* invoke('clothing.look', {look: 'evening'}, web)
      assert.strictEqual(wornLook((yield* readClothes).items, looks)?.id, 'evening')
      yield* invoke('clothing.remove', {garment: 'tights'}, web)
      assert.isUndefined(wornLook((yield* readClothes).items, looks))
      yield* invoke('clothing.remove', {garment: 'all'}, web)
      assert.isUndefined(wornLook([], [{id: 'bare', name: 'Bare', garments: [], picture: null}]))
    }).pipe(Effect.provide(layer())),
  )

  it.effect("reads each region's own color and fabric", () =>
    Effect.gen(function* () {
      const added = yield* invoke('clothing.add', {garment: 'fieldCoat'}, web)
      yield* invoke('clothing.dye', {garment: added.output.id, color: '#24503f', region: 'lining'}, web)
      const coat = (yield* readClothes).items.find(item => item.id === added.output.id)
      assert.isDefined(coat)
      assert.strictEqual(regionColor(coat, 'lining'), '#24503f')
      assert.strictEqual(regionFabric(coat, 'lining'), 'satin')
      assert.strictEqual(regionColor(coat, 'whole'), coat.color)
      assert.isNull(regionColor(coat, 'missing'))
      assert.strictEqual(garmentOf(coat, yield* readGarments).id, 'fieldCoat')
      assert.strictEqual(garmentOf(coat, []).name, 'Field coat')
    }).pipe(Effect.provide(layer())),
  )

  it.effect('names the garments another client touched', () =>
    Effect.gen(function* () {
      const before = yield* readClothes
      yield* invoke('clothing.dye', {garment: 'tee', color: '#8e2f3c'}, web)
      yield* invoke('clothing.remove', {garment: 'trackShorts'}, web)
      yield* invoke('clothing.visible', {garment: 'all', visible: false}, web)
      const after = yield* readClothes
      const keys = changedKeys(clothingValues(before), clothingValues(after))
      assert.deepStrictEqual(changedItems(keys, after.items), ['show clothing', 'Cotton tee', '1 removed'])
    }).pipe(Effect.provide(layer())),
  )
})
