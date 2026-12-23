// Garments cut on the dress form, each once per test file.
import assert from 'node:assert/strict'
import test from 'node:test'
import {addGarmentPreset} from '../../src/clothing/atelier.ts'
import {cutPanels} from '../../src/clothing/stretch-fit.ts'
import {garmentNotes} from '../../src/commands/garment-notes.ts'
import {dressForm} from './form.mjs'

const {body, frame} = dressForm()
const made = new Map()
export const piece = (preset, fit = {}) => {
  const item = addGarmentPreset({look: {}}, preset)
  Object.assign(item.regions.whole.fit, fit)
  return item
}
export function cut(preset, fit = {}) {
  const key = preset + JSON.stringify(fit)
  if (!made.has(key)) made.set(key, cutPanels(body, frame, piece(preset, fit)))
  return made.get(key)
}
/** Lowest point of a cut, and how far it reaches sideways below a height, in mm. */
export function size({positions: p}, below = Infinity) {
  let low = Infinity,
    wide = 0
  for (let i = 0; i < p.length; i += 3) {
    low = Math.min(low, p[i + 1] * 1000)
    if (p[i + 1] * 1000 < below) wide = Math.max(wide, Math.abs(p[i]) * 1000)
  }
  return {low, wide}
}
export function testWhole(...presets) {
  for (const preset of presets)
    test(`${preset} is a whole garment on a dress form`, () => {
      const {positions, indices, groups} = cut(preset),
        {regions} = piece(preset)
      assert.ok(positions.every(Number.isFinite))
      assert.ok(indices.length > 3000 && indices.every(i => i < positions.length / 3))
      for (const {name} of groups) assert.ok(regions[name], `${name} can be dyed`)
      assert.ok(garmentNotes[preset], 'an agent can choose it by its description')
    })
}
