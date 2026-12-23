import assert from 'node:assert/strict'
import test from 'node:test'
import {FIT_RANGES, TYPE_FIT_RANGES} from '@exhuman/contracts'
import {addGarmentPreset} from '../../src/clothing/atelier.ts'
import {nightDesigns} from '../../src/clothing/night.ts'
import {cutPanels} from '../../src/clothing/stretch-fit.ts'
import {coincident, hides, meetsShoe, tucksInto} from '../../src/clothing/tuck.ts'
import {editRegion, normalizeWardrobe, packWardrobe} from '../../src/clothing/wardrobe.ts'
import {dressForm} from '../support/form.mjs'
import {cut, piece, size, testWhole} from '../support/pieces.mjs'

testWhole('pleatedMidi', 'flareDress', 'satinSlip', 'lowSneakers', 'laceShoes', 'loafers', 'ankleBoots', 'combatBoots')

test('a skirt follows its settings', () => {
  assert.ok(size(cut('pleatedMidi', {length: 60})).low > size(cut('pleatedMidi')).low + 80)
  assert.ok(size(cut('flareDress', {flare: 90}), 700).wide > size(cut('flareDress', {flare: 10}), 700).wide + 40)
  assert.ok(size(cut('satinSlip', {length: 60})).low > size(cut('satinSlip')).low + 300)
})

test('a satin slip has no waist seam and no gathers', () => {
  const {groups} = cut('satinSlip')
  assert.deepEqual([...new Set(groups.map(({name}) => name))].sort(), ['straps', 'whole'])
  // The front falls smoothly: from one height to the next the outline never steps.
  const {positions: p} = cut('satinSlip'),
    front = new Map()
  for (let i = 0; i < p.length; i += 3) {
    const y = Math.round(p[i + 1] * 100)
    if (y > 90 && y < 118) front.set(y, Math.max(front.get(y) ?? -Infinity, p[i + 2] * 1000))
  }
  for (const [y, z] of front) if (front.has(y + 1)) assert.ok(Math.abs(front.get(y + 1) - z) < 9, `step at ${y} cm`)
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

test('narrow legs go into a boot, and other trousers fall over the shoe', () => {
  const slim = piece('jeans', {hem: 262, kneeEase: 14})
  assert.ok(meetsShoe(piece('boots'), slim) && !meetsShoe(slim, piece('boots')))
  assert.ok(meetsShoe(piece('combatBoots'), slim) && !meetsShoe(slim, piece('combatBoots')))
  assert.ok(meetsShoe(piece('jeans'), piece('boots')) && !meetsShoe(piece('boots'), piece('jeans')))
  assert.ok(meetsShoe(slim, piece('canvasLow')) && !meetsShoe(piece('canvasLow'), slim))
  assert.ok(!meetsShoe(piece('trousers'), piece('boots')))
})

test('dyeing a whole garment leaves its thread, buttons and rubber alone', () => {
  const state = {look: {}},
    jeans = addGarmentPreset(state, 'jeans'),
    thread = jeans.regions.stitches.material.color
  editRegion(jeans, 'whole', 'material', 'color', '#112233')
  assert.equal(jeans.regions.whole.material.color, '#112233')
  assert.equal(jeans.regions.stitches.material.color, thread)
})

const lowest = positions => size({positions}).low
/** How far back a cut reaches between two heights, mm. */
const behind = ({positions: p}, from, to) => {
  let back = 0
  for (let i = 0; i < p.length; i += 3)
    if (p[i + 1] * 1000 > from && p[i + 1] * 1000 < to) back = Math.min(back, p[i + 2] * 1000)
  return back
}
test('the sole of a leather shoe closes below the foot', () => {
  const ground = lowest(dressForm().frame.positions)
  for (const shoe of ['laceShoes', 'loafers', 'ankleBoots', 'lowSneakers'])
    assert.ok(lowest(cut(shoe).positions) < ground - 0.5, shoe)
})
test('the hem of long trousers falls outside the back of a shoe', () => {
  // The heel of the dress form is short. Those of most characters are longer.
  const {body, frame} = dressForm(),
    positions = frame.positions.slice()
  for (let i = 0; i < positions.length; i += 3)
    if (positions[i + 1] < 0.05 && positions[i + 2] < 0) positions[i + 2] -= 0.02
  const heel = behind({positions}, 0, 40)
  for (const legs of ['jeans', 'chinos']) {
    const hem = cutPanels(body, {...frame, positions}, piece(legs)),
      {low} = size(hem)
    assert.ok(behind(hem, low, low + 20) < heel - 8, legs)
  }
})
