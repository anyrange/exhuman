import assert from 'node:assert/strict'
import test from 'node:test'
import {N, curlPhase, guides, preset, settings, shiftPart, style, validateGroom} from '../../src/hair-studio/curves.ts'

const point = (paths, i, j) => paths.subarray(3 * (i * N + j), 3 * (i * N + j) + 3)
const radius = p => Math.hypot(p[0], p[2])
const ends = src => Array.from({length: guides}, (_, i) => point(src, i, N - 1)[1]).sort((a, b) => a - b)
/** The cut on a head whose scalp is where the preset expects it. */
function styled(cut, values = {}) {
  const base = {...preset(cut), cut},
    roots = new Float32Array(guides * 3)
  for (let i = 0; i < guides; i++) roots.set(point(base.src, i, 0), 3 * i)
  return style(base, {...settings(cut), part: 0, ...values}, roots).out
}

for (const cut of ['shag', 'pixie', 'lob'])
  test(`${cut} has finite, valid, repeatable guides`, () => {
    const {src} = preset(cut)
    assert.equal(src.length, guides * N * 3)
    assert.ok(src.every(Number.isFinite))
    assert.deepEqual(preset(cut).src, src)
    validateGroom(settings(cut), false)
    assert.equal(settings(cut).renderMode, 'strands')
    assert.equal(settings(cut).strandDetail, true)
  })

test('the shag is short, layered and turned out at the ends', () => {
  const {src} = preset('shag')
  let turnedOut = 0
  for (let i = 0; i < guides; i++)
    if (radius(point(src, i, N - 1)) > radius(point(src, i, Math.round(N * 0.75)))) turnedOut++
  const heights = ends(src)
  assert.ok(turnedOut > 0.8 * guides, `${turnedOut} of ${guides} ends turn away from the head`)
  assert.ok(heights[0] > 1.47, 'nothing hangs to the shoulders')
  assert.ok(heights.at(-1) - heights[0] > 0.08, 'the layers end at different heights')
})

test('the pixie is shorter than the shag, and the lob reaches the collarbone', () => {
  const length = src => {
    let sum = 0
    for (let i = 0; i < guides; i++)
      for (let j = 1; j < N; j++) {
        const [a, b] = [point(src, i, j - 1), point(src, i, j)]
        sum += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      }
    return sum / guides
  }
  const [pixie, shag, lob] = ['pixie', 'shag', 'lob'].map(cut => preset(cut).src)
  assert.ok(length(pixie) < 0.8 * length(shag))
  const heights = ends(lob)
  assert.ok(heights[0] > 1.36 && heights[guides >> 1] < 1.48, `${heights[0]}..${heights[guides >> 1]}`)
})

test('volume lifts the hair without parting the fringe', () => {
  for (const cut of ['shag', 'bob', 'silk']) {
    const flat = styled(cut),
      full = styled(cut, {volume: 70})
    let raised = 0,
      sideways = 0
    for (let i = 0; i < guides; i++)
      for (let j = 6; j < N; j++) {
        const [a, b] = [point(flat, i, j), point(full, i, j)]
        if (a[1] > 1.71) raised = Math.max(raised, b[1] - a[1])
        if (a[2] > 0.1 && a[1] < 1.67) sideways = Math.max(sideways, Math.abs(b[0] - a[0]))
      }
    assert.ok(raised > 0.015, `${cut}: the crown rises ${raised}`)
    assert.ok(sideways < 0.012, `${cut}: the fringe moves ${sideways} sideways`)
  }
})

test('part moves the parting and leaves the sides', () => {
  const top = Float32Array.of(0, 1.731, 0.01),
    side = Float32Array.of(0.1, 1.6, 0.01),
    mirrored = top.slice()
  shiftPart(top, 0, 100)
  shiftPart(side, 0, 100)
  shiftPart(mirrored, 0, -100)
  assert.ok(top[0] > 0.03 && top[1] > 1.71, 'the crown turns around the head')
  assert.ok(Math.abs(mirrored[0] + top[0]) < 1e-6)
  assert.deepEqual(side, Float32Array.of(0.1, 1.6, 0.01))
})

test('curls of neighbouring guides run together', () => {
  for (const cut of ['bob', 'silk', 'lob'])
    for (let i = 0; i < guides - 2; i++)
      assert.ok(Math.abs(curlPhase(cut, i, 0.5) - curlPhase(cut, i + 2, 0.5)) < 0.1)
  // A shag is in locks: together inside one, apart from the next.
  assert.equal(curlPhase('shag', 0, 0.5), curlPhase('shag', 6, 0.5))
  assert.notEqual(curlPhase('shag', 6, 0.5), curlPhase('shag', 8, 0.5))
})
