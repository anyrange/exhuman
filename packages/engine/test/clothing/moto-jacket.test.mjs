import assert from 'node:assert/strict'
import test from 'node:test'
import {addGarmentPreset} from '../../src/clothing/atelier.ts'
import {pose} from '../../src/clothing/night/motoJacket.ts'
import {cutPanels} from '../../src/clothing/stretch-fit.ts'
import {dressForm} from '../support/form.mjs'

test('the rider replaces only the outer layer and keeps the edits of the coat it displaces', () => {
  for (const first of [true, false]) {
    const state = {look: {}}
    const coat = addGarmentPreset(state, 'checkShirt')
    coat.regions.sleeves.fit.ease = 9
    for (const id of first ? ['motoJacket', 'sandTop'] : ['sandTop', 'motoJacket']) addGarmentPreset(state, id)
    assert.deepEqual(
      state.wardrobe.items.filter(i => i.visible).map(i => i.type),
      ['motoJacket', 'sandTop'],
    )
    assert.equal(coat.regions.sleeves.fit.ease, 9)
  }
})

test('the two belt ends have distinct lengths and fold forward when seated', () => {
  const {body, frame} = dressForm(),
    item = addGarmentPreset({look: {}}, 'motoJacket')
  const cut = cutPanels(body, frame, item)
  const seated = {...frame, joints: frame.joints.slice()}
  for (const side of ['l', 'r']) {
    const knee = body.jointNames.indexOf('calf_' + side) * 3
    const hip = body.jointNames.indexOf('thigh_' + side) * 3
    seated.joints[knee + 1] = frame.joints[hip + 1]
    seated.joints[knee + 2] += 0.43
  }
  const p = cut.positions.slice()
  pose(cut, frame, seated, body, p, item)
  const lowest = [Infinity, Infinity]
  for (let k = 0; k < cut.regions.length; k++) {
    if (cut.regions[k] !== 'belt') continue
    const i = k * 3,
      side = Number(cut.positions[i] > 0)
    lowest[side] = Math.min(lowest[side], cut.positions[i + 1])
    if (cut.positions[i + 1] < 0.86) assert.ok(p[i + 2] > cut.positions[i + 2] + 0.05)
  }
  assert.ok(lowest[0] < 0.86 && lowest[1] - lowest[0] > 0.048)
  assert.ok(p.every(Number.isFinite))
})

test('a fuller chest gets more room in the shell', () => {
  const {body, frame} = dressForm(),
    item = addGarmentPreset({look: {}}, 'motoJacket')
  const full = {...frame, positions: frame.positions.slice()}
  const neck = frame.joints[3 * body.jointNames.indexOf('neck_01') + 1]
  for (let i = 0; i < full.positions.length; i += 3) {
    const below = neck - full.positions[i + 1]
    if (below > 0.1 && below < 0.35 && full.positions[i + 2] > 0.05 && Math.abs(full.positions[i]) < 0.16)
      full.positions[i + 2] += 0.09
  }
  const depth = f => {
    const cut = cutPanels(body, f, item)
    let z = -Infinity
    cut.regions.forEach((region, k) => {
      if (region === 'body') z = Math.max(z, cut.positions[3 * k + 2])
    })
    return z
  }
  assert.ok(depth(full) > depth(frame) + 0.03)
})
