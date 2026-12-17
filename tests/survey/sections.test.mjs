import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rig } from '../../scripts/qa/shape.mjs'
import { project, calculate, presetsFor } from '../../src/app/models.js'

import {legacyDetail} from '../../src/survey/legacy.js'
const body = await rig()
const authored = () => ({...project('asian'), custom:true, detail:structuredClone(legacyDetail)})
test('The body fit has no joint rotations and its bind survives pose changes', () => {
  const state = project('asian')
  assert.ok(presetsFor('epic').includes('asian') && !presetsFor('momentum').includes('asian'))
  assert.deepEqual(state.angles, {})
  const bind = calculate(body, state).restPositions.slice()
  for (const pose of Object.keys(body.poses)) {
    const result = calculate(body, { ...state, pose })
    assert.deepEqual(result.restPositions, bind)
    assert.ok(result.positions.every(Number.isFinite))
  }
})
test('Width and depth are independent, editable and local to a project', () => {
  const state = authored()
  state.pose = 'a'
  const initial = calculate(body, state).restPositions.slice()
  const waist = state.detail.sections.rows.find((r) => r[0] === 462)
  for (const [column, axis] of [
    [1, 0],
    [2, 2],
  ]) {
    waist[column] += 5
    const changed = calculate(body, state).restPositions
    let count = 0
    for (let k = 0; k < initial.length; k++)
      if (initial[k] !== changed[k]) {
        assert.equal(k % 3, axis)
        count++
      }
    assert.ok(count > 10)
    waist[column] -= 5
  }
  assert.deepEqual(calculate(body, authored()).restPositions, initial)
})
