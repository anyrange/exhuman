import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rig } from '../../scripts/qa/shape.mjs'
import { stateFor } from '../../src/app/runtime.js'
import { calculate } from '../../src/app/models.js'
import { applySurveyCorrection } from '../../src/survey/correct.js'
const body = await rig()
test('A shoulder adjustment leaves every toe, ankle and foot joint in place', () => {
  const base = body.fitter.fit(body.presets.asian)
  const corrected = applySurveyCorrection(body, base, { survey: { shoulderSpan: 20, shoulderLevel: 6 } })
  let toes = 0,
    hands = 0
  for (const [i, name] of body.jointNames.entries()) {
    const p = base.joints.slice(3 * i, 3 * i + 3),
      q = corrected.joints.slice(3 * i, 3 * i + 3)
    if (/toe|^foot_|^ankle_|^ball_/.test(name)) {
      assert.deepEqual(q, p, name)
      toes++
    } else if (/^(?:middle|ring|index|thumb|pinky|hand)_/.test(name)) {
      assert.ok(Math.abs(Math.abs(p[0] - q[0]) - 0.01) < 1e-6 && Math.abs(q[1] - p[1] - 0.006) < 1e-6, name)
      hands++
    }
  }
  assert.ok(toes >= 12 && hands >= 100)
})

import { survey, surveyTargets, measureSurvey, surveyReport } from '../../src/survey/index.js'
import { frame } from '../../src/survey/slices.js'

test('AIST p5, median and p95 round-trip all static rows and reject extrapolation', () => {
  assert.equal(survey.length, 50)
  assert.equal(new Set(survey.map((x) => x.id)).size, 50)
  const targets = surveyTargets()
  for (const r of survey) {
    if (r.status === 'unsupported') {
      assert.equal(targets[r.id], null)
      continue
    }
    for (const [p, value] of [
      [5, r.p5],
      [50, r.median],
      [95, r.p95],
    ]) {
      assert.ok(Math.abs(surveyTargets({ percentile: p })[r.id] - value) < 1e-8, r.key)
    }
    const t = (1540 - 1511.6) / (1581 - 1511.6)
    const target = r.unit === 'deg' ? r.median : r.p5 + (r.median - r.p5) * t
    assert.ok(Math.abs(targets[r.id] - target) < 1e-8)
  }
  assert.throws(() => surveyTargets(99), RangeError)
  assert.throws(() => surveyTargets({ height: 1750 }), RangeError)
})

test('A rotated polygonal section recovers the same taut-tape perimeter', () => {
  const vertices = [],
    edges = [],
    p = [],
    n = 200
  const angle = 0.73,
    s = Math.sin(angle),
    c = Math.cos(angle),
    radius = 0.067
  for (let i = 0; i < n; i++) {
    const x = radius * Math.cos((2 * Math.PI * i) / n),
      z = radius * Math.sin((2 * Math.PI * i) / n)
    for (const y of [-0.3, 0.3]) {
      vertices.push(vertices.length)
      p.push(x * c - y * s, x * s + y * c, z)
    }
    edges.push(2 * i, 2 * i + 1)
  }
  const cut = frame({ vertices, edges }, p, [0, 0, 0], [-s, c, 0], [c, s, 0]).cut(12)
  assert.ok(Math.abs(cut.width - 134) < 1e-8)
  assert.ok(Math.abs(cut.depth - 134) < 1e-8)
  assert.ok(Math.abs(cut.girth - 2 * radius * n * 1000 * Math.sin(Math.PI / n)) < 1e-8)
})

test('The fitted Petite has 42 supported estimates against the survey reference', () => {
  const model = calculate(body, stateFor('asian','epic')),
    rows = surveyReport(body, model)
  const supported = rows.filter((r) => r.status !== 'unsupported')
  const mm = supported.filter((r) => r.unit === 'mm')
  assert.equal(supported.length, 42)
  assert.equal(mm.length, 39)
  assert.equal(rows.filter((r) => r.value === null && r.delta === null && r.target === null).length, 8)
  assert.ok(mm.every((r) => Number.isFinite(r.value)))
  for (const r of supported) assert.equal(r.delta, r.value - r.target)
  const expected = {12:1688.47,62:881.14,63:636.43,85:947.30,95:492.55,66:320.08,101:208.35,78:237.75}
  for (const r of mm) if (r.id in expected) assert.ok(Math.abs(r.value - expected[r.id]) < 0.02, r.key)
  const bind = measureSurvey(body, model, { space: 'bind' })
  assert.ok(Math.abs(bind[12] - model.stature * 10) < 0.001)
  assert.ok(Math.abs(bind[12] - 1540) > 0.1)
  assert.throws(() => measureSurvey(body, model, { space: 'foo' }), RangeError)
  assert.equal(body.evaluate({}, 'a', { reference: true }).rest.surveyCorrection, undefined)
})

import { neckSections, shapeNeck } from '../../src/survey/neck.js'
test('Independent profile offsets stay on their side of the neck and fade before the jaw, arms and torso', () => {
  const { anchor } = body
  for (const [key, , limit] of neckSections) {
    if (key === 'napeSlope' || key === 'trapezius') continue
    const p = anchor.slice()
    shapeNeck(anchor, p, { [key]: limit })
    let peak = 0
    const front = key.startsWith('throat') || key.endsWith('Chest')
    for (let i = 0; i < p.length; i += 3) {
      const d = p[i + 2] - anchor[i + 2]
      if (!d) continue
      assert.equal(p[i], anchor[i])
      assert.equal(p[i + 1], anchor[i + 1])
      assert.ok(Math.abs(p[i]) < 0.18 && p[i + 1] > (key === 'shoulderBlade' ? 1.27 : 1.3) && p[i + 1] < (front ? 1.495 : 1.565), key)
      assert.ok(front ? d > 0 && anchor[i + 2] > 0 : d < 0 && anchor[i + 2] < 0, key)
      peak = Math.max(peak, Math.abs(d))
    }
    assert.ok(peak > 0.005 && peak <= limit * 0.001 + 1e-7, key)
  }
})

test('Nape slope opens the back vertically and trapezius height lifts both shoulder crests', () => {
  const { anchor } = body
  const slope = anchor.slice(), crest = anchor.slice()
  shapeNeck(anchor, slope, { napeSlope: 15 })
  shapeNeck(anchor, crest, { trapezius: 22 })
  const dy = (p, id) => p[3 * id + 1] - anchor[3 * id + 1]
  assert.ok(dy(slope, 3028) - dy(slope, 2965) > 0.018)
  for (const [inner, outer] of [[11547, 5962], [17592, 3012]]) {
    assert.ok(dy(crest, inner) - dy(crest, outer) > 0.01)
  }
  for (let i = 0; i < anchor.length; i += 3) {
    assert.equal(crest[i + 2], anchor[i + 2])
    if (anchor[i + 1] > 1.55 || anchor[i + 1] < 1.26 || Math.abs(anchor[i]) >= 0.18 || anchor[i + 2] > 0.052) {
      for (const p of [slope, crest]) for (let j = i; j < i + 3; j++) assert.equal(p[j], anchor[j])
    }
  }
})
