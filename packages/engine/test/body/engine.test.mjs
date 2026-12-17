// @needs-assets
import {addonPath} from '../../../setup/addon-path.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { loadBody, controls, defaults, presets, poses } from '../../src/body/index.ts'
import { contactDetector } from './contact.mjs'

const bytes = await readFile(addonPath('body/momentum.fmr'))
const progress = []
const model = await loadBody({ bytes, onProgress: (f) => progress.push(f) })
const intersections = contactDetector(model)
const { vertexCount, baseIndex, indices, anchor, regions, landmarks } = model

function maxDifference(a, b) {
  let error = 0
  for (let i = 0; i < a.length; i++) error = Math.max(error, Math.abs(a[i] - b[i]))
  return error
}

function metrics(m) {
  let left = Infinity,
    right = Infinity,
    crown = -Infinity,
    minNorm = 1,
    maxNorm = 1
  const p = m.positions,
    n = m.normals
  for (let i = 0; i < p.length; i += 3) {
    if (anchor[i + 1] > 1.5) crown = Math.max(crown, p[i + 1])
    if (anchor[i + 1] < 0.05) {
      if (anchor[i] > 0) left = Math.min(left, p[i + 1])
      else right = Math.min(right, p[i + 1])
    }
    const length = n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]
    minNorm = Math.min(minNorm, length)
    maxNorm = Math.max(maxNorm, length)
  }
  return { left, right, crown, minNorm, maxNorm }
}

test('Local archive and full resolution LOD 0 topology', async () => {
  assert.equal(progress.at(0), 0)
  assert.equal(progress.at(-1), 1)
  assert.equal(vertexCount, 75666)
  assert.equal(new Set(baseIndex).size, 73639)
  assert.equal(indices.length, 147274 * 3)
  assert.equal(model.uv.length, vertexCount * 2)
  assert.ok(indices.every((i) => i < vertexCount))
  assert.equal(model.jointNames.length, 127)
  assert.equal(model.parents[0], -1)
  assert.ok(model.parents.every((p, i) => p < i))
  assert.equal(model.rigControls.length, 204)
  assert.equal(model.rigControls[62].name, 'l_knee_bend')
  assert.ok(model.rigControls[62].targets.some((j) => j.joint === 3 && j.axis === 'rz'))
  assert.ok(model.rigControls.every((c) => c.targets.length > 0))
  await assert.rejects(loadBody({ bytes: new Uint8Array(512) }))
})

test('Neutral raw output reproduces the upstream coordinates', () => {
  const neutral = model.evaluateRaw()
  assert.ok(maxDifference(neutral.positions, anchor) < 0.000002)
  assert.ok(maxDifference(neutral.restPositions, anchor) < 0.000002)
  assert.equal(neutral.joints.length, 127 * 3)
  assert.equal(neutral.rotations.length, 127 * 4)
  assert.equal(neutral.scales.length, 127)
  assert.throws(() => model.evaluateRaw([0]), RangeError)
  assert.throws(() => model.evaluate(defaults, 'a', { expressions: [0] }), RangeError)
  assert.throws(() => model.evaluate(defaults, 'a', { poseDeltas: [NaN] }), RangeError)
})

test('UV seam positions, welded normals, garment weights and export influences agree', () => {
  const m = model.evaluate(defaults, 'squat')
  const first = new Int32Array(73639).fill(-1)
  const masks = Object.values(regions)
  let invalid = 0,
    coverage = 0,
    maxWeightError = 0
  for (let i = 0; i < vertexCount; i++) {
    const id = baseIndex[i],
      prior = first[id]
    if (prior === -1) first[id] = i
    else {
      for (let k = 0; k < 3; k++) {
        assert.equal(m.positions[3 * prior + k], m.positions[3 * i + k])
        assert.equal(m.normals[3 * prior + k], m.normals[3 * i + k])
      }
      for (const mask of masks) assert.equal(mask[i], mask[prior])
    }
    for (const mask of masks) if (!(mask[i] >= 0 && mask[i] <= 1)) invalid++
    const x = Math.abs(anchor[3 * i]),
      y = anchor[3 * i + 1]
    if (x < 0.147 && y >= 0.75 && y < 1.385) {
      if (Math.max(regions.shirt[i], regions.shorts[i]) < 0.5) invalid++
      coverage++
    }
    let sum = 0
    for (let k = i * 4; k < i * 4 + 4; k++) {
      if (model.skinIndices[k] >= 127 || model.skinWeights[k] < 0) invalid++
      sum += model.skinWeights[k]
    }
    maxWeightError = Math.max(maxWeightError, Math.abs(sum - 1))
  }
  assert.equal(invalid, 0)
  assert.ok(coverage > 3500)
  assert.ok(maxWeightError < 2e-7)
  for (const side of [landmarks.left, landmarks.right]) {
    assert.ok(regions.hands[side.middle] > 0.9)
    assert.ok(regions.toes[side.toeBig] > 0.9)
    assert.ok(regions.feet[side.heel] > 0.9)
  }
})

