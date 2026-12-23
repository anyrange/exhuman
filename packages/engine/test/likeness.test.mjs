import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry, Group, Mesh, Quaternion, Vector3} from 'three'
import {JOINTS} from '../src/head/archive.ts'
import {
  addLikeness,
  applyLikeness,
  checkLikeness,
  likenessSize,
  packLikeness,
  REGION,
  unpackLikeness,
} from '../src/head/likeness.ts'
import {widerLids} from '../src/head/precision.ts'
import {findShifts} from '../src/match/dense.ts'
import {view} from '../src/match/face.ts'
import {isMesh, joined, placeOver, surfaceOf} from '../src/match/scan.ts'
import {joinSteps, LOOSE, sculptStep} from '../src/match/sculpt.ts'

const regions = [{modes: 3}, {modes: 1}]
const plain = () =>
  regions.map(({modes}) => ({
    translation: [0, 0, 0],
    quaternion: new Quaternion(),
    scale: 1,
    weights: new Float64Array(modes),
    details: [],
  }))

test('a likeness survives packing, and one that is damaged is refused', () => {
  const values = Float64Array.from({length: likenessSize(regions)}, (_, i) => (i % 3) * 0.37 - 0.4)
  values[6] = 0.03
  const data = packLikeness(values, regions),
    read = unpackLikeness(data, regions)
  for (const [i, v] of values.entries()) assert.ok(Math.abs(read[i] - v) <= 0.0051, `${i}`)
  assert.throws(() => unpackLikeness(data, [{modes: 3}]), /does not fit/)
  const good = {version: 1, data, strength: 80, from: [{picture: 'a.png', sha256: 'a'.repeat(64)}]}
  checkLikeness(undefined)
  checkLikeness(good)
  for (const bad of [
    null,
    {...good, version: 2},
    {...good, data: '<svg>'},
    {...good, data: 'A'.repeat(20_004)},
    {...good, strength: 101},
    {...good, from: [{picture: 'a.png', sha256: 'x'}]},
    {...good, from: undefined},
  ])
    assert.throws(() => checkLikeness(bad), /likeness/)
})

test('a likeness is added in proportion to its strength, and none leaves a face alone', () => {
  const values = new Float64Array(likenessSize(regions))
  values.set([1, 0, 0, 0, 10, 0, 0.1, 2])
  const likeness = {version: 1, data: packLikeness(values, regions), strength: 50, from: []}
  const [first, second] = applyLikeness(regions, plain(), likeness)
  assert.ok(Math.abs(first.translation[0] - 0.5) < 1e-9)
  assert.ok(Math.abs(first.scale - 1.05) < 1e-9)
  assert.ok(Math.abs(first.weights[0] - 1) < 1e-9)
  assert.ok(Math.abs((2 * Math.asin(first.quaternion.y) * 180) / Math.PI - 5) < 1e-6)
  assert.deepEqual(second, plain()[1])
  assert.deepEqual(applyLikeness(regions, plain(), {...likeness, strength: 0}), plain())
  assert.deepEqual(applyLikeness(regions, plain(), undefined), plain())
})

test('two turns after each other are one likeness', () => {
  const [a, b] = [0, 1].map(k => {
    const v = new Float64Array(likenessSize(regions))
    v.set(k ? [0, 0, 1, 0, 25, 0, 0.02] : [1, 0, 0, 30, 0, 0, 0.01])
    return v
  })
  const joined = addLikeness(regions, plain(), joinSteps({patches: regions}, a, b))[0],
    after = addLikeness(regions, addLikeness(regions, plain(), a), b)[0]
  assert.ok(joined.quaternion.angleTo(after.quaternion) < 1e-6)
  assert.ok(Math.abs(joined.scale - after.scale) < 1e-9)
  assert.equal(REGION, 7)
})

