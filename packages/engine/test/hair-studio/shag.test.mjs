import assert from 'node:assert/strict'
import test from 'node:test'
import {N, guides, preset, settings, validateGroom} from '../../src/hair-studio/curves.ts'

test('the shag is short, layered and turned out at the ends', () => {
  const {src} = preset('shag')
  assert.equal(src.length, guides * N * 3)
  assert.ok(src.every(Number.isFinite))
  validateGroom(settings('shag'), false)
  let turnedOut = 0
  const ends = []
  for (let i = 0; i < guides; i++) {
    const at = j => src.subarray(3 * (i * N + j), 3 * (i * N + j) + 3)
    const [tip, before] = [at(N - 1), at(Math.round(N * 0.75))]
    ends.push(tip[1])
    if (Math.hypot(tip[0], tip[2]) > Math.hypot(before[0], before[2])) turnedOut++
  }
  ends.sort((a, b) => a - b)
  assert.ok(turnedOut > 0.8 * guides, `${turnedOut} of ${guides} ends turn away from the head`)
  assert.ok(ends[0] > 1.47, 'nothing hangs to the shoulders')
  assert.ok(ends.at(-1) - ends[0] > 0.08, 'the layers end at different heights')
})
