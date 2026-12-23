import test from 'node:test'
import assert from 'node:assert/strict'
import {differenceOf} from '../../src/host/difference.ts'
import {paintMarks, rulerMarks} from '../../src/host/rulers.ts'

/** 400 pixels per metre, the soles 60 pixels above the lower edge. */
const scene = (more = {}) => ({
  width: 600,
  height: 800,
  pixel: (across, up) => [300 + 400 * across, 740 - 400 * up],
  levels: [
    {name: 'waist', height: 1.05},
    {name: 'chin', height: 1.45},
  ],
  top: 1.68,
  widths: true,
  ...more,
})

test('the height scale has a tick every 10 cm, from the soles to above the head', () => {
  const {lines, texts} = rulerMarks(scene())
  const ticks = lines.filter(line => line.height === 1 && !line.faint && line.x < 20)
  assert.equal(ticks.length, 18)
  assert.deepEqual([ticks[0].y, ticks[1].y, ticks.at(-1).y], [740, 700, 60])
  assert.ok(texts.some(({text, y}) => text === '170 cm' && y === 60))
})

test('levels are named with their height', () => {
  const {texts} = rulerMarks(scene())
  assert.equal(texts.find(({text}) => text === 'chin 145').y, 160)
  assert.equal(texts.find(({text}) => text === 'waist 105').y, 320)
})

test('labels of close levels do not cover each other', () => {
  const {font, texts} = rulerMarks(
    scene({
      levels: [
        {name: 'chest', height: 1.2},
        {name: 'shoulders', height: 1.205},
      ],
    }),
  )
  const [a, b] = ['shoulders', 'chest'].map(name => texts.find(({text}) => text.startsWith(name)).y)
  assert.ok(b - a >= font * 1.24)
})

test('widths are counted from the middle, and left out at a slant', () => {
  const zero = texts => texts.filter(({text, y}) => text === '0' && y > 745)
  assert.equal(zero(rulerMarks(scene()).texts).length, 1)
  assert.equal(zero(rulerMarks(scene({widths: false})).texts).length, 0)
})

test('nothing is drawn outside the picture, also at the size of a tile', () => {
  for (const [width, height] of [
    [288, 384],
    [600, 800],
    [96, 128],
  ]) {
    const scale = height / 800
    const {lines, texts} = rulerMarks(
      scene({width, height, pixel: (across, up) => [width / 2 + 400 * scale * across, scale * (740 - 400 * up)]}),
    )
    for (const {x, y} of lines) assert.ok(x >= 0 && x <= width && y >= 0 && y <= height, `${x},${y}`)
    for (const {x, y, width: w} of texts) assert.ok(x >= 0 && x + w <= width && y >= 0 && y <= height)
  }
})

test('marks are painted with a dark edge behind the light text', () => {
  const ops = []
  const pen = {
    fillStyle: '',
    font: '',
    textBaseline: 'middle',
    fillRect() {
      ops.push(['rect', this.fillStyle])
    },
    fillText(text) {
      ops.push(['text', text, this.fillStyle])
    },
  }
  paintMarks(pen, {font: 12, lines: [], texts: [{text: 'hip 90', x: 5, y: 5, width: 40}]})
  assert.deepEqual(ops, [
    ['rect', 'rgba(10,12,16,0.55)'],
    ['text', 'hip 90', '#ffffff'],
  ])
})

const picture = (width, height, color) => ({
  width,
  height,
  data: Uint8Array.from({length: 4 * width * height}, (_, i) => (i % 4 === 3 ? 255 : color(Math.floor(i / 4)))),
})

test('the change is counted by the area each cell shows', () => {
  // Left half: hair. Right half: torso, of which one quarter changed. Four pixels a cell.
  const before = picture(8, 4, () => 100),
    after = picture(8, 4, i => (i % 8 >= 6 && i < 16 ? 200 : 100)),
    cells = Uint8Array.from([1, 1, 2, 2, 1, 1, 2, 2])
  const {change, changedPercent, areas} = differenceOf(before, after, [{width: 4, height: 2, cells}], ['hair', 'torso'])
  assert.deepEqual(areas, [{area: 'torso', changedPercent: 25}])
  assert.equal(changedPercent, 12.5)
  assert.equal(change.filter(Boolean).length, 4)
})

test('differences below what can be seen do not count, and an area gone in one picture still does', () => {
  const before = picture(4, 4, () => 100),
    maps = [Uint8Array.of(0, 0), Uint8Array.of(1, 0)].map(cells => ({width: 2, height: 1, cells}))
  assert.deepEqual(differenceOf(before, picture(4, 4, () => 104), maps, ['hair']).areas, [])
  // One pixel alone is an edge that flickers.
  assert.deepEqual(differenceOf(before, picture(4, 4, i => (i ? 100 : 0)), maps, ['hair']).areas, [])
  const {areas} = differenceOf(before, picture(4, 4, i => (i < 8 && i % 4 < 2 ? 0 : 100)), maps, ['hair'])
  assert.deepEqual(areas, [{area: 'hair', changedPercent: 50}])
})

test('pictures of different sizes are refused', () => {
  assert.throws(() => differenceOf(picture(2, 2, () => 0), picture(3, 2, () => 0), [], []), RangeError)
})