// A made-up head: a bumpy patch of points in centimetres, one region, two ways to change.
const SIDE = 9
function madeUpHead() {
  const count = SIDE * SIDE,
    ids = Uint16Array.from({length: count}, (_, i) => JOINTS + i),
    mean = new Float32Array(3 * (JOINTS + count)),
    pca = new Int16Array(2 * 3 * count)
  for (let i = 0; i < count; i++) {
    const [u, v] = [(i % SIDE) - 4, Math.floor(i / SIDE) - 4]
    mean.set([1.5 * u, 1.5 * v, 6 - 0.12 * (u * u + v * v) + 0.4 * ((u + v) % 2)], 3 * (JOINTS + i))
    pca[3 * i + 1] = 100 * Math.round(3 * Math.cos(u / 2))
    pca[3 * count + 3 * i + 2] = 100 * Math.round(4 * Math.exp(-(u * u + v * v) / 6))
  }
  const patches = [
    {
      ids,
      modes: 2,
      origin: [0, 0, 0],
      weights: new Float32Array(count).fill(1),
      quant: new Float32Array(2).fill(0.001),
      pca,
    },
  ]
  const mirror = Int32Array.from({length: count}, (_, i) => i - (i % SIDE) + SIDE - 1 - (i % SIDE))
  const basis = new Float32Array(9 * count)
  for (let v = 0; v < count; v++) for (let k = 0; k < 3; k++) basis[9 * v + 4 * k] = 0.01
  const state = () => [
    {translation: [0, 0, 0], quaternion: new Quaternion(), scale: 1, weights: new Float64Array(2), details: []},
  ]
  const shape = likeness => {
    const [{translation, quaternion, scale, weights}] = addLikeness(patches, state(), likeness)
    const m = new Float64Array(3 * count)
    for (let i = 0; i < count; i++) {
      const p = [0, 1, 2].map(
        k =>
          mean[3 * (JOINTS + i) + k] +
          [0, 1].reduce((sum, mode) => sum + weights[mode] * 0.001 * pca[3 * count * mode + 3 * i + k], 0),
      )
      const {x, y, z, w} = quaternion
      const t = [2 * (y * p[2] - z * p[1]), 2 * (z * p[0] - x * p[2]), 2 * (x * p[1] - y * p[0])]
      const turned = [
        p[0] + w * t[0] + y * t[2] - z * t[1],
        p[1] + w * t[1] + z * t[0] - x * t[2],
        p[2] + w * t[2] + x * t[1] - y * t[0],
      ]
      for (let k = 0; k < 3; k++) m[3 * i + k] = 0.01 * (turned[k] * scale + 0.1 * translation[k])
    }
    return m
  }
  return {patches, mean, mirror, basis, state, shape, count}
}

test('sculpting finds a face again from two sides, with depth', () => {
  const head = madeUpHead(),
    center = [0, 0, 0]
  const wanted = Float64Array.from([0, 1, 1.5, 0, 0, 0, 0.01, 1, 1.2]),
    goal = head.shape(wanted)
  const cameras = [
    [0, 0, 0, 2500, 400, 400, 0.55],
    [38, 0, 0, 2500, 400, 400, 0.55],
  ]
  const looks = cameras.map(camera => {
    const place = view(camera, center)
    return {
      camera,
      usual: camera,
      spread: [0.1, 0.1, 0.1, 1, 0.1, 0.1, 0.001],
      step: [0.5, 0.5, 0.5, 10, 1, 1, 0.01],
      pulls: Array.from({length: head.count}, (_, i) => ({
        at: {vertices: [i, i, i], weights: [1, 0, 0]},
        to: place(goal[3 * i], goal[3 * i + 1], goal[3 * i + 2]),
        along: [
          [1, 0, 5],
          [0, 1, 5],
        ],
      })),
    }
  })
  let now = new Float64Array(9)
  const farthest = () => {
    const at = head.shape(now)
    return 1000 * Math.max(...at.map((v, i) => Math.abs(v - goal[i])))
  }
  const before = farthest()
  for (let round = 0; round < 3; round++) {
    const step = sculptStep(
      {patches: head.patches, mean: head.mean, mirror: head.mirror, basis: head.basis, center,
        state: addLikeness(head.patches, head.state(), now), positions: head.shape(now)},
      looks,
      now,
    )
    assert.ok(step)
    now = step.likeness
  }
  assert.ok(before > 3, `${before}`)
  assert.ok(farthest() < 0.25, `${farthest()} mm`)
})

