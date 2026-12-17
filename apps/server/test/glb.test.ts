import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {inspectGlb} from '../src/glb.ts'

function glb(json: object, bin = new Uint8Array(0)) {
  const pad = (n: number) => (n + 3) & ~3
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = pad(text.length)
  const binLength = pad(bin.length)
  const total = 12 + 8 + jsonLength + (bin.length ? 8 + binLength : 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(text, 20)
  if (bin.length) {
    view.setUint32(20 + jsonLength, binLength, true)
    view.setUint32(24 + jsonLength, 0x004e4942, true)
    out.set(bin, 28 + jsonLength)
  }
  return out
}

test('inspectGlb reads meshes, skins and joints', () => {
  const data = glb(
    {
      asset: {version: '2.0', generator: 'test'},
      nodes: [{}, {}, {}],
      meshes: [
        {name: 'Body', primitives: [{targets: [{}, {}]}, {}]},
        {name: 'Hair', primitives: [{}]},
      ],
      skins: [{joints: [0, 1, 2]}],
      materials: [{}],
      animations: [],
    },
    new Uint8Array(10),
  )
  const s = inspectGlb(data)
  assert.equal(s.version, 2)
  assert.equal(s.meshes, 2)
  assert.equal(s.primitives, 3)
  assert.deepEqual(s.joints, [3])
  assert.equal(s.morphTargets, 2)
  assert.equal(s.binBytes, 12)
  assert.deepEqual(s.meshNames, ['Body', 'Hair'])
})

test('inspectGlb rejects other files', () => {
  assert.throws(() => inspectGlb(new TextEncoder().encode('not a glb file at all')), /magic/)
})
