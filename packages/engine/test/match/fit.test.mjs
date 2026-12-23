import assert from 'node:assert/strict'
import test from 'node:test'
import {fitOutlines, gridHeight, gridTop, PARTS, ROWS} from '../../src/match/body.ts'
import {fitFace, alignPoints, pointErrors} from '../../src/match/face.ts'
import {CHIN, SKIN_POINTS, TOP} from '../../src/match/face-points.ts'
import {project, silhouette} from '../../src/match/project.ts'
import {solve} from '../../src/match/solve.ts'

const variable = (key, start, spread, step = 0.05 * spread) => ({
  key,
  start,
  spread,
  step,
  min: start - 4 * spread,
  max: start + 4 * spread,
})

test('the solver finds what the residuals determine and leaves the rest alone', () => {
  const {values, known} = solve(
    {
      variables: [variable('a', 0, 1), variable('b', 5, 1), variable('c', 7, 1)],
      residuals: ([a, b]) => Float64Array.of(100 * (a - 0.8), 100 * (a + b - 5.2)),
    },
    8,
  )
  assert.ok(Math.abs(values[0] - 0.8) < 0.01)
  assert.ok(Math.abs(values[1] - 4.4) < 0.01)
  assert.equal(values[2], 7)
  assert.ok(known[0] > 0.95 && known[1] > 0.95)
  assert.equal(known[2], 0)
})

test('the solver respects limits, and linked variables follow each other', () => {
  const variables = [{...variable('a', 0, 1), max: 0.5}, variable('b', 0, 1)]
  const {values} = solve(
    {variables, residuals: ([a]) => Float64Array.of(50 * (a - 2)), links: [{first: 0, second: 1, a: 100, b: 100}]},
    8,
  )
  assert.equal(values[0], 0.5)
  assert.ok(Math.abs(values[1] - 0.5) < 0.01)
})

test('a solver that cannot improve keeps its start', () => {
  const {values} = solve({variables: [variable('a', 1, 1)], residuals: ([a]) => Float64Array.of(a === 1 ? 1 : 5)}, 5)
  assert.deepEqual(values, [1])
})

/** Stacked elliptic rings: a body of head, chest, waist and hips whose half widths are the values. */
function puppet() {
  const levels = [0, 0.15, 0.45, 0.6, 0.75, 1, 1.25, 1.42, 1.55, 1.7],
    around = 32
  const triangles = []
  for (let l = 0; l + 1 < levels.length; l++)
    for (let k = 0; k < around; k++) {
      const [a, b] = [l * around + k, l * around + ((k + 1) % around)]
      triangles.push(a, b, a + around, b, b + around, a + around)
    }
  const parts = new Uint8Array(levels.length * around).fill(PARTS.indexOf('torso'))
  const pose = ([height, chest, waist, hip]) => {
    const radii = [0.09, 0.1, 0.13, 0.15, hip, waist, chest, 0.07, 0.09, 0.05]
    const out = new Float32Array(3 * parts.length)
    for (const [l, y] of levels.entries())
      for (let k = 0; k < around; k++) {
        const t = (2 * Math.PI * k) / around
        out.set([radii[l] * Math.cos(t), (y * height) / 1.7, 0.7 * radii[l] * Math.sin(t)], 3 * (l * around + k))
      }
    return out
  }
  return {triangles, parts, pose, orbit: azimuth => ({azimuth, target: [0, 0.85, 0], distance: 5.7})}
}

test('the outlines of front and side give the measurements back', () => {
  const model = puppet(),
    truth = [1.7, 0.2, 0.13, 0.21],
    width = 200
  const place = {scale: ROWS / 1.7, x: width / 2, y: gridTop + ROWS / 2}
  const outline = (values, azimuth) =>
    silhouette(project(model.pose(values), model.orbit(azimuth), place), model.triangles, width, gridHeight)
  const start = [1.7, 0.17, 0.15, 0.18]
  const variables = [
    {...variable('height', 1.7, 0.001), min: 1.7, max: 1.7},
    ...['chest', 'waist', 'hip'].map((key, i) => variable(key, start[i + 1], 0.04, 0.004)),
  ]
  const views = [0, 90].map(azimuth => ({
    name: String(azimuth),
    azimuth,
    width,
    height: gridHeight,
    wanted: outline(truth, azimuth),
    bare: null,
    hair: null,
    draped: null,
    weight: 1,
    anchors: [],
  }))
  const worn = views.map(({azimuth}) => ({mask: outline(start, azimuth), bare: null, same: null, placement: place}))
  const fit = fitOutlines({...model, changes: new Map()}, variables, views, worn, {rounds: 8, trust: 1})
  for (const [i, value] of truth.entries())
    assert.ok(Math.abs(fit.values[i] / value - 1) < 0.03, `${variables[i].key}: ${fit.values[i]} for ${value}`)
  assert.ok(fit.known[1] > 0.5 && fit.known[3] > 0.5)
})

