import assert from 'node:assert/strict'
import test from 'node:test'
import {FIT_RANGES, TYPE_FIT_RANGES} from '@exhuman/contracts'
import {addGarmentPreset} from '../../src/clothing/atelier.ts'
import {legSection, measureTrousers, trouserRanges} from '../../src/clothing/night/trouser-block.ts'
import {pose} from '../../src/clothing/night/trousers.ts'
import {cutPanels} from '../../src/clothing/stretch-fit.ts'
import {editRegion, normalizeWardrobe, packWardrobe} from '../../src/clothing/wardrobe.ts'
import {dressForm} from '../support/form.mjs'

const {body, frame} = dressForm()
const trousers = (fit = {}) => {
  const item = addGarmentPreset({look: {}}, 'trousers')
  Object.assign(item.regions.whole.fit, fit)
  return item
}
const cols = 88,
  seat = 46,
  rows = 151,
  panel = (cols + 1) * rows
const at = (cut, side, row, col) => {
  const i = 3 * (side * panel + row * (cols + 1) + col)
  return cut.positions.subarray(i, i + 3)
}
// Length around one leg along a row of the main panel, mm.
const girth = (cut, row) => {
  let sum = 0
  for (let c = 0; c < cols; c++) {
    const a = at(cut, 1, row, c),
      b = at(cut, 1, row, c + 1)
    sum += Math.hypot(a[0] - b[0], a[2] - b[2])
  }
  return sum * 1000
}

test('trouser sizing comes from the wearer', () => {
  const m = measureTrousers(body, frame)
  assert.ok(m.fork < m.hip && m.fork > m.knee)
  assert.ok(m.thigh > m.calf)
  const short = {
    ...frame,
    positions: frame.positions.map(v => v * 0.85),
    joints: frame.joints.map(v => v * 0.85),
  }
  const s = measureTrousers(body, short)
  assert.ok(Math.abs(s.thigh / m.thigh - 0.85) < 0.02)
  assert.ok(s.fork - s.ankle < m.fork - m.ankle)
})

test('a leg section keeps its opening', () => {
  for (const narrow of [0.88, 0.93, 1]) {
    const {rx, rz} = legSection(435, narrow)
    let sum = 0
    for (let i = 0; i < 720; i++) {
      const a = (i * Math.PI) / 360,
        b = ((i + 1) * Math.PI) / 360
      sum += Math.hypot(rx * (Math.cos(a) - Math.cos(b)), rz * (Math.sin(a) - Math.sin(b)))
    }
    assert.ok(Math.abs(sum - 435) < 0.5, String(sum))
  }
})

test('the cut is finite, closed at the centre and follows its settings', () => {
  const regular = cutPanels(body, frame, trousers())
  const slim = cutPanels(body, frame, trousers({thighEase: 55, kneeEase: 45, hem: 370, shoe: 0}))
  const relaxed = cutPanels(body, frame, trousers({thighEase: 145, kneeEase: 140, hem: 485}))
  for (const cut of [regular, slim, relaxed]) {
    assert.ok(cut.positions.every(Number.isFinite))
    assert.equal(cut.positions.length, regular.positions.length)
    for (let row = 0; row <= seat; row++)
      for (const col of [0, cols]) assert.deepEqual(at(cut, 0, row, col), at(cut, 1, row, col))
  }
  for (const row of [70, 100, rows - 1]) {
    assert.ok(girth(slim, row) < girth(regular, row))
    assert.ok(girth(regular, row) < girth(relaxed, row))
  }
  const hem = cut => at(cut, 1, rows - 1, cols / 2)[1]
  assert.ok(hem(cutPanels(body, frame, trousers({length: 88}))) > hem(regular) + 0.06)
  assert.ok(at(cutPanels(body, frame, trousers({waistHeight: 40})), 1, 0, 0)[1] > at(regular, 1, 0, 0)[1] + 0.035)
  assert.notDeepEqual(cutPanels(body, frame, trousers({pleat: 20})).positions, regular.positions)
})

test('the waist and hem follow the hips and shins into a pose', () => {
  const cut = cutPanels(body, frame, trousers())
  const seated = {...frame, joints: frame.joints.slice(), rotations: frame.rotations.slice()}
  const turn = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]
  for (const side of ['l', 'r']) {
    const [hip, knee, ankle] = ['thigh_', 'calf_', 'foot_'].map(name => 3 * body.jointNames.indexOf(name + side))
    const thigh = frame.joints[hip + 1] - frame.joints[knee + 1]
    seated.joints[knee + 1] = frame.joints[hip + 1]
    seated.joints[knee + 2] = frame.joints[hip + 2] + thigh
    seated.joints[ankle + 1] = frame.joints[ankle + 1] + thigh
    seated.joints[ankle + 2] = frame.joints[ankle + 2] + thigh
    seated.rotations.set(turn, 4 * body.jointNames.indexOf('thigh_' + side))
  }
  const p = cut.positions.slice()
  pose(cut, frame, seated, body, p)
  assert.ok(p.every(Number.isFinite))
  const posed = {positions: p}
  assert.deepEqual(at(posed, 1, 0, 10), at(cut, 1, 0, 10))
  assert.ok(at(posed, 1, rows - 1, 40)[2] > at(cut, 1, rows - 1, 40)[2] + 0.3)
  // The centre seam stays closed.
  for (let row = 0; row <= seat; row++) assert.deepEqual(at(posed, 0, row, 0), at(posed, 1, row, 0))
})

test('settings are limited, saved and offered by the commands', () => {
  const state = {look: {}},
    item = addGarmentPreset(state, 'trousers')
  editRegion(item, 'whole', 'fit', 'hem', 9000)
  editRegion(item, 'whole', 'fit', 'length', 10)
  editRegion(item, 'whole', 'fit', 'pleat', 18)
  const loaded = normalizeWardrobe(packWardrobe(state.wardrobe)).items[0].regions.whole.fit
  assert.deepEqual([loaded.hem, loaded.length, loaded.pleat, loaded.thighEase], [650, 84, 18, 100])
  for (const [key, [low, high]] of Object.entries(trouserRanges))
    assert.deepEqual([...(TYPE_FIT_RANGES.trousers[key] ?? FIT_RANGES[key])], [low, high], key)
})
