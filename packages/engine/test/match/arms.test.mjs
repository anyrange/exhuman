import assert from 'node:assert/strict'
import test from 'node:test'
import {armSwing, armTurns} from '../../src/match/arms.ts'

const width = 200,
  height = 308,
  shoulders = [
    [80, 70],
    [120, 70],
  ]
/** A body with two arms that hang at these degrees (positive: to the right), and legs below row 170. */
function figure(left, right, {sleeve = 5} = {}) {
  const data = new Uint8Array(width * height)
  const fill = (y, from, to) => data.fill(1, y * width + Math.round(from), y * width + Math.round(to))
  for (let y = 60; y < 300; y++) {
    if (y < 170) fill(y, 84, 116)
    else {
      fill(y, 84, 96)
      fill(y, 104, 116)
    }
    if (y < 70 || y > 175) continue
    for (const [[x], turn] of [
      [shoulders[0], left],
      [shoulders[1], right],
    ]) {
      const middle = x + (y + 0.5 - 70) * Math.tan((turn * Math.PI) / 180)
      fill(y, middle - sleeve, middle + sleeve)
    }
  }
  return {width, height, data}
}

test('arms that hang wider than in the picture are turned in, each by its own angle', () => {
  const [left, right] = armTurns(figure(-12, 10), figure(-20, 15), 100, shoulders)
  assert.ok(Math.abs(left - 8) < 0.6, `left ${left}`)
  assert.ok(Math.abs(right + 5) < 0.6, `right ${right}`)
})

test('a wider sleeve is not another angle', () => {
  for (const turn of armTurns(figure(-14, 14), figure(-14, 14, {sleeve: 7}), 100, shoulders))
    assert.ok(Math.abs(turn) < 0.5, `turn ${turn}`)
})

test('an arm that never stands free of the body stays as it is', () => {
  const [left, right] = armTurns(figure(5, 14), figure(-14, 14), 100, shoulders)
  assert.equal(left, null)
  assert.ok(Math.abs(right) < 0.1)
})

test('from three quarters arms that both hang further right swing, and a wider body does not', () => {
  const swing = armSwing(figure(-4, 24), figure(-14, 14), 70)
  assert.ok(Math.abs(swing - 10) < 1.5, `swing ${swing}`)
  assert.ok(Math.abs(armSwing(figure(-14, 14), figure(-18, 18), 70)) < 0.5)
})