test('Parametric variations hold scale, contact and valid normals without nonadjacent crossings', () => {
  assert.deepEqual(Object.keys(presets), [])
  assert.equal(Object.keys(poses).length, 7)
  for (const [name, change] of [{},{height:154},{height:185},{fullness:35},{muscle:60},{frame:-45},{hips:48},{legLength:-20}].entries()) {
    const values = {...defaults, ...change}
    for (const pose of Object.keys(poses)) {
      const m = model.evaluate(values, pose)
      const label = name + ' / ' + pose
      const { left, right, crown, minNorm, maxNorm } = metrics(m)
      assert.ok(Number.isFinite(crown) && m.positions.every(Number.isFinite), label)
      assert.ok(minNorm > 0.99995 && maxNorm < 1.00005, label)
      assert.ok(Math.abs(Math.min(left, right)) < 0.00001, label)
      if (pose !== 'stride')
        assert.ok(Math.abs(left - right) < 0.0008, label + ' sole separation ' + (left - right))
      if (pose === 'a') assert.ok(Math.abs(crown - values.height / 100) < 1e-6, label)
      assert.equal(intersections(m.positions).length, 0, label)
    }
  }
})

test('Individual control endpoints move the surface and preserve the standing mesh', () => {
  const ref = model.evaluate(defaults).positions.slice()
  for (const { id, min, max } of controls) {
    for (const value of [min, max]) {
      const m = model.evaluate({ ...defaults, [id]: value })
      const label = id + ' = ' + value
      assert.ok(maxDifference(m.positions, ref) > 0.0001, label)
      assert.equal(intersections(m.positions).length, 0, label)
      assert.ok(
        Math.abs(metrics(m).crown - (id === 'height' ? value : defaults.height) / 100) < 1e-6,
        label
      )
    }
  }
})

test('Custom posing, expressions, identity offsets and corrective cache invalidation', () => {
  const still = model.evaluate(defaults, 'contrapposto').positions.slice()
  assert.equal(
    maxDifference(
      still,
      model.evaluate(defaults, 'contrapposto', { poseDeltas: new Float32Array(130) }).positions
    ),
    0
  )
  const base = model.evaluate(defaults, 'squat')
  const rest = base.restPositions.slice(),
    v = base.positions.slice(),
    j = base.joints.slice()
  const plain = model.evaluate(defaults, 'squat', { correctives: false })
  assert.ok(maxDifference(plain.positions, v) > 0.005)
  const offset = new Float32Array(130)
  offset[62] = 0.16
  const posed = model.evaluate(defaults, 'squat', { poseDeltas: offset })
  assert.ok(maxDifference(j, posed.joints) > 0.04)
  assert.equal(maxDifference(rest, posed.restPositions), 0)
  const identityDelta = new Float32Array(45),
    expressions = new Float32Array(72)
  identityDelta[0] = 0.6
  const shaped = model.evaluate(defaults, 'squat', { identityDelta })
  assert.ok(maxDifference(shaped.positions, v) > 0.002)
  expressions[1] = 0.4
  const animated = model.evaluate(defaults, 'squat', { expressions })
  assert.ok(maxDifference(animated.positions, v) > 0.00001)
  model.evaluateRaw()
  const again = model.evaluate(defaults, 'squat')
  assert.equal(maxDifference(rest, again.restPositions), 0)
  assert.equal(maxDifference(v, again.positions), 0)
})
