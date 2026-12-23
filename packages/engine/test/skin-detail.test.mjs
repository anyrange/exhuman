import test from 'node:test'
import assert from 'node:assert/strict'
import {Color} from 'three'
import {ageAmount, agedFace, ageOf} from '../src/head/age.ts'
import {agedSkin, detailGLSL, detailUniforms, hasDetail, marksOf, maxMarks, sheenOf} from '../src/skin/detail.ts'
import {applyFinish, readSkin, skinControls} from '../src/skin/parameters.ts'
import {seenTone} from '@exhuman/contracts'

test('a look without the new settings has no detail and keeps its skin values', () => {
  const look = {skin: '#c68e6e'}
  assert.equal(hasDetail(look), false)
  assert.equal(hasDetail({...look, skinMarks: [], skinPores: 0}), false)
  const skin = readSkin(look)
  assert.equal(agedSkin(look, skin, skinControls), skin)
  assert.match(detailGLSL.trim(), /^#ifdef SKIN_DETAIL[^]*#endif$/)
})
test('each of the new settings turns the detail on', () => {
  for (const extra of [
    {skinUndertone: 1},
    {skinVariation: 1},
    {skinPores: 1},
    {skinMarks: [{x: 0, y: 0, size: 2, depth: 50}]},
    {age: {years: 40}},
  ])
    assert.equal(hasDetail({skin: '#c68e6e', ...extra}), true, JSON.stringify(extra))
  assert.equal(hasDetail({skin: '#c68e6e', age: {years: 24}}), false)
})
test('age grows steadily, starts after 24 and reads damaged input as no age', () => {
  assert.equal(ageAmount(18), 0)
  assert.equal(ageAmount(24), 0)
  for (let y = 25; y <= 90; y++) assert.ok(ageAmount(y) > ageAmount(y - 1))
  assert.equal(ageAmount(ageOf('old').years), 0)
  assert.equal(ageOf({years: 4}).years, 18)
  assert.equal(ageOf({years: 400, lines: 999}).years, 90)
  assert.equal(ageOf({years: 400, lines: 999}).lines, 200)
})
test('age adds to the face values of the person and leaves the stored ones alone', () => {
  const own = {values: {upperLip: 10, noseWidth: 7}, anatomy: {left: {lidHood: 5}}, age: {years: 60}}
  const before = structuredClone(own)
  const aged = agedFace(own)
  assert.deepEqual(own, before)
  assert.equal('age' in aged, false)
  assert.equal(aged.values.noseWidth, 7)
  assert.ok(aged.values.upperLip < 10)
  assert.ok(aged.anatomy.left.lidHood > 5 && aged.anatomy.right.lidHood > 0)
  // The person's own offset stays the difference between two faces of one age.
  const plain = agedFace({values: {}, anatomy: {}, age: {years: 60}})
  assert.ok(Math.abs(aged.values.upperLip - plain.values.upperLip - 10) < 1e-9)
  const {age: _, ...rest} = own
  assert.deepEqual(agedFace({...own, age: {years: 60, shape: 0}}), rest)
  assert.equal(agedFace(rest), rest)
})
test('age adds to the skin values within their limits', () => {
  const look = {skinDry: 95, skinTexture: 10, age: {years: 80, tone: 0}}
  const skin = readSkin(look),
    aged = agedSkin(look, skin, skinControls)
  assert.equal(aged.skinDry, 100)
  assert.ok(aged.skinTexture > 10)
  assert.equal(aged.skinSpots, skin.skinSpots)
  assert.equal(skin.skinDry, 95)
})
test('marks are limited in number and size', () => {
  const marks = marksOf({skinMarks: Array.from({length: 40}, () => ({x: 999, y: NaN, size: 99, depth: -4}))})
  assert.equal(marks.length, maxMarks)
  assert.deepEqual(marks[0], {x: 80, y: 0, size: 12, depth: 0})
  const {uniforms, update} = detailUniforms()
  update({skin: '#c68e6e', skinMarks: [{x: -41, y: -31, size: 2, depth: 50}]})
  assert.deepEqual(uniforms.skinMarks.value[0].toArray(), [-41, -31, 1, 0.5])
  update({skin: '#c68e6e'})
  assert.equal(uniforms.skinMarks.value[0].w, 0)
})
test('the shine of deep skin is broad and follows the finish', () => {
  const sheen = (finish, melanin = 1) => {
    const look = {}
    applyFinish(look, finish)
    return sheenOf(readSkin(look), melanin)
  }
  assert.equal(sheen('Natural').broad, 1)
  assert.equal(sheen('Soft matte').broad, 1)
  // A matte finish loses the shine that melanin adds; before, the neck and shoulders stayed wet.
  assert.ok(sheen('Soft matte').oil < 0.3 * sheen('Natural').oil)
  // A finish that is meant to look wet still does.
  assert.ok(sheen('Dewy').broad < sheen('Natural').broad)
  assert.equal(sheen('Oily').broad, 0)
  assert.ok(sheen('After exercise').broad < 0.25)
  // Fair skin, and skin without the natural undertone, keep their own shine.
  assert.deepEqual([sheen('Natural', 0).broad, sheen('Natural', 0).oil], [0, 0])
  const {uniforms, update} = detailUniforms()
  update({skin: '#5a3323', skinUndertone: 100})
  assert.ok(uniforms.skinSheen.value.x > 0.8)
  update({skin: '#5a3323', skinVariation: 100})
  assert.equal(uniforms.skinSheen.value.x, 0)
  update({skin: '#f0c6ad', skinUndertone: 100})
  assert.equal(uniforms.skinSheen.value.x, 0)
})
test('only freckles beyond the usual few spread over the face', () => {
  const freckles = skinFreckles => sheenOf(readSkin({skinFreckles}), 0).freckles
  assert.equal(sheenOf(readSkin({}), 0).freckles, 0)
  assert.equal(freckles(0), 0)
  assert.ok(freckles(60) > freckles(30) && freckles(30) > 0)
  assert.equal(freckles(100), 1)
})
test('the pigment for a seen colour takes back the light of the face', () => {
  // Per channel of linear light: seen = gain * pigment + sheen.
  for (const hex of ['#80503e', '#bd805f', '#dba98c']) {
    const seen = new Color(hex),
      pigment = new Color(seenTone(hex))
    ;[1.067, 0.936, 0.925].forEach((gain, i) => {
      const got = pigment.toArray()[i] * gain + 0.0111
      assert.ok(Math.abs(got - seen.toArray()[i]) < 0.006, `${hex} ${i}`)
    })
  }
  for (const hex of ['#000000', '#ffffff']) assert.match(seenTone(hex), /^#[0-9a-f]{6}$/)
})
