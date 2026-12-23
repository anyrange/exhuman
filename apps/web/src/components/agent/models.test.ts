import {describe, expect, it} from '@effect/vitest'
import {chosenFor, runningOn} from './models'

const efforts = [
  {id: 'low', label: 'Low'},
  {id: 'high', label: 'High'},
]
const harnesses = [
  {
    id: 'a',
    name: 'A',
    ready: true,
    models: [
      {id: 'a/one', name: 'One', efforts, effort: 'high'},
      {id: 'a/two', name: 'Two', efforts: []},
    ],
  },
  {id: 'b', name: 'B', ready: false, models: [{id: 'b/one', name: 'B one', efforts}]},
]

describe('what agents run on', () => {
  it('is the choice, then what ran before, then the default', () => {
    expect(runningOn(harnesses, {model: 'a/two'}, 'a/one', 'a/one')).toMatchObject({name: 'Two', effort: undefined})
    expect(runningOn(harnesses, {}, 'a/two', 'a/one')?.name).toBe('Two')
    expect(runningOn(harnesses, {}, undefined, 'a/one')).toMatchObject({name: 'One', effort: 'high'})
    expect(runningOn(harnesses, {}, undefined, null)).toBeUndefined()
  })

  it('leaves out a choice that cannot run now', () => {
    expect(runningOn(harnesses, {model: 'b/one'}, undefined, 'a/one')?.name).toBe('One')
    expect(chosenFor(harnesses, {model: 'b/one', effort: 'low'})).toEqual({})
    expect(chosenFor(harnesses, {model: 'a/one', effort: 'low'})).toEqual({model: 'a/one', effort: 'low'})
    expect(chosenFor(harnesses, {model: 'a/two', effort: 'low'})).toEqual({model: 'a/two'})
  })
})