test('rows hidden by a skirt say nothing about the hips', () => {
  const model = puppet(),
    width = 200,
    place = {scale: ROWS / 1.7, x: width / 2, y: gridTop + ROWS / 2}
  const outline = values =>
    silhouette(project(model.pose(values), model.orbit(0), place), model.triangles, width, gridHeight)
  const start = [1.7, 0.17, 0.15, 0.18]
  const variables = [
    {...variable('height', 1.7, 0.001), min: 1.7, max: 1.7},
    ...['chest', 'waist', 'hip'].map((key, i) => variable(key, start[i + 1], 0.04, 0.004)),
  ]
  const view = {name: 'front', azimuth: 0, width, height: gridHeight, wanted: outline([1.7, 0.2, 0.15, 0.3])}
  const fit = fitOutlines(
    model,
    variables,
    [{...view, bare: null, hair: null, draped: [0.42, 0.75], weight: 1, anchors: []}],
    [{mask: outline(start), bare: null, same: null, placement: place}],
    {rounds: 6, trust: 1},
  )
  assert.ok(Math.abs(fit.values[1] / 0.2 - 1) < 0.05)
  assert.ok(Math.abs(fit.values[3] / 0.18 - 1) < 0.08, `hip ${fit.values[3]}`)
  assert.ok(fit.trust[0].some(({reason}) => reason === 'skirt'))
})

/** Points spread over half a ball; `wide` stretches it and `long` lowers what is below the middle. */
const ball = Array.from({length: SKIN_POINTS}, (_, i) => {
  const t = i * 2.399963,
    r = 0.95 * Math.sqrt((i + 0.5) / SKIN_POINTS)
  return [0.08 * r * Math.cos(t), 0.09 * r * Math.sin(t), 0.08 * Math.sqrt(1 - r * r)]
})
ball[TOP] = [0, 0.04, 0.07]
ball[CHIN] = [0, -0.085, 0.04]
const shapeOf = ([wide, long]) =>
  Float32Array.from(ball.flatMap(([x, y, z]) => [x * (1 + wide / 200), y < 0 ? y * (1 + long / 200) : y, z]))

test('face sliders are found from points whatever the size, place and turn of the picture', () => {
  const truth = shapeOf([40, -30]),
    turn = 0.1
  const points = ball.map((_, i) => {
    const [x, y, z] = truth.subarray(3 * i, 3 * i + 3)
    const [u, d] = [x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn)]
    const k = 4000 / (1 - 0.6 * d)
    return [700 + u * k, 500 - y * k]
  })
  const attached = ball.map((_, i) => ({vertices: [i, i, i], weights: [1, 0, 0]}))
  const fit = fitFace(
    {shape: shapeOf, center: [0, 0, 0], changes: new Map()},
    [variable('wide', 0, 45, 20), variable('long', 0, 45, 20)],
    [{name: 'face', face: {points, turn: 6}, azimuth: 0, weight: 1, points: attached}],
    6,
  )
  assert.ok(Math.abs(fit.values[0] - 40) < 5, `wide ${fit.values[0]}`)
  assert.ok(Math.abs(fit.values[1] + 30) < 5, `long ${fit.values[1]}`)
})

test('points are compared after size, place and tilt are taken out', () => {
  const wanted = ball.map(([x, y]) => [1000 * x, 1000 * y])
  const [c, s] = [2 * Math.cos(0.2), 2 * Math.sin(0.2)]
  const drawn = wanted.map(([x, y]) => [30 + c * x - s * y, 40 + s * x + c * y])
  const aligned = alignPoints(wanted, drawn)
  assert.ok(pointErrors({points: wanted}, aligned).all < 1e-6)
  assert.ok(pointErrors({points: wanted}, aligned).cost < 1e-6)
  aligned[1] = [aligned[1][0] + 10, aligned[1][1]]
  const {features} = pointErrors({points: wanted}, aligned)
  assert.ok(features.nose > 0.1)
  assert.ok(features.jaw < 1e-6)
})
