import assert from 'node:assert/strict'
import test from 'node:test'
import {hairColor} from '../../src/match/colors.ts'

test('copper hair is not taken for shaded skin', () => {
  const [width, height] = [200, 300]
  const skin = [229, 189, 169],
    strands = [
      [90, 50, 25],
      [153, 86, 47],
      [176, 100, 58],
    ]
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...(y < 100 ? strands[x % 3] : skin), 255], 4 * (y * width + x))
  const points = Array.from({length: 478}, () => [100, 200])
  points[10] = [100, 100]
  points[168] = [100, 150]
  points[152] = [100, 250]
  const mask = {width, height, data: new Uint8Array(width * height).fill(1)}
  assert.deepEqual(hairColor({width, height, data}, mask, {points, turn: 0}, skin), strands[1])
})