test('a mesh says where the skin goes, without a picture', () => {
  const head = madeUpHead(),
    wanted = Float64Array.from([0, 1, 1.5, 0, 0, 0, 0.01, 1, 1.2]),
    goal = head.shape(wanted)
  let now = new Float64Array(9)
  for (let round = 0; round < 3; round++) {
    const pulls = Array.from({length: head.count}, (_, i) => ({
      at: {vertices: [i, i, i], weights: [1, 0, 0]},
      to: [goal[3 * i], goal[3 * i + 1], goal[3 * i + 2]],
      along: [[1, 0, 0, 1e4], [0, 1, 0, 1e4], [0, 0, 1, 1e4]],
    }))
    now = sculptStep(
      {patches: head.patches, mean: head.mean, mirror: head.mirror, basis: head.basis, center: [0, 0, 0],
        state: addLikeness(head.patches, head.state(), now), positions: head.shape(now)},
      [], now, LOOSE, pulls,
    ).likeness
  }
  const far = 1000 * Math.max(...head.shape(now).map((v, i) => Math.abs(v - goal[i])))
  assert.ok(far < 0.25, `${far} mm`)
})

test('a scan of any size and side is laid over the head by pairs of points', () => {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 2, -1).normalize(), 2.6),
    move = new Vector3(3, -1, 0.5)
  const pairs = [[0, 0, 0], [1, 0, 0], [0, 2, 0], [0, 0, 3], [1, 1, 1]].map((p, i) => [
    p,
    new Vector3(...p).applyQuaternion(turn).multiplyScalar(0.01).add(move).toArray(),
    1 + i,
  ])
  const found = placeOver(pairs)
  assert.ok(Math.abs(found.scale - 0.01) < 1e-9)
  assert.ok(found.turn.angleTo(turn) < 1e-5)
  assert.ok(found.move.distanceTo(move) < 1e-7)
})

test('meshes are joined, and their open edge is known', () => {
  assert.ok(isMesh({name: 'Head.GLB'}) && isMesh({name: 'a.obj'}) && !isMesh({name: 'glb.png'}))
  const box = new Mesh(new BoxGeometry(2, 2, 2)),
    holder = new Group()
  box.position.x = 5
  holder.add(box)
  const whole = joined(holder)
  assert.equal(whole.positions.length, 3 * 8)
  assert.equal(whole.triangles.length, 3 * 12)
  const above = new Vector3(5.2, 1.5, 0.1)
  const hit = surfaceOf(whole).nearest(above, 1)
  assert.ok(Math.abs(hit.distance - 0.5) < 1e-6)
  assert.ok(Math.abs(Math.abs(hit.normal.y) - 1) < 1e-6)
  assert.equal(hit.open, false)
  assert.equal(surfaceOf(whole).nearest(above, 0.1), null)
  const cut = {...whole, triangles: whole.triangles.filter((_, i) => {
    const t = 3 * Math.floor(i / 3)
    return ![0, 1, 2].every(k => whole.positions[3 * whole.triangles[t + k] + 1] < 0)
  })}
  assert.equal(surfaceOf(cut).nearest(new Vector3(6.3, -0.9, 0), 1).open, true)
})

