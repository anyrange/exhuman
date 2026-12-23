import assert from 'node:assert/strict'
import test from 'node:test'
import {cut, size, testWhole} from '../support/pieces.mjs'

testWhole('ribSweater', 'crewTee', 'scoopTank', 'buttonShirt', 'openShirt')

test('a top follows its settings', () => {
  assert.ok(size(cut('crewTee', {length: 80})).low > size(cut('crewTee')).low + 60)
  assert.ok(size(cut('ribSweater', {hipEase: 260}), 960).wide > size(cut('ribSweater'), 960).wide + 15)
})
