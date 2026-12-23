import assert from 'node:assert/strict'
import test from 'node:test'
import {findHair, groomOf, overlapOf} from '../../src/match/hair.ts'
import {rooted} from '../../src/hair-studio/rooted.ts'
import {settings} from '../../src/hair-studio/curves.ts'

const width = 200,
  height = 240
const SKIN = [214, 170, 148],
  HAIR = [128, 74, 42],
  CLOTH = [226, 214, 196]

/** A face with hair down to the shoulders on a sweater, drawn with ellipses. */
function portrait() {
  const data = new Uint8ClampedArray(4 * width * height),
    figure = {width, height, data: new Uint8Array(width * height)},
    hair = new Uint8Array(width * height)
  const inside = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      let color = null
      if (y > 190) color = CLOTH
      if (inside(x, y, 100, 105, 58, 90)) color = HAIR
      if (inside(x, y, 100, 115, 36, 52) || (y > 150 && y < 195 && Math.abs(x - 100) < 18)) color = SKIN
      // The brows.
      if (y > 92 && y < 97 && Math.abs(Math.abs(x - 100) - 16) < 9) color = HAIR
      if (color === HAIR && !(y > 92 && y < 97 && Math.abs(x - 100) < 30)) hair[i] = 1
      // Locks shine and shade.
      const light = color === HAIR ? 1 + 0.2 * Math.sin(x / 3) : 1
      if (color) figure.data[i] = 1
      data.set([...(color ?? [200, 200, 204]).map(v => v * light), 255], 4 * i)
    }
  const points = Array.from({length: 478}, () => [100, 120])
  points[168] = [100, 98]
  points[152] = [100, 166]
  points[33] = [72, 104]
  points[263] = [128, 104]
  for (const [ids, side] of [
    [[46, 53, 52, 65, 55, 70, 63, 105, 66, 107], -1],
    [[276, 283, 282, 295, 285, 300, 293, 334, 296, 336], 1],
  ])
    for (const [k, i] of ids.entries()) points[i] = [100 + side * (8 + (k % 5) * 4), 95]
  return {pixels: {width, height, data}, figure, hair, face: {points, turn: 0}}
}

test('the hair is told from skin, brows and clothes', () => {
  const {pixels, figure, hair, face} = portrait()
  const found = findHair(pixels, figure, face, SKIN, HAIR)
  const weight = new Float32Array(width * height).fill(1)
  assert.ok(overlapOf({mask: {...figure, data: hair}, weight}, found) > 0.93)
  assert.equal(found.data[95 * width + 84], 0, 'a brow is not hair')
  assert.equal(found.data[230 * width + 100], 0, 'nor is the sweater')
})

test('values with a zone go into that zone', () => {
  const groom = groomOf({cut: 'tousled', values: {length: 80, 'fringe.volume': 40, 'back.length': 90}})
  assert.equal(groom.length, 80)
  assert.deepEqual(groom.zones, {1: {volume: 40}, 3: {length: 90}})
})

const grown = values => rooted('tousled', {...settings('tousled'), density: 400, ...values}, 40, 12)
const rootsOf = ({fibers}) => Array.from({length: 400}, (_, i) => [fibers[36 * i], fibers[36 * i + 1], fibers[36 * i + 2]])

test('the parting may go to its ends', () => {
  for (const part of [-100, 100]) assert.ok(grown({part}).fibers.every(Number.isFinite))
})

test('crown lifts the top, hairline moves the front', () => {
  const highest = values => grown(values).fibers.reduce((top, v, i) => (i % 3 === 1 ? Math.max(top, v) : top), 0)
  assert.ok(highest({crown: 60}) > highest({}) + 0.005)
  const lowestFront = values =>
    Math.min(...rootsOf(grown(values)).flatMap(([x, y, z]) => (z > 0.07 && Math.abs(x) < 0.03 ? [y] : [])))
  assert.ok(lowestFront({hairline: 100}) > lowestFront({hairline: -100}) + 0.012)
})
