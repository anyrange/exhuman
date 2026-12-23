import assert from 'node:assert/strict'
import test from 'node:test'
import {browWidths} from '../../src/match/brows.ts'

const SKIN = [220, 180, 160],
  HAIR = [50, 40, 35]
/** A face 200 pixels long with one straight brow each side; `thick` pixels of it are hair. */
function picture(thick, fringe = false) {
  const [width, height] = [300, 400]
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.set([...(Math.abs(y - 100) < thick / 2 || (fringe && y < 98) ? HAIR : SKIN), 255], 4 * (y * width + x))
  const points = Array.from({length: 478}, () => [150, 300])
  points[168] = [150, 120]
  points[10] = [150, 40]
  points[152] = [150, 320]
  for (const [i, [low, high]] of [
    [65, 66],
    [55, 107],
    [295, 296],
    [285, 336],
    [52, 105],
    [282, 334],
    [53, 63],
    [283, 293],
  ].entries()) {
    points[low] = [60 + 24 * i, 106]
    points[high] = [60 + 24 * i, 94]
  }
  return [{width, height, data}, {points, turn: 0}]
}

test('the width of a brow is counted across it, whatever its points say', () => {
  const [thin, thick] = [4, 12].map(v => browWidths(...picture(v), SKIN, HAIR))
  for (const part of ['inner', 'middle', 'outer'])
    assert.ok(thick[part] > 2.2 * thin[part] && thick[part] < 4 * thin[part], `${part}: ${thin[part]} ${thick[part]}`)
})

test('a brow under a fringe is not measured', () => {
  assert.deepEqual(browWidths(...picture(8, true), SKIN, HAIR), {inner: null, middle: null, outer: null})
})
