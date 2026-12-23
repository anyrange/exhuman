// Cloth settling on synthetic meshes: a ball, sheets and tubes. Needs no assets.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {settleCloth} from '../../src/clothing/settle.ts'
import {settleFabric, settleRequest, settles, canSettle} from '../../src/clothing/settle-garment.ts'

const radius = 0.12
const silk = {density: 0.08, stretch: 900, bend: 3e-6, friction: 0.3}
const denim = {density: 0.4, stretch: 4000, bend: 4e-4, friction: 0.5}

/** A ball around the origin, its faces outwards. */
function ball(r = radius, rings = 24, around = 48) {
  const positions = [],
    indices = []
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j < around; j++) {
      const a = (Math.PI * i) / rings,
        b = (2 * Math.PI * j) / around
      positions.push(r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b))
    }
  const id = (i, j) => i * around + (j % around)
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < around; j++) {
      if (i) indices.push(id(i, j), id(i, j + 1), id(i + 1, j))
      if (i < rings - 1) indices.push(id(i, j + 1), id(i + 1, j + 1), id(i + 1, j))
    }
  return {positions, indices}
}

/** A level square sheet, its faces upwards. */
function sheet({size = 0.42, cells = 30, y = radius + 0.004} = {}) {
  const positions = [],
    indices = [],
    n = cells + 1
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) positions.push(size * (i / cells - 0.5), y, size * (j / cells - 0.5))
  for (let i = 0; i < cells; i++)
    for (let j = 0; j < cells; j++) {
      const a = i * n + j,
        b = a + n
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  return {positions, indices, n, id: (i, j) => i * n + j}
}

const heights = p => Array.from({length: p.length / 3}, (_, i) => p[3 * i + 1])
const lengthAt = (p, i) => Math.hypot(p[3 * i], p[3 * i + 1], p[3 * i + 2])
const distance = (p, a, b) => Math.hypot(...[0, 1, 2].map(k => p[3 * a + k] - p[3 * b + k]))

const body = ball()
const flat = sheet()
const drop = (options = {}) => settleCloth({...flat, body, fabric: () => silk, ...options})
const soft = drop()

test('a sheet over a ball hangs down around it and never enters it', () => {
  const {positions, stats} = soft
  // The ball is made of flat faces, which lie a little inside its radius.
  const inside = radius * (1 - Math.cos(Math.PI / 24))
  for (let i = 0; i < positions.length / 3; i++) assert.ok(lengthAt(positions, i) > radius - inside)
  assert.ok(stats.minGapMm >= 0.99, `gap ${stats.minGapMm}`)
  // The faces clear it as well, not only their corners.
  for (let i = 0; i < flat.indices.length; i += 3) {
    const middle = [0, 1, 2].map(k => [0, 1, 2].reduce((s, m) => s + positions[3 * flat.indices[i + m] + k] / 3, 0))
    assert.ok(Math.hypot(...middle) > radius - inside)
  }
  const y = heights(positions)
  assert.ok(y[flat.id(15, 15)] > radius - 0.002, 'the middle lies on the ball')
  for (const corner of [flat.id(0, 0), flat.id(0, 30), flat.id(30, 0), flat.id(30, 30)])
    assert.ok(y[corner] < -0.05, `a corner hangs at ${y[corner]}`)
})

test('cloth keeps its lengths while it falls', () => {
  assert.ok(soft.stats.stretchPercent < 10, `stretch ${soft.stats.stretchPercent}`)
  // Along the thread from the middle to the edge.
  let length = 0
  for (let j = 15; j < 30; j++) length += distance(soft.positions, flat.id(15, j), flat.id(15, j + 1))
  assert.ok(Math.abs(length / 0.21 - 1) < 0.04, `length ${length}`)
})

test('a stiff fabric bridges what a soft one falls into', () => {
  const stiff = drop({fabric: () => denim})
  const reach = p => {
    let sum = 0
    for (let k = 0; k <= 30; k++)
      for (const i of [flat.id(0, k), flat.id(30, k), flat.id(k, 0), flat.id(k, 30)]) sum += Math.hypot(p[3 * i], p[3 * i + 2])
    return sum / 124
  }
  assert.ok(reach(stiff.positions) > reach(soft.positions) + 0.01, `${reach(stiff.positions)} ${reach(soft.positions)}`)
})

