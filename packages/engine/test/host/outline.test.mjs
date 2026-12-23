import test from 'node:test'
import assert from 'node:assert/strict'
import {axisOf, compareOutlines, croppedOutline, picturedOutline, renderedOutline} from '../../src/host/outline.ts'

// A figure of stacked boxes [left, right, top, bottom] on a backdrop that darkens downwards.
function picture(width, height, boxes, {alpha = false, back = y => 200 - y / 4} = {}) {
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x)
      const inside = boxes.some(([l, r, t, b]) => x >= l && x < r && y >= t && y < b)
      const shade = inside ? 20 : back(y, x)
      data.set([shade, shade, shade, alpha && !inside ? 0 : 255], i)
    }
  return {width, height, data}
}
const head = [90, 110, 20, 60],
  body = [70, 130, 60, 180]

test('the figure is what differs from a shaded plain backdrop, without stray pieces', () => {
  const pixels = picture(200, 200, [head, body, [20, 30, 100, 110]])
  const {outline} = picturedOutline(pixels)
  assert.deepEqual([outline.left, outline.right, outline.top, outline.bottom], [70, 130, 20, 180])
  assert.equal(axisOf(outline), 100)
})

test('a tight crop keeps pale clothes, though sleeves stand in its margins', () => {
  // Dark legs, and a pale sweater whose sleeves reach past the crop.
  const pixels = picture(200, 200, [[80, 120, 100, 180]])
  for (let y = 40; y < 100; y++)
    for (let x = 62; x < 138; x++) {
      const pale = 200 - y / 4 + 18
      pixels.data.set([pale, pale, pale], 4 * (y * 200 + x))
    }
  const crop = {left: 64, top: 20, scale: 0.5, width: 144, height: 340}
  const {outline} = croppedOutline(pixels, crop)
  assert.deepEqual([outline.left, outline.right, outline.top, outline.bottom], [0, 144, 40, 320])
  // Read alone, the crop loses them.
  const alone = {width: 72, height: 170, data: new Uint8ClampedArray(4 * 72 * 170)}
  for (let y = 0; y < 170; y++) alone.data.set(pixels.data.subarray(4 * ((y + 20) * 200 + 64), 4 * ((y + 20) * 200 + 136)), 4 * y * 72)
  assert.ok(picturedOutline(alone).outline.top > 60)
})

test('a busy backdrop has no outline to compare', () => {
  assert.match(picturedOutline(picture(200, 200, [body], {back: (y, x) => ((x + y) % 7) * 36})).refused, /background/)
  assert.match(picturedOutline(picture(200, 200, [])).refused, /stands out/)
})

test('outlines compare at one height and axis, whatever the size and place of the pictures', () => {
  const reference = picturedOutline(picture(200, 200, [head, body])).outline
  const double = box => box.map((v, i) => 2 * v + (i < 2 ? 40 : 10))
  const same = compareOutlines(reference, renderedOutline(picture(500, 420, [double(head), double(body)], {alpha: true})))
  assert.equal(same.overlap, 1)
  const wide = compareOutlines(reference, renderedOutline(picture(200, 200, [head, [60, 140, 60, 180]], {alpha: true})), 4)
  assert.deepEqual(
    wide.bands.map(({at, reference, render}) => [at, reference, render]),
    [
      [0.125, 12.5, 12.5],
      [0.375, 37.5, 50],
      [0.625, 37.5, 50],
      [0.875, 37.5, 50],
    ],
  )
  assert.ok(wide.overlap > 0.7 && wide.overlap < 0.8)
  assert.deepEqual(wide.bands.map(band => band.overlap), [1, 0.75, 0.75, 0.75])
  assert.ok(wide.bands.every(band => band.parts === undefined))
})

test('a band names the pieces of an outline, so arms are told from the torso', () => {
  const arms = (gap, wide) => [head, [80, 120, 60, 180], [80 - gap, 120 + gap, 60, 70], ...[80 - gap, 120 + gap - wide].map(x => [x, x + wide, 60, 140])]
  const [a, b] = [arms(20, 8), arms(28, 8)].map(boxes => picturedOutline(picture(200, 200, boxes)).outline)
  const {bands} = compareOutlines(a, b, 4)
  assert.deepEqual(bands[2].parts, {reference: [5, 25, 5], render: [5, 25, 5]})
  assert.equal(bands[2].reference, bands[2].render)
  assert.ok(bands[2].overlap < 0.8)
})
