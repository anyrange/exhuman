import test from 'node:test'
import assert from 'node:assert/strict'
import {
  eyesAndLids,
  feetOnFloor,
  garmentFloating,
  garmentThroughGarment,
  hairInHead,
  handsInside,
  lipsCross,
  skinThroughGarment,
} from '../../src/qa/checks.ts'
import {pointsInside, pointsOver, vertexAreas, visible} from '../../src/qa/mesh.ts'
import {regionName, regionOfJoint, skinRegions} from '../../src/qa/regions.ts'
import {alongSkin} from '../../src/qa/scene.ts'
import {exportNotes, outfit, outOfFrame, targetsMissed, unusualProportions} from '../../src/qa/state.ts'

/** An open tube around the y axis, seen from outside. `radius` may change with the height and the angle. */
function tube({radius, bottom = 0, top = 1, x = 0, around = 48, rows = 40}) {
  const positions = [],
    normals = [],
    indices = []
  for (let row = 0; row <= rows; row++)
    for (let i = 0; i < around; i++) {
      const angle = (2 * Math.PI * i) / around,
        y = bottom + ((top - bottom) * row) / rows,
        r = typeof radius === 'function' ? radius(y, angle) : radius
      positions.push(x + r * Math.sin(angle), y, r * Math.cos(angle))
      normals.push(Math.sin(angle), 0, Math.cos(angle))
      if (row === rows) continue
      const a = row * around + i,
        b = row * around + ((i + 1) % around)
      indices.push(a, b, b + around, a, b + around, a + around)
    }
  return {
    surface: {positions: Float32Array.from(positions), indices: Uint32Array.from(indices)},
    normals: Float32Array.from(normals),
  }
}

const join = (...meshes) => {
  const positions = [],
    normals = [],
    indices = []
  for (const mesh of meshes) {
    const first = positions.length / 3
    positions.push(...mesh.surface.positions)
    normals.push(...mesh.normals)
    indices.push(...Array.from(mesh.surface.indices, i => i + first))
  }
  return {
    surface: {positions: Float32Array.from(positions), indices: Uint32Array.from(indices)},
    normals: Float32Array.from(normals),
  }
}

/** A trunk with everything a check reads, and nothing worn. */
function scene(body = tube({radius: 0.15}), overrides = {}) {
  const count = body.surface.positions.length / 3
  return {
    skin: {
      ...body,
      areas: vertexAreas(body.surface),
      regions: [
        {part: 'waist', side: null},
        {part: 'hand', side: 'left'},
      ],
      region: new Uint8Array(count),
    },
    core: body.surface,
    wrists: [
      [9, 9, 9],
      [9, 9, 9],
    ],
    worn: [],
    hair: null,
    eyes: [],
    lashes: null,
    lips: null,
    floor: 0,
    pose: {name: 'a', amount: 100, angles: {}},
    ...overrides,
  }
}

const garment = (mesh, more = {}) => ({
  ...mesh,
  name: 'Tee',
  ref: 'plainTee',
  type: 'tourTee',
  slot: 'top',
  jewelry: false,
  ease: 0,
  ...more,
})
const codes = findings => findings.map(({code}) => code)

test('vertex areas add up to the area of the surface', () => {
  const {surface} = tube({radius: 0.2, around: 96})
  const total = vertexAreas(surface).reduce((sum, area) => sum + area, 0)
  assert.ok(Math.abs(total - 2 * Math.PI * 0.2) < 0.002, `got ${total}`)
})

test('points over a surface are found with their depth, and points beside its edge are not', () => {
  const skin = tube({radius: 0.15}),
    sleeve = tube({radius: 0.147, bottom: 0.4, top: 0.6})
  const found = pointsOver(skin, sleeve.surface, {reach: 0.012, least: 0.0005})
  assert.ok(found.length > 0)
  for (const {vertex, depth} of found) {
    assert.ok(Math.abs(depth - 0.003) < 0.0005)
    const y = skin.surface.positions[3 * vertex + 1]
    assert.ok(y > 0.39 && y < 0.61)
  }
})

test('points inside a closed surface are found, points outside are not', () => {
  const body = tube({radius: 0.15}).surface
  const found = pointsInside([0.14, 0.5, 0, 0.16, 0.5, 0, 0.05, 0.5, 0], body, {reach: 0.05, least: 0.003})
  assert.deepEqual(
    found.map(({vertex}) => vertex),
    [0],
  )
})