test('cloth that the fit stretched over a bend shrinks back without passing through it', () => {
  // A cap close over the ball, pulled to nearly twice its cut: what a tight fit does over a bent knee.
  const cap = {...flat, positions: [...flat.positions]}
  for (let i = 0; i < cap.positions.length; i += 3) {
    const [x, , z] = flat.positions.slice(i, i + 3),
      way = Math.min(2.4, (1.9 * Math.hypot(x, z)) / radius),
      turn = Math.atan2(z, x),
      r = radius + 0.02
    cap.positions[i] = r * Math.sin(way) * Math.cos(turn)
    cap.positions[i + 1] = r * Math.cos(way)
    cap.positions[i + 2] = r * Math.sin(way) * Math.sin(turn)
  }
  const {positions} = settleCloth({...cap, cut: flat.positions, body, fabric: () => denim})
  for (let i = 0; i < positions.length / 3; i++)
    assert.ok(lengthAt(positions, i) > radius * Math.cos(Math.PI / 24), `vertex ${i} at ${lengthAt(positions, i)}`)
  // No part of it is left behind outside.
  assert.ok(positions[3 * flat.id(15, 15) + 1] < radius + 0.006)
})

test('pinned vertices stay exactly where they were, and hold the cloth', () => {
  const lone = ball(0.02)
  const pins = [flat.id(0, 0), flat.id(0, 30)]
  const {positions} = drop({pins, body: {positions: lone.positions.map((v, i) => (i % 3 === 1 ? v - 2 : v)), indices: lone.indices}})
  for (const i of pins) for (let k = 0; k < 3; k++) assert.equal(positions[3 * i + k], flat.positions[3 * i + k])
  const y = heights(positions)
  assert.ok(Math.min(...y) < -0.2, 'the free side falls')
  assert.ok(Math.min(...y) > -0.8, 'the sheet does not fall off')
})

test('fastened cloth stays and the rest hangs from it', () => {
  const far = {...body, positions: body.positions.map((v, i) => (i % 3 === 1 ? v - 3 : v))}
  const held = i => (i < flat.n ? 1 : 0)
  const {positions} = drop({body: far, held})
  for (let i = 0; i < flat.n; i++) assert.ok(Math.abs(positions[3 * i + 1] - flat.positions[3 * i + 1]) < 0.012)
  assert.ok(Math.min(...heights(positions)) < -0.2)
})

test('the same input settles to the same bits, also as the request of a garment', () => {
  assert.deepEqual(drop().positions, soft.positions)
  const physical = {weight: 120, warp: 60, weft: 60, shear: 30, bend: 20, friction: 30}
  const request = {
    type: 'pattern',
    positions: flat.positions,
    cut: flat.positions,
    indices: flat.indices,
    groups: [{name: 'whole', start: 0, count: flat.indices.length}],
    body,
    layers: [],
    physical: {whole: physical},
  }
  const settle = () => settleCloth(settleRequest(structuredClone(request)))
  const once = settle()
  assert.deepEqual(settle(), once)
  assert.ok(once.stats.meanMovementMm > 20)
})

test('two layers sewn at the rim stay together and keep their order', () => {
  const {n, indices} = flat,
    count = n * n
  const positions = [...flat.positions, ...flat.positions.map((v, i) => (i % 3 === 1 ? v + 0.004 : v))]
  const both = [...indices, ...indices.map(i => i + count)]
  const sewn = Array.from({length: 2 * count}, (_, i) => i)
  const rim = i => i % n === 0 || i % n === n - 1 || i < n || i >= count - n
  for (let i = 0; i < count; i++) if (rim(i)) sewn[i + count] = i
  const out = settleCloth({positions, indices: both, body, fabric: () => silk, sewn}).positions
  let apart = 0
  for (let i = 0; i < count; i++) apart = Math.max(apart, distance(out, i, i + count))
  assert.ok(apart < 0.012, `layers part by ${apart}`)
  // Where they lie on the ball, the upper layer is still the outer one.
  for (let i = 0; i < count; i++)
    if (Math.hypot(positions[3 * i], positions[3 * i + 2]) < 0.09)
      assert.ok(lengthAt(out, i + count) > lengthAt(out, i), `vertex ${i}`)
})

