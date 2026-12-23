import assert from 'node:assert/strict'
import test from 'node:test'
import {Color} from 'three'
import {N, guides, preset, settings, validateGroom} from '../../src/hair-studio/curves.ts'
import {pigmentSampler} from '../../src/hair-studio/root-pigment.ts'
import {fadeAt, fringeOver, grayHairs, layWaves, rooted, rootedNames} from '../../src/hair-studio/rooted.ts'
import {beardOf} from '@exhuman/contracts'

const stride = 3 * N
const grow = (cut, values = {}) => rooted(cut, {...settings(cut), density: 1500, ...values}, guides, N)
const points = fibers => Array.from({length: fibers.length / 3}, (_, i) => fibers.subarray(3 * i, 3 * i + 3))
const lengthOf = (fibers, i) => {
  let sum = 0
  for (let k = i * stride + 3; k < (i + 1) * stride; k += 3)
    sum += Math.hypot(fibers[k] - fibers[k - 3], fibers[k + 1] - fibers[k - 2], fibers[k + 2] - fibers[k - 1])
  return sum
}
const mean = values => values.reduce((a, b) => a + b, 0) / values.length

for (const cut of rootedNames)
  test(`${cut} is finite, valid and repeatable, with every strand linked to a guide`, () => {
    validateGroom(settings(cut), false)
    const a = grow(cut),
      b = grow(cut)
    for (const key of ['src', 'fibers', 'waves', 'guideWaves']) assert.ok(a[key].every(Number.isFinite), key)
    assert.deepEqual(a.fibers, b.fibers)
    assert.equal(a.src.length, guides * stride)
    assert.ok(a.links.every(link => link < guides))
  })

test('hair stays out of the face and the neck', () => {
  for (const cut of rootedNames) {
    const {fibers} = grow(cut)
    const face = points(fibers).filter(([x, y, z]) => z > 0.095 && y < 1.58 && Math.abs(x) < 0.03)
    const neck = points(fibers).filter(([x, y, z]) => y < 1.53 && Math.hypot(x, z) < 0.05)
    assert.equal(face.length, 0, `${cut}: in front of the face`)
    assert.equal(neck.length, 0, `${cut}: inside the neck`)
  }
})

test('the parting moves to the side it is given', () => {
  const sides = part => mean(points(grow('softBob', {part}).fibers).map(p => p[0]))
  assert.ok(sides(60) < sides(0) && sides(0) < sides(-60))
})

test('a fade shortens the sides to the skin and leaves the top', () => {
  assert.equal(fadeAt(0, 1.5, 0), 1)
  assert.equal(fadeAt(100, 1.55, -0.05), 0)
  assert.equal(fadeAt(100, 1.75, 0), 1)
  const low = fade => {
    const {fibers} = grow('coily', {fade})
    return Array.from({length: fibers.length / stride}, (_, i) => i).filter(i => fibers[i * stride + 1] < 1.62)
  }
  assert.ok(low(100).length < 0.6 * low(0).length)
})

test('a high fade reaches further up, and the front over the forehead keeps its length', () => {
  assert.ok(fadeAt(100, 1.64, 0, 80) < fadeAt(100, 1.64, 0))
  assert.ok(fadeAt(100, 1.655, 0.09, 80) >= 0.5)
})

test('hair tucked behind an ear leaves it bare, and short cuts keep off both ears', () => {
  const over = (cut, values, side, from, to) =>
    points(grow(cut, values).fibers).filter(
      ([x, y, z]) => x * side > 0.06 && y > 1.57 && y < 1.6 && z > from && z < to,
    ).length
  const front = side => over('tousled', {tuckLeft: 90}, side, 0.016, 0.045)
  assert.ok(front(1) < 0.2 * front(-1))
  for (const side of [-1, 1]) assert.ok(over('sidePart', {}, side, -0.012, 0.012) < 20)
})

test('hair swept from a side parting stays off the middle of the face', () => {
  const face = points(grow('tousled', {part: 55}).fibers).filter(([x, y, z]) => z > 0.07 && y < 1.6 && Math.abs(x) < 0.03)
  assert.equal(face.length, 0)
})

test('bangs cover the forehead', () => {
  const over = bangs => points(grow('long', {bangs}).fibers).filter(([x, y, z]) => z > 0.08 && y < 1.66 && Math.abs(x) < 0.03)
  assert.equal(over(0).length, 0)
  assert.ok(over(80).length > 100)
  const {fibers} = fringeOver({...settings('bob'), bangs: 60}, 300, N)
  assert.ok(fibers.every(Number.isFinite))
  assert.ok(mean(points(fibers).map(p => p[2])) > 0.05)
})

test('length and wave size are followed', () => {
  const length = value => {
    const {fibers} = grow('swept', {length: value})
    return mean(Array.from({length: 200}, (_, i) => lengthOf(fibers, i)))
  }
  assert.ok(length(140) > 1.3 * length(100))
  const {src, fibers, waves, guideWaves} = grow('tousled')
  const paths = fibers.slice()
  layWaves({waves, guideWaves}, src.slice(), paths, null)
  assert.notDeepEqual(paths, fibers)
  assert.notDeepEqual(grow('tousled', {waveSize: 30}).waves, waves)
})

test('gray marks a share of the hairs, fewer at the nape, and lightens exported cards', () => {
  assert.equal(grayHairs(0, new Float32Array(stride), stride), undefined)
  const {fibers} = grow('swept'),
    marks = grayHairs(60, fibers, stride)
  const share = marks.reduce((a, b) => a + b, 0) / marks.length
  assert.ok(share > 0.4 && share < 0.62, `${share}`)
  const tint = new Color('#221a16')
  const plain = pigmentSampler(settings('swept'), tint)(0, 0.5, 0.02, 1).clone()
  const gray = pigmentSampler({...settings('swept'), gray: 60}, tint)(0, 0.5, 0.02, 1)
  assert.ok(gray.r > plain.r)
  assert.equal(tint.getHexString(), '221a16')
})

test('the other cuts do not change without the new values', () => {
  const plain = settings('bob')
  for (const key of ['bangs', 'fade', 'fadeHeight', 'lineUp', 'flyaway', 'waveSize', 'tuckLeft', 'tuckRight', 'gray']) assert.ok(!plain[key], key)
  assert.deepEqual(preset('bob', plain).src, preset('bob').src)
})

test('a beard keeps its hairs and borders until thickness or edge is set', () => {
  const beard = beardOf({beard: 'full'})
  assert.equal(beard.thickness, 50)
  assert.equal(beard.edge, 0)
})
