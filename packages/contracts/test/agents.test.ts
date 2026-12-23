import type {ThreadTimeline} from '@anyrange/nest'
import {describe, expect, it} from 'vite-plus/test'
import {recreationOf, stepName} from '../src/index.ts'

const step = (name: string, value?: unknown, more: object = {status: 'completed'}) => ({
  kind: 'step',
  step: {name, value, ...more},
})
const asks = (stage: string, status = 'open') => ({
  kind: 'request',
  request: {id: 'req_1', status, payload: {id: `${stage}-ask-1`}},
})
// Only the parts of a timeline that are read.
const timeline = (state: string, items: object[]) =>
  ({thread: 'thr_1', runs: [{state, items}]}) as unknown as ThreadTimeline
const ruling = {score: 6, verdict: 'The same type.', faults: []}
const face = [
  step(stepName('face', 'make', 1), {thread: 'thr_maker'}),
  step(stepName('face', 'show', 1), {pictures: ['/one.png']}),
  step(stepName('face', 'judge', 1), {thread: 'thr_critic', output: ruling}),
]

describe('recreationOf', () => {
  it('studies until the first stage begins', () => {
    const {state, stages} = recreationOf(timeline('running', []))
    expect(state).toBe('studying')
    expect(stages.map(stage => stage.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'waiting'])
  })

  it('collects the pictures and the ruling of an attempt, and what was kept', () => {
    const {state, maker, stages} = recreationOf(
      timeline('running', [...face, step(stepName('face', 'make', 2)), step(stepName('face', 'keep', 2), {kept: 1})]),
    )
    expect({state, maker}).toEqual({state: 'working', maker: 'thr_maker'})
    expect(stages[1]).toEqual({
      id: 'face',
      state: 'done',
      kept: 1,
      attempts: [{number: 1, pictures: ['/one.png'], ruling}],
    })
  })

  it('waits for the person while a question is open, and only then', () => {
    expect(recreationOf(timeline('running', [...face, asks('face')]))).toMatchObject({
      state: 'asking',
      question: {id: 'req_1', stage: 'face'},
    })
    expect(recreationOf(timeline('running', [...face, asks('face', 'answered')])).state).toBe('working')
    expect(recreationOf(timeline('cancelled', [...face, asks('face')]))).not.toHaveProperty('question')
  })

  it('says what failed, and stops the stage it was at', () => {
    const {state, problem, stages} = recreationOf(
      timeline('failed', [
        ...face,
        step(stepName('hair', 'make', 1), undefined, {status: 'failed', error: 'No tokens left'}),
      ]),
    )
    expect({state, problem}).toEqual({state: 'failed', problem: 'No tokens left'})
    expect(stages[2]?.state).toBe('stopped')
  })
})