test('an upper garment rests on the one beneath it, not on the lining', () => {
  // A shell: an outer face 10 mm off the ball, and a lining that looks inwards.
  const outer = ball(radius + 0.01),
    lining = ball(radius + 0.004),
    count = outer.positions.length / 3
  const turned = []
  for (let i = 0; i < lining.indices.length; i += 3)
    turned.push(lining.indices[i] + count, lining.indices[i + 2] + count, lining.indices[i + 1] + count)
  const layer = {positions: [...outer.positions, ...lining.positions], indices: [...outer.indices, ...turned]}
  const top = sheet({y: radius + 0.016})
  const {positions} = settleCloth({...top, body, layers: [layer], fabric: () => silk})
  for (let i = 0; i < positions.length / 3; i++)
    assert.ok(lengthAt(positions, i) > (radius + 0.01) * Math.cos(Math.PI / 24) - 0.0015, `${lengthAt(positions, i)}`)
})

test('a button rides on the cloth without bending', () => {
  const button = {positions: [], indices: []},
    base = flat.positions.length / 3,
    around = 12
  // A small disc over a part of the sheet that will hang.
  button.positions.push(0.2, radius + 0.007, 0)
  for (let k = 0; k < around; k++) {
    const a = (2 * Math.PI * k) / around
    button.positions.push(0.2 + 0.006 * Math.cos(a), radius + 0.007, 0.006 * Math.sin(a))
    button.indices.push(base, base + 1 + ((k + 1) % around), base + 1 + k)
  }
  const positions = [...flat.positions, ...button.positions]
  const out = settleCloth({positions, indices: [...flat.indices, ...button.indices], body, fabric: () => silk}).positions
  for (let k = 1; k <= around; k++) {
    assert.ok(Math.abs(distance(out, base, base + k) - 0.006) < 1e-6)
    assert.ok(Math.abs(distance(out, base + 1, base + k) - distance(positions, base + 1, base + k)) < 1e-6)
  }
  assert.ok(out[3 * base + 1] < radius - 0.02, 'it went down with the cloth')
  let near = Infinity
  for (let i = 0; i < base; i++) near = Math.min(near, distance(out, base, i))
  assert.ok(near < 0.012, `it floats ${near} off the cloth`)
})

test('amount goes part of the way', () => {
  const none = drop({amount: 0}),
    half = drop({amount: 0.5})
  assert.ok(none.stats.maxMovementMm < 1e-6)
  assert.ok(half.stats.meanMovementMm > 0.3 * soft.stats.meanMovementMm)
  assert.ok(half.stats.meanMovementMm < 0.7 * soft.stats.meanMovementMm)
})

test('a sheet with a node at every vertex keeps the order of its vertices', () => {
  // As coarse as the nodes are apart: the solver numbers them its own way.
  const coarse = sheet({cells: 20, size: 0.4})
  const {positions} = settleCloth({...coarse, body, fabric: () => silk})
  for (let i = 0; i < coarse.n; i++)
    for (let j = 1; j < coarse.n; j++) {
      const d = distance(positions, coarse.id(i, j - 1), coarse.id(i, j))
      assert.ok(d > 0.012 && d < 0.026, `${i} ${j}: ${d}`)
    }
})

test('bad input says so', () => {
  assert.throws(() => settleCloth({positions: [], indices: [], body, fabric: () => silk}), /no cloth to settle/)
})

test('the fabric sliders span silk to leather', () => {
  const at = bend => settleFabric({weight: 200, warp: 60, weft: 60, shear: 40, bend, friction: 40})
  assert.ok(at(5).bend < 3e-6 && at(75).bend > 3e-4)
  assert.equal(at(5).density, 0.2)
  assert.ok(settles('hoodie') && settles('checkShirt') && !settles('longTee'))
  assert.ok(canSettle({type: 'custom', pattern: {}}) && !canSettle({type: 'boots'}))
})
