import assert from 'node:assert/strict'
import test from 'node:test'
import {isHeadOnly} from '../../src/match/references.ts'

/** A face whose brows and chin are this far apart. */
const face = long => {
  const points = Array.from({length: 478}, () => [0, 0])
  points[152] = [0, long]
  return {points}
}

test('a cut-out that is all head is a portrait, a small face on a whole body is not', () => {
  assert.equal(isHeadOnly(face(300), {top: 40, bottom: 900}), true)
  assert.equal(isHeadOnly(face(75), {top: 0, bottom: 1000}), false)
  // A child-like or stylised figure with a large head is still a whole body.
  assert.equal(isHeadOnly(face(130), {top: 0, bottom: 1000}), false)
})
