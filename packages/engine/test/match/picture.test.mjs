import assert from 'node:assert/strict'
import test from 'node:test'
import {boxOf, piecesOf, resample, signedDistance} from '../../src/match/mask.ts'
import {figuresOf, segment} from '../../src/match/picture.ts'

/** A picture painted by `at(x, y)`, which answers a colour or nothing for the backdrop. */
function paint(width, height, backdrop, at) {
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...(at(x, y) ?? backdrop(x, y)), 255], 4 * (y * width + x))
  return {width, height, data}
}
const gray = v => [v, v, v]
/** Repeatable noise of one level. */
const noise = (x, y) => ((x * 7 + y * 13 + ((x * y) % 5)) % 3) - 1
const studio = (x, y) => gray(200 - y / 20 + noise(x, y))
/** A body with two arms that hang beside it, and two legs. */
const body = (cx, top, tall) => (x, y) => {
  const u = (x - cx) / tall,
    v = (y - top) / tall
  if (v < 0 || v >= 1) return false
  if (Math.hypot(u, v - 0.07) < 0.07) return true
  if (v > 0.12 && v < 0.52) return Math.abs(u) < 0.1 || (Math.abs(u) > 0.13 && Math.abs(u) < 0.17) || (v < 0.17 && Math.abs(u) < 0.17)
  return v >= 0.52 && Math.abs(u) < 0.1 && Math.abs(u) > 0.02
}
const areaOf = ({data}) => data.reduce((sum, v) => sum + v, 0)

test('a figure on a studio backdrop is found to the pixel, gaps between arm and body included', () => {
  const inside = body(150, 20, 360)
  const picture = paint(300, 400, studio, (x, y) => (inside(x, y) ? [90, 60, 50] : null))
  const cut = segment(picture)
  assert.equal(cut.kind, 'plain')
  let wrong = 0
  for (let i = 0; i < cut.mask.data.length; i++) if (cut.mask.data[i] !== Number(inside(i % 300, Math.floor(i / 300)))) wrong++
  assert.ok(wrong < 40, `${wrong} pixels are wrong`)
})

test('white clothes on light grey stay part of the figure', () => {
  const inside = body(150, 20, 360)
  const picture = paint(300, 400, studio, (x, y) =>
    inside(x, y) ? (y > 90 && y < 200 ? gray(221 + ((x >> 3) % 2)) : [70, 60, 60]) : null,
  )
  const cut = segment(picture)
  const filled = areaOf(cut.mask)
  let own = 0
  for (let y = 0; y < 400; y++) for (let x = 0; x < 300; x++) own += Number(inside(x, y))
  assert.ok(Math.abs(filled / own - 1) < 0.02, `${filled} of ${own}`)
})

test('a soft shadow on the floor is not part of the figure', () => {
  const inside = body(150, 20, 340)
  const picture = paint(
    300,
    400,
    (x, y) => {
      const shade = 0.2 * Math.exp(-(((x - 170) / 60) ** 2) - ((y - 362) / 9) ** 2)
      return studio(x, y).map(v => v * (1 - shade))
    },
    (x, y) => (inside(x, y) ? [60, 60, 90] : null),
  )
  const box = boxOf(figuresOf(segment(picture).mask)[0].mask)
  assert.ok(Math.abs(box.bottom - 360) <= 3, `the figure ends at ${box.bottom}`)
  assert.ok(box.right <= 150 + 0.18 * 340 + 3)
})

test('the figures of a sheet come from left to right, without stray specks', () => {
  const people = [body(100, 20, 260), body(300, 22, 258), body(500, 21, 259)]
  const picture = paint(600, 300, studio, (x, y) =>
    people.some(inside => inside(x, y)) || (x > 395 && x < 400 && y > 40 && y < 45) ? [40, 60, 90] : null,
  )
  const figures = figuresOf(segment(picture).mask)
  assert.deepEqual(
    figures.map(f => Math.round((f.left + f.right) / 200)),
    [1, 3, 5],
  )
  assert.ok(figures.every(f => !f.cropped))
})

test('a room of a few flat colours works, a busy one is refused with the reason', () => {
  const inside = body(150, 20, 360)
  const wall = (x, y) => (y > 300 ? [120, 90, 60] : (x + 20) % 100 < 50 ? [190, 200, 210] : [230, 180, 120])
  const simple = segment(paint(300, 400, wall, (x, y) => (inside(x, y) ? [30, 20, 90] : null)))
  assert.equal(simple.kind, 'simple')
  assert.equal(figuresOf(simple.mask).length, 1)
  let seed = 1
  const random = () => (seed = (seed * 16807) % 2147483647) % 256
  const busy = segment(paint(300, 400, () => [random(), random(), random()], (x, y) => (inside(x, y) ? [30, 20, 90] : null)))
  assert.match(busy.refused, /background/)
})

test('distances to an outline are signed and limited, and survive another grid', () => {
  const mask = {width: 40, height: 40, data: new Uint8Array(1600)}
  for (let y = 10; y < 30; y++) mask.data.fill(1, y * 40 + 10, y * 40 + 30)
  const field = signedDistance(mask, 8)
  assert.equal(field[20 * 40 + 9], -0.5)
  assert.equal(field[20 * 40 + 10], 0.5)
  assert.equal(field[20 * 40 + 20], 8)
  assert.equal(field[0], -8)
  const half = resample(mask, 0, 0, 2, 20, 20)
  assert.deepEqual(boxOf(half), {left: 5, right: 15, top: 5, bottom: 15})
  assert.equal(piecesOf(half).pieces.length, 1)
})
