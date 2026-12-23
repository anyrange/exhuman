import test from 'node:test'
import assert from 'node:assert/strict'
import {rangeOf, within} from '../../src/head/ranges.ts'

test('a control keeps −100..100 unless the table widens it',()=>{
  assert.deepEqual(rangeOf('noseWidth'),[-100,100])
  assert.deepEqual(rangeOf('lidCover'),[-100,150])
  assert.deepEqual(rangeOf('constructor'),[-100,100])
  assert.equal(within('noseWidth',140),100)
  assert.equal(within('hairMidWidth',240),240)
  assert.equal(within('hairMidWidth',900),250)
  assert.equal(within('lidCover','x'),0)
  assert.equal(within('lidCover',undefined),0)
})
