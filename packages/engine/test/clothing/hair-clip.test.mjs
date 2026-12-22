import assert from 'node:assert/strict'
import test from 'node:test'
import {Matrix4, Quaternion, SphereGeometry, Vector3} from 'three'
import {addGarmentPreset, presetRegions} from '../../src/clothing/atelier.ts'
import {createHairClip, seatClip, sizeClip} from '../../src/clothing/hair-clip.ts'
import {editRegion, normalizeWardrobe, packWardrobe} from '../../src/clothing/wardrobe.ts'

const center = new Vector3(0, 1.61, 0.01)
const ball = radius => {
  const g = new SphereGeometry(radius, 64, 48).translate(...center)
  return {positions: g.attributes.position.array, index: g.index.array}
}
// Two-point strands lying on a sphere, close enough together to cover it.
function strandsAt(radius) {
  const out = []
  for (let i = 0; i < 40000; i++) {
    const y = 1 - (2 * (i + 0.5)) / 40000,
      a = i * Math.PI * (3 - Math.sqrt(5)),
      r = Math.sqrt(1 - y * y)
    for (const turn of [0, 0.02])
      out.push(radius * r * Math.cos(a + turn), 1.61 + radius * y, 0.01 + radius * r * Math.sin(a + turn))
  }
  return {out: new Float32Array(out), points: 2}
}
const fit = {around: 60, height: 40, scale: 100, turn: 0, offset: 0}
const origin = m => new Vector3().setFromMatrixPosition(m)
const reach = m => origin(m).distanceTo(center)
const facing = m => new Vector3().setFromMatrixColumn(m, 2).normalize()

test('a clip rests on the scalp, on strands and on moulded hair, facing out', () => {
  const scalp = ball(0.1)
  const bald = seatClip(fit, 'left', {scalp})
  assert.ok(Math.abs(reach(bald) - 0.1) < 0.001)
  assert.ok(Math.abs(reach(seatClip(fit, 'left', {scalp, strands: strandsAt(0.12)})) - 0.12) < 0.001)
  assert.ok(Math.abs(reach(seatClip(fit, 'left', {scalp, hair: [ball(0.115)]})) - 0.115) < 0.001)
  // Strands under the skin or a stray few on top do not move it.
  assert.ok(Math.abs(reach(seatClip(fit, 'left', {scalp, strands: strandsAt(0.09)})) - 0.1) < 0.001)
  assert.ok(facing(bald).angleTo(origin(bald).sub(center)) < 0.05)
})

test('side mirrors a clip; position, size, roll and offset move it', () => {
  const scalp = ball(0.1)
  const at = (values, side = 'left') => seatClip({...fit, ...values}, side, {scalp})
  const left = origin(at({})),
    right = origin(at({}, 'right'))
  assert.ok(left.x > 0.05)
  assert.ok(left.clone().setX(-left.x).distanceTo(right) < 1e-3)
  assert.ok(origin(at({around: 180})).z < origin(at({around: 0})).z)
  assert.ok(origin(at({height: 100})).y > origin(at({height: 0})).y + 0.08)
  assert.ok(Math.abs(reach(at({offset: 10})) - reach(at({})) - 0.01) < 1e-3)
  const size = new Vector3().setFromMatrixScale(at({scale: 150}))
  assert.ok(Math.abs(size.x - 1.5) < 1e-6)
  const x = m => new Vector3().setFromMatrixColumn(m, 0)
  assert.ok(Math.abs(x(at({turn: 90})).angleTo(x(at({}))) - Math.PI / 2) < 1e-3)
  for (const height of [0, 50, 98, 100])
    for (const side of ['left', 'right'])
      assert.ok(at({height, around: 0}, side).determinant() > 0.9 && at({height, around: 180}, side).determinant() > 0.9)
})

test('a larger button keeps the usual clip under it', () => {
  const geometry = createHairClip().group.children[0].geometry
  const {start, count} = geometry.groups[2]
  const width = (from, to) => {
    const xs = Array.from({length: to - from}, (_, i) => geometry.attributes.position.getX(from + i))
    return Math.max(...xs) - Math.min(...xs)
  }
  const bar = width(start, start + count),
    button = width(0, start)
  sizeClip(geometry, 2)
  assert.ok(Math.abs(2 * width(start, start + count) - bar) < 1e-6)
  assert.equal(width(0, start), button)
  sizeClip(geometry, 0.5)
  assert.ok(Math.abs(width(start, start + count) - bar) < 1e-6, 'a small button has a small clip')
})

test('the seat follows the head rigidly and is measured again only for new hair or a new fit', () => {
  const state = {look: {}}
  const item = addGarmentPreset(state, 'buttonClip'),
    clip = createHairClip()
  clip.update(null, item)
  const {positions, index} = ball(0.1)
  const rest = {}
  const head = matrix => {
    const p = Float32Array.from(positions),
      v = new Vector3()
    for (let i = 0; i < p.length; i += 3) v.fromArray(p, i).applyMatrix4(matrix).toArray(p, i)
    return {matrix, body: {positions: p, index}, rest}
  }
  const [mesh] = clip.group.children
  assert.equal(mesh.visible, false)
  assert.equal(mesh.geometry.index, null) // the hair solver collides with indexed garments
  clip.place(head(new Matrix4()))
  const first = mesh.matrix.clone()
  const posed = new Matrix4().compose(new Vector3(0.2, -0.3, 0.1), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1), new Vector3(1, 1, 1))
  clip.place(head(posed))
  const expected = posed.clone().multiply(first)
  for (const [i, v] of mesh.matrix.elements.entries()) assert.ok(Math.abs(v - expected.elements[i]) < 1e-6)
  const strands = strandsAt(0.12)
  clip.place({...head(new Matrix4()), strands})
  assert.ok(Math.abs(origin(mesh.matrix).distanceTo(center) - 0.12) < 0.001)
  editRegion(item, 'whole', 'fit', 'offset', 10)
  clip.update(null, item)
  clip.place({...head(new Matrix4()), strands})
  assert.ok(Math.abs(origin(mesh.matrix).distanceTo(center) - 0.13) < 0.001)
  clip.dispose()
})

test('several clips spread out, keep other garments on, and survive a save', () => {
  const state = {look: {}}
  addGarmentPreset(state, 'beanie')
  const clips = [1, 2, 3].map(() => addGarmentPreset(state, 'buttonClip'))
  assert.ok(state.wardrobe.items.every(i => i.visible))
  assert.equal(new Set(clips.map(c => c.side + c.regions.whole.fit.around)).size, 3)
  editRegion(clips[1], 'whole', 'fit', 'scale', 200)
  editRegion(clips[1], 'whole', 'material', 'color', '#f2b632')
  const saved = normalizeWardrobe(packWardrobe(state.wardrobe)).items.find(i => i.id === clips[1].id)
  assert.equal(saved.side, 'right')
  assert.equal(saved.regions.whole.fit.scale, 200)
  assert.equal(saved.regions.button.material.color, '#f2b632')
  for (const part of ['thread', 'clip']) assert.notEqual(saved.regions[part].material.color, '#f2b632')
  assert.equal(presetRegions(saved).whole.fit.scale, 100)
})
