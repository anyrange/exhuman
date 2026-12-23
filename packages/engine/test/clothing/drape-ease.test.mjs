import {test} from 'node:test'
import assert from 'node:assert/strict'
import {easeDrape} from '../../src/clothing/drape-ease.ts'

const side = 31,
  step = 0.01
/** A flat sheet, and the vertex at a column and row. */
function sheet() {
  const p = new Float32Array(3 * side * side),
    t = []
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      p.set([x * step, y * step, 0], 3 * (y * side + x))
      if (x && y) {
        const i = y * side + x
        t.push(i - side - 1, i - side, i, i - side - 1, i, i - 1)
      }
    }
  return {p, t}
}
const longest = (p, t) => {
  let max = 0
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = 3 * t[i + k],
        b = 3 * t[i + ((k + 1) % 3)]
      max = Math.max(max, Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]))
    }
  return max
}

test('a fold that keeps the lengths of the cloth is left exactly as it is', () => {
  const {p, t} = sheet(),
    folded = p.slice()
  // Rows of a zigzag: every edge along x tilts, and keeps its length.
  const tilt = 0.9
  for (let i = 0; i < p.length; i += 3) {
    const x = Math.round(p[i] / step)
    folded[i] = x * step * Math.cos(tilt)
    folded[i + 2] = (x % 2) * step * Math.sin(tilt)
  }
  const before = folded.slice()
  assert.equal(easeDrape(p, t)(p, folded), false)
  assert.deepEqual(folded, before)
})

test('a tear is filled in from the cloth around it, and the rest stays', () => {
  const {p, t} = sheet(),
    torn = p.slice(),
    middle = 3 * (15 * side + 15)
  for (let i = 0; i < p.length; i += 3) torn[i + 2] = 0.02
  torn[middle] += 0.05
  torn[middle + 2] -= 0.04
  const before = torn.slice()
  assert.equal(easeDrape(p, t)(p, torn), true)
  assert(longest(torn, t) < 1.05 * step * Math.SQRT2)
  assert(Math.abs(torn[middle + 2] - 0.02) < 0.002)
  assert.deepEqual(torn.slice(0, 3 * side * 5), before.slice(0, 3 * side * 5))
})