test('without a word from the pictures a likeness goes back to none', () => {
  const head = madeUpHead(),
    now = Float64Array.from([0, 1, 1.5, 0, 0, 0, 0.01, 1, 1.2])
  const step = sculptStep(
    {patches: head.patches, mean: head.mean, mirror: head.mirror, basis: head.basis, center: [0, 0, 0],
      state: addLikeness(head.patches, head.state(), now), positions: head.shape(now)},
    [],
    now,
  )
  assert.ok(step.likeness.every(v => Math.abs(v) < 1e-3), `${step.likeness}`)
})

/** Dark lines on skin, moved by `dx`, `dy` pixels, in light of some strength. */
function lines(dx, dy, light) {
  const size = 400,
    data = new Uint8ClampedArray(4 * size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [u, v] = [x - dx - 200, y - dy - 200]
      const near = Math.min(
        Math.abs(Math.hypot(u, v) - 70),
        Math.abs(v - 0.2 * u) + (Math.abs(u) > 55 ? 99 : 0),
        Math.abs(u + 0.3 * v) + (Math.abs(v) > 40 ? 99 : 0),
      )
      const shade = light * (1 - 0.6 * Math.exp(-((near / 3) ** 2)))
      data.set([210 * shade, 160 * shade, 140 * shade, 255], 4 * (y * size + x))
    }
  return {width: size, height: size, data}
}
test('edges tell how far a picture is off, whatever its light, and flat skin tells nothing', () => {
  const all = new Uint8Array(400 * 400).fill(1)
  const found = findShifts(lines(0, 0, 1), lines(4, -3, 0.75), all, all)
  let [sum, x, y] = [0, 0, 0]
  for (const s of found) {
    const sure = Math.min(s.along[0][2], s.along[1][2])
    sum += sure
    x += sure * s.dx
    y += sure * s.dy
  }
  assert.ok(sum > 1)
  assert.ok(Math.abs(x / sum - 4) < 0.8, `${x / sum}`)
  assert.ok(Math.abs(y / sum + 3) < 0.8, `${y / sum}`)
  const corner = found.filter(s => Math.hypot(s.x - 200, s.y - 200) > 130)
  const loud = Math.max(...found.map(s => s.along[0][2]))
  assert.ok(corner.every(s => Math.max(s.along[0][2], s.along[1][2]) < 0.35 * loud))
})

test('an upper lid that stands further open comes down that much more, and the lower one stays', () => {
  const HEAD = 24049,
    anchor = new Float32Array(3 * HEAD).fill(9)
  const lids = {}
  const put = (v, x, y) => anchor.set([x / 1000, 1.6 + y / 1000, 0.1], 3 * v)
  for (const [s, side] of ['l', 'r'].entries()) {
    const at = i => (s ? -1 : 1) * (20 + 2 * i)
    lids[`crv_eyelid_upper_${side}`] = Array.from({length: 11}, (_, i) => (put(100 * s + i, at(i), 9), 100 * s + i))
    lids[`crv_eyelid_lower_${side}`] = Array.from({length: 11}, (_, i) => (put(100 * s + 20 + i, at(i), 0), 100 * s + 20 + i))
    for (let i = 0; i < 11; i++) {
      put(100 * s + 40 + i, at(i), 13)
      put(100 * s + 60 + i, at(i), 25)
    }
  }
  const delta = new Float32Array(3 * (JOINTS + HEAD))
  // Only the left eye is open wider, by 1 mm.
  for (let i = 0; i < 11; i++) delta[3 * (JOINTS + i) + 1] = 0.1
  const extra = new Map(widerLids(anchor, name => lids[name])(delta).map(([j, side, by]) => [(j - 1) / 3 - JOINTS, [side, by]]))
  assert.ok(Math.abs(extra.get(5)[1] - 0.1) < 1e-6)
  assert.equal(extra.get(5)[0], 'l')
  assert.ok(extra.get(45)[1] > 0.02 && extra.get(45)[1] < 0.09)
  for (const v of [25, 65, 105, 125]) assert.equal(extra.get(v), undefined)
})