test('a point is visible until something stands in front of it from every side', () => {
  const body = tube({radius: 0.15}).surface,
    shell = tube({radius: 0.2, bottom: -2, top: 3}).surface
  assert.equal(visible([0, 0.5, 0.15], [0, 0, 1], [body]), true)
  assert.equal(visible([0, 0.5, 0.15], [0, 0, 1], [body, shell]), false)
})

test('skin under a well fitted garment is no finding', () => {
  assert.deepEqual(skinThroughGarment(scene(undefined, {worn: [garment(tube({radius: 0.156, bottom: 0.2, top: 0.8}))]})), [])
})

test('skin that comes through a garment is reported with its region, area, depth and a fix', () => {
  const tight = tube({radius: (y, angle) => (y > 0.4 && y < 0.6 && Math.cos(angle) > 0.8 ? 0.147 : 0.156), bottom: 0.2, top: 0.8})
  const [finding, ...rest] = skinThroughGarment(scene(undefined, {worn: [garment(tight)]}))
  assert.equal(rest.length, 0)
  assert.equal(finding.code, 'skin-through-garment')
  assert.equal(finding.severity, 'error')
  assert.equal(finding.where, 'waist')
  assert.match(finding.got, /^\d+(\.\d)? cm2, 3 mm deep$/)
  assert.match(finding.fix, /^exh clothing\.fit plainTee ease=\d+$/)
})

test('skin that another garment hides is no finding', () => {
  const tight = tube({radius: 0.147, bottom: 0.4, top: 0.6}),
    coat = tube({radius: 0.17, bottom: -2, top: 3})
  assert.deepEqual(
    skinThroughGarment(scene(undefined, {worn: [garment(coat, {slot: 'coat', ref: 'coat'}), garment(tight)]})),
    [],
  )
})

test('an inner garment that comes through the outer one is reported', () => {
  const outer = garment(tube({radius: 0.165, bottom: 0.2, top: 0.8}), {name: 'Knit', ref: 'knitCrew'}),
    inner = garment(
      tube({radius: (y, angle) => (y > 0.45 && y < 0.6 && Math.cos(angle) > 0.7 ? 0.17 : 0.158), bottom: 0.2, top: 0.8}),
      {name: 'Skirt', ref: 'skirt', slot: 'bottom'},
    )
  const [finding] = garmentThroughGarment(scene(undefined, {worn: [outer, inner]}))
  assert.equal(finding.message, 'Skirt comes through Knit')
  assert.match(finding.fix, /^exh clothing\.fit knitCrew ease=/)
})

test('layers in either order are fine, and so are belts in their loops', () => {
  const a = tube({radius: 0.165, bottom: 0.2, top: 0.8}),
    b = tube({radius: 0.158, bottom: 0.2, top: 0.8})
  assert.deepEqual(garmentThroughGarment(scene(undefined, {worn: [garment(a), garment(b)]})), [])
  assert.deepEqual(garmentThroughGarment(scene(undefined, {worn: [garment(b), garment(a)]})), [])
  const wavy = tube({radius: (_y, angle) => 0.165 + 0.004 * Math.sin(6 * angle), bottom: 0.45, top: 0.5})
  assert.deepEqual(garmentThroughGarment(scene(undefined, {worn: [garment(wavy, {slot: 'belt'}), garment(a)]})), [])
})

test('a top that stands out in the opening of a shirt is not under it the wrong way round', () => {
  // The shirt lies inside the tee but for a few points, as at the front edges of an open shirt.
  const shirt = tube({radius: (y, angle) => (y > 0.45 && y < 0.55 && Math.cos(angle) > 0.8 ? 0.17 : 0.158), bottom: 0.2, top: 0.8}),
    tee = garment(tube({radius: 0.165, bottom: 0.2, top: 0.8}), {type: 'crewTee', ref: 'crewTee'})
  const worn = type => scene(undefined, {worn: [garment(shirt, {name: 'Shirt', ref: type, type}), tee]})
  assert.deepEqual(garmentThroughGarment(worn('openShirt')), [])
  // Garments without a known order are still taken as they lie.
  assert.equal(garmentThroughGarment(worn('tourTee'))[0].message, 'Shirt comes through Tee')
})

