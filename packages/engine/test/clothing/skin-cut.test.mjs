import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector3} from 'three'
import {hemLine, skinCut, skinPose} from '../../src/clothing/skin-cut.ts'

// A capped tube as the wearer: rings of 24 vertices, one every 2 cm.
const around = 24,
  rows = 40,
  radius = 0.1
const positions = new Float32Array(around * rows * 3),
  triangles = []
for (let r = 0; r < rows; r++)
  for (let c = 0; c < around; c++) {
    const a = (2 * Math.PI * c) / around
    // A furrow down the front is where close cloth has to span instead of following.
    const wide = radius - 0.02 * Math.exp(-((Math.min(c, around - c) / 1.5) ** 2))
    positions.set([wide * Math.sin(a), r * 0.02, wide * Math.cos(a)], 3 * (r * around + c))
    if (r === rows - 1) continue
    const [i, j] = [r * around + c, r * around + ((c + 1) % around)]
    triangles.push(i, j, i + around, j, j + around, i + around)
  }
const body = {triangles: Uint32Array.from(triangles), jointNames: []}
const frame = {positions, joints: new Float32Array(0)}
const band = p => Math.min(p.y - 0.255, 0.545 - p.y)

test('a sheet cut from the skin ends on its outline and stays clear of the skin', () => {
  const sheet = skinCut(body, frame, band, {gap: 0.002})
  assert.equal(sheet.edges.length, 2)
  for (const {p, skin, out, near} of sheet.nodes) {
    if (!near.length) continue
    assert.ok(new Vector3().subVectors(p, skin).dot(out) > 0.0019)
  }
  for (const edge of sheet.edges) {
    const y = edge[0].p.y
    assert.ok(Math.abs(y - 0.255) < 0.006 || Math.abs(y - 0.545) < 0.006)
    const line = hemLine(edge, 0.01)
    assert.equal(line[0], line.at(-1))
    assert.ok(line.every(({normal}) => Math.abs(normal.length() - 1) < 1e-6))
  }
  const furrow = sheet.nodes.filter(({p, near}) => near.length && Math.abs(p.x) < 0.001 && p.z > 0)
  const depth = furrow.reduce((sum, {p}) => sum + p.z, 0) / furrow.length
  assert.ok(depth > 0.086, `the cloth spans the furrow (${depth})`)
})

test('close cloth follows its own skin when the body moves', () => {
  const {nodes, faces} = skinCut(body, frame, band)
  const cut = {positions: new Float32Array(nodes.length * 3), indices: faces}
  for (const [i, {p}] of nodes.entries()) p.toArray(cut.positions, 3 * i)
  const turn = v => v.map((_, i) => (i % 3 === 0 ? v[i] : i % 3 === 1 ? -v[i + 1] : v[i - 1]))
  const moved = {positions: turn(positions)}
  const out = cut.positions.slice()
  skinPose(cut, frame, moved, body, out)
  const expected = turn(cut.positions)
  // Where the cloth spans the furrow it is left to the fitting lattice.
  for (const [i, {p}] of nodes.entries())
    if (Math.abs(p.x) > 0.06 || p.z < 0)
      for (let k = 3 * i; k < 3 * i + 3; k++) assert.ok(Math.abs(out[k] - expected[k]) < 1e-4)
})
