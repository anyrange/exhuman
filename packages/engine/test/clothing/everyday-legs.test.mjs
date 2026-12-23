import assert from 'node:assert/strict'
import test from 'node:test'
import {cut, size, testWhole} from '../support/pieces.mjs'

testWhole('jeans', 'slimJeans', 'looseJeans', 'chinos', 'taperedChinos')

test('the leg follows its settings', () => {
  const knee = 500
  assert.ok(size(cut('slimJeans'), knee).wide + 10 < size(cut('looseJeans'), knee).wide)
  assert.ok(size(cut('chinos', {length: 80})).low > size(cut('chinos')).low + 80)
})

test('loose jeans fall straight from the hip to the shoe', () => {
  const {positions: p} = cut('looseJeans')
  const outer = height => {
    let x = 0
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1] * 1000 - height) < 15) x = Math.max(x, p[i] * 1000)
    return x
  }
  const [thigh, knee, shin] = [750, 500, 250].map(outer)
  assert.ok(Math.abs(knee - (thigh + shin) / 2) < 14, `${thigh}, ${knee}, ${shin}`)
})