test('a garment that stands off the body floats, one with a loose hem does not', () => {
  const loose = tube({radius: y => 0.155 + 0.25 * (0.8 - y), bottom: 0.2, top: 0.8}),
    wide = tube({radius: 0.2, bottom: 0.2, top: 0.8})
  assert.deepEqual(garmentFloating(scene(undefined, {worn: [garment(loose)]})), [])
  assert.deepEqual(codes(garmentFloating(scene(undefined, {worn: [garment(wide)]}))), ['garment-floating'])
})

test('the soles are held against the floor', () => {
  assert.deepEqual(feetOnFloor(scene()), [])
  assert.deepEqual(codes(feetOnFloor(scene(undefined, {floor: 0.02}))), ['feet-below-floor'])
  assert.deepEqual(codes(feetOnFloor(scene(undefined, {floor: -0.02}))), ['feet-above-floor'])
})

/** A trunk and an upright tube for a hand beside it. */
function withHand(x) {
  const trunk = tube({radius: 0.15}),
    body = join(trunk, tube({radius: 0.03, x, bottom: 0.45, top: 0.6, around: 24, rows: 16})),
    drawn = scene(body)
  drawn.skin.region.fill(1, trunk.surface.positions.length / 3)
  return {...drawn, core: trunk.surface}
}

test('a hand inside the body is reported with the way out, one beside it is not', () => {
  assert.deepEqual(handsInside(withHand(0.19)), [])
  const [finding] = handsInside({...withHand(0.16), pose: {name: 'a', amount: 100, angles: {upperarm_l: [0, 12, 3]}}})
  assert.equal(finding.code, 'hand-in-body')
  assert.equal(finding.where, 'left hand')
  // It replaces the rotation that is there, so it starts from it.
  const [, y, z] = /upperarm_l --rotation 0,(-?\d+),(-?\d+)$/.exec(finding.fix)
  assert.ok(Number(y) < 8)
  assert.equal(z, '3')
})

test('a hand under a skirt is reported, a hand in its own sleeve is not', () => {
  const skirt = garment(tube({radius: 0.245, bottom: 0.2, top: 0.8}), {name: 'Skirt', slot: 'bottom'}),
    sleeve = garment(tube({radius: 0.036, x: 0.2, bottom: 0.4, top: 0.7}))
  assert.deepEqual(codes(handsInside({...withHand(0.2), worn: [skirt]})), ['hand-in-garment'])
  assert.deepEqual(handsInside({...withHand(0.2), worn: [sleeve]}), [])
})

test('hair may touch the skin but not run through it', () => {
  const strands = x => {
    const positions = []
    for (let strand = 0; strand < 40; strand++)
      for (let i = 0; i < 12; i++) positions.push(x * Math.sin(strand), 0.9 - 0.05 * i, x * Math.cos(strand))
    return {positions: Float32Array.from(positions), points: 12}
  }
  assert.deepEqual(hairInHead(scene(undefined, {hair: strands(0.152)})), [])
  assert.deepEqual(codes(hairInHead(scene(undefined, {hair: strands(0.14)}))), ['hair-in-head'])
})

test('an eyeball in front of its lid and lashes in the eyeball are reported', () => {
  const eye = {...tube({radius: 0.012, bottom: -0.01, top: 0.01}), side: 'left'}
  const lid = radius => scene(tube({radius, bottom: -0.02, top: 0.02}), {eyes: [eye]})
  assert.deepEqual(eyesAndLids(lid(0.0125)), [])
  assert.deepEqual(codes(eyesAndLids(lid(0.011))), ['eyelid-in-eye'])
  const lashes = Float32Array.from({length: 60}, (_, i) => [0, 0, 0.011][i % 3])
  assert.deepEqual(codes(eyesAndLids({...lid(0.0125), lashes})), ['lashes-in-eye'])
})

test('lips that pass through each other are reported', () => {
  const lower = tube({radius: 0.02, bottom: -0.02, top: 0.02}),
    upper = radius => tube({radius, bottom: -0.015, top: 0.015})
  const mouth = radius => {
    const body = join(lower, upper(radius)),
      split = lower.surface.positions.length / 3
    return scene(body, {
      lips: {lower: lower.surface.indices, upper: body.surface.indices.filter(i => i >= split)},
    })
  }
  assert.deepEqual(lipsCross(mouth(0.0205)), [])
  assert.deepEqual(codes(lipsCross(mouth(0.018))), ['lips-cross'])
})

