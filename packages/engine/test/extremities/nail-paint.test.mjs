import {test} from 'node:test'
import assert from 'node:assert/strict'
import {digitControls, fingers, toes} from '../../src/extremities/controls.ts'
import {nailPaint} from '../../src/extremities/nail-controls.ts'

test('every finger and toe takes a polish of its own, and black is not "none"', () => {
  for (const id of [...fingers, ...toes]) {
    const control = digitControls.find(c => c.id === id + 'NailPaint')
    assert.equal(control?.kind, 'paint', id)
    assert.ok(nailPaint('#ffffff') <= control.max)
  }
  assert.equal(nailPaint('#000000'), 1)
})
