import assert from 'node:assert/strict'
import test from 'node:test'
import {cut, size, testWhole} from '../support/pieces.mjs'

testWhole('jeans', 'slimJeans', 'looseJeans', 'chinos', 'taperedChinos')

test('the leg follows its settings', () => {
  const knee = 500
  assert.ok(size(cut('slimJeans'), knee).wide + 10 < size(cut('looseJeans'), knee).wide)
  assert.ok(size(cut('chinos', {length: 80})).low > size(cut('chinos')).low + 80)
})