test('distance along the skin does not jump over a gap', () => {
  // Two strips, 1 mm apart, joined at one end.
  const positions = [],
    indices = []
  for (let i = 0; i <= 10; i++) positions.push(i * 0.001, 0, 0, i * 0.001, 0.001, 0)
  for (let i = 0; i <= 10; i++) positions.push(i * 0.001, 0.002, 0, i * 0.001, 0.003, 0)
  for (const start of [0, 22])
    for (let i = start; i < start + 20; i += 2) indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
  indices.push(1, 22, 3)
  const near = alongSkin({positions: Float32Array.from(positions), indices}, 20, 0.02)
  assert.ok(near.get(21) < 0.0011)
  assert.ok((near.get(43) ?? 1) > 0.015)
})

test('joints name their part of the body', () => {
  const name = joint => regionName(regionOfJoint(joint))
  assert.deepEqual(['upperarm_twist_01_l', 'index_02_r', 'spine_05', 'FACIAL_L_Eye', 'thigh_r', 'pelvis'].map(name), [
    'left upper arm',
    'right hand',
    'chest',
    'head',
    'right thigh',
    'hips',
  ])
  const {regions, ids} = skinRegions(['pelvis', 'hand_l'], {offsets: [0, 2, 3], jointIds: [0, 1, 1], weights: [0.4, 0.6, 1]})
  assert.deepEqual(
    [...ids].map(id => regionName(regions[id])),
    ['left hand', 'left hand'],
  )
})

test('missed targets tell what was asked and what came out', () => {
  assert.deepEqual(targetsMissed([{key: 'hip', metric: true, asked: 100, got: 100.4}]), [])
  const [finding] = targetsMissed([{key: 'hip', metric: true, asked: 140, got: 130.13}])
  assert.equal(finding.severity, 'warning')
  assert.equal(targetsMissed([{key: 'hip', metric: true, asked: 100, got: 99}])[0].severity, 'info')
  assert.equal(finding.got, '130.13 cm, asked 140 cm')
  assert.equal(finding.fix, 'exh body.set hip=130.13')
})

test('unusual proportions are only a note', () => {
  const body = {height: 170, waist: 70, hip: 95, inseam: 78, 'across-shoulder': 33}
  assert.deepEqual(unusualProportions(key => body[key]), [])
  const found = unusualProportions(key => ({...body, waist: 45})[key])
  assert.ok(found.length && found.every(({severity}) => severity === 'info'))
})

const item = (type, visible = true) => ({id: type + '-1', type, preset: type, name: type, visible, regions: {}})

test('the outfit: two in one place, one hidden without a reason, nothing worn', () => {
  assert.deepEqual(outfit([item('sandTop'), item('sandShorts')], true), [])
  assert.deepEqual(codes(outfit([item('tourTee'), item('hoodie'), item('cutoff')], true)), ['same-slot'])
  // An alternative for what is worn stays in the outfit on purpose.
  assert.deepEqual(outfit([item('tourTee'), item('hoodie', false), item('cutoff')], true), [])
  assert.deepEqual(codes(outfit([item('tourTee'), item('cutoff', false)], true)), ['garment-hidden', 'bare-bottom'])
  assert.deepEqual(codes(outfit([], true)), ['bare-top', 'bare-bottom'])
  assert.deepEqual(codes(outfit([item('tourTee')], false)), ['garment-hidden', 'bare-top', 'bare-bottom'])
})

test('what the front view cuts off is named by its side', () => {
  const view = {x: 0, y: 0.5, distance: 3, halfHeight: 0.25, halfWidth: 0.19}
  assert.deepEqual(outOfFrame(scene(), view), [])
  const [finding] = outOfFrame(scene(tube({radius: 0.15, top: 1.6})), view)
  assert.equal(finding.where, 'top')
})

test('exports: a bent pose and a heavy outfit are notes', () => {
  assert.deepEqual(exportNotes(scene(), 200_000), [])
  assert.deepEqual(codes(exportNotes(scene(undefined, {pose: {name: 'squat', amount: 100, angles: {}}}), 600_000)), [
    'export-pose',
    'export-heavy',
  ])
})
