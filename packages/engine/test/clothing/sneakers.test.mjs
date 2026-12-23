import assert from 'node:assert/strict'
import test from 'node:test'
import {jacketBuilder} from '../../src/clothing/jacket-builder.ts'
import {nightDesigns} from '../../src/clothing/night.ts'

const body = {jointNames: ['foot_l', 'ball_l', 'foot_r', 'ball_r']}
const side = [0.146, 0, 0.1, 0.1, 0, 0.177, 0.06, 0, 0.1]
const frame = {
  positions: new Float32Array([...side, ...side.map((v, i) => (i % 3 ? v : -v))]),
  joints: new Float32Array([0.1, 0.077, 0, 0.1, 0.02, 0.121, -0.1, 0.077, 0, -0.1, 0.02, 0.121]),
}
function cut(type, fit = {}) {
  const design = nightDesigns[type],
    regions = structuredClone(design.regions),
    b = jacketBuilder({})
  b.occlusion = []
  Object.assign(regions.whole.fit, fit)
  design.cut(b, body, frame, {type, regions})
  const {positions} = b.finish(),
    box = {}
  assert.ok(positions.every(Number.isFinite))
  for (const [i, axis] of ['x', 'y', 'z'].entries()) {
    const values = Array.from(positions.subarray(0, positions.length / 2)).filter((_, k) => k % 3 === i)
    box[axis] = [Math.min(...values), Math.max(...values)]
  }
  const size = axis => box[axis][1] - box[axis][0]
  return {width: size('x'), length: size('z'), top: box.y[1], regions: new Set(b.regions)}
}

test('the low sneaker opens under the ankle and has every part of the high top', () => {
  const low = cut('canvasLow'),
    high = cut('highTops')
  assert.ok(low.top < 0.125 && high.top > 0.15)
  assert.deepEqual(low.regions, high.regions)
})

test('slim draws the shoe in, and is off on the high top', () => {
  assert.equal(nightDesigns.highTops.regions.whole.fit.slim, 0)
  for (const type of ['highTops', 'canvasLow']) {
    const roomy = cut(type, {slim: 0}),
      slim = cut(type, {slim: 100})
    assert.ok(slim.width < roomy.width - 0.003)
    assert.ok(slim.length < roomy.length - 0.005)
  }
})
