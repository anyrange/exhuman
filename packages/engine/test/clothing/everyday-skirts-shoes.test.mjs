import assert from 'node:assert/strict'
import test from 'node:test'
import {FIT_RANGES, TYPE_FIT_RANGES} from '@exhuman/contracts'
import {addGarmentPreset} from '../../src/clothing/atelier.ts'
import {nightDesigns} from '../../src/clothing/night.ts'
import {coincident, hides, tucksInto} from '../../src/clothing/tuck.ts'
import {editRegion, normalizeWardrobe, packWardrobe} from '../../src/clothing/wardrobe.ts'
import {cut, piece, size, testWhole} from '../support/pieces.mjs'

testWhole('pleatedMidi', 'flareDress', 'lowSneakers', 'laceShoes', 'loafers', 'ankleBoots')

test('a skirt follows its settings', () => {
  assert.ok(size(cut('pleatedMidi', {length: 60})).low > size(cut('pleatedMidi')).low + 80)
  assert.ok(size(cut('flareDress', {flare: 90}), 700).wide > size(cut('flareDress', {flare: 10}), 700).wide + 40)
})

test('the ranges the commands offer are the ones garments keep to', () => {
  for (const [type, {ranges}] of Object.entries(nightDesigns)) {
    if (!ranges) continue
    const own = Object.keys(piece(type).regions.whole.fit).filter(key => ranges[key])
    assert.ok(own.length, type)
    for (const key of own) {
      const [low, high] = ranges[key]
      assert.deepEqual([...(TYPE_FIT_RANGES[type]?.[key] ?? FIT_RANGES[key])], [low, high], `${type} ${key}`)
    }
  }
  const state = {look: {}},
    item = addGarmentPreset(state, 'slimJeans')
  editRegion(item, 'whole', 'fit', 'hem', 9000)
  editRegion(item, 'whole', 'fit', 'kneeEase', -5)
  const {fit} = normalizeWardrobe(packWardrobe(state.wardrobe)).items[0].regions.whole
  assert.deepEqual([fit.hem, fit.kneeEase], [650, 10])
})

test('a shirt tucks into trousers and skirts until it is worn out', () => {
  for (const bottom of ['jeans', 'chinos', 'pleatedMidi']) {
    assert.ok(tucksInto(piece(bottom), piece('buttonShirt')))
    assert.ok(!tucksInto(piece(bottom), piece('buttonShirt', {tucked: false})))
    assert.ok(!tucksInto(piece(bottom), piece('ribSweater')))
  }
  assert.ok(hides('openShirt', 'crewTee') && hides('motoJacket', 'scoopTank') && hides('hoodie', 'chinos'))
  assert.ok(!hides('crewTee', 'openShirt'))
  assert.deepEqual(coincident([0, 0, 0, 1, 0, 0, 0, 0, 0]), [[0, 2]])
})
