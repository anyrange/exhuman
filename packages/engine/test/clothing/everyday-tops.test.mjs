import assert from 'node:assert/strict'
import test from 'node:test'
import {canSettle} from '../../src/clothing/settle-garment.ts'
import {cut, piece, size, testWhole} from '../support/pieces.mjs'

testWhole('ribSweater', 'crewTee', 'scoopTank', 'buttonShirt', 'openShirt', 'plainHoodie', 'leatherJacket')

test('a top follows its settings', () => {
  assert.ok(size(cut('crewTee', {length: 80})).low > size(cut('crewTee')).low + 60)
  assert.ok(size(cut('ribSweater', {hipEase: 260}), 960).wide > size(cut('ribSweater'), 960).wide + 15)
})

test('the plain hoodie hangs straight to a ribbed hem and has two cords', () => {
  const {positions: p, indices, groups} = cut('plainHoodie')
  const points = region =>
    groups
      .filter(({name}) => name === region)
      .flatMap(({start, count}) => Array.from(indices.slice(start, start + count), i => p.slice(3 * i, 3 * i + 3)))
  const hem = points('ribbing').filter(([x]) => Math.abs(x) < 0.25),
    body = points('whole').filter(([, y]) => y > 1.05 && y < 1.15)
  const wide = list => Math.max(...list.map(([x]) => Math.abs(x)).filter(x => x < 0.25))
  assert.ok(Math.abs(wide(hem) - wide(body)) < 0.05, 'the hem is about as wide as the waist of the cloth')
  for (const side of [-1, 1]) assert.ok(points('tips').some(([x]) => Math.sign(x) === side))
})

test('the plain leather jacket is the moto jacket cut close, without its belt', () => {
  const beltLow = preset => {
    const {positions: p, indices, groups} = cut(preset)
    let low = Infinity
    for (const {name, start, count} of groups)
      if (name === 'belt') for (const i of indices.slice(start, start + count)) low = Math.min(low, p[3 * i + 1])
    return low
  }
  assert.equal(piece('leatherJacket').regions.whole.fit.belted, false)
  assert.ok(beltLow('leatherJacket') > beltLow('motoJacket') + 0.05, 'no belt end hangs below the hem')
  assert.ok(size(cut('leatherJacket')).wide < size(cut('motoJacket')).wide + 5)
})

test('close leather has no slack to settle, and the roomy jacket has', () => {
  assert.ok(canSettle(piece('motoJacket')) && !canSettle(piece('leatherJacket')) && !canSettle(piece('jeans')))
})
