import {describe, expect, it} from '@effect/vitest'
import {RECREATE_STAGES, type Recreation, type RecreateStage} from '@exhuman/contracts'
import {readHeight, shownAttempt, statusLine} from './progress'

const recreation = (state: Recreation['state'], ...known: ReadonlyArray<RecreateStage>): Recreation => ({
  thread: 'thr_1',
  state,
  stages: RECREATE_STAGES.map(
    (id): RecreateStage => known.find(stage => stage.id === id) ?? {id, state: 'waiting', attempts: []},
  ),
})
const attempt = (number: number) => ({number, pictures: []})

describe('the progress of a recreation', () => {
  it('says what happens now', () => {
    expect(statusLine(recreation('studying'))).toBe('Studying your photos')
    expect(statusLine(recreation('working'))).toBe('Getting ready for the next part')
    expect(statusLine(recreation('working', {id: 'face', state: 'making', attempts: []}))).toBe('Making the face')
    expect(statusLine(recreation('working', {id: 'face', state: 'making', attempts: [attempt(1)]}))).toBe(
      'Improving the face, try 2',
    )
    expect(statusLine(recreation('working', {id: 'finish', state: 'judging', attempts: [attempt(1)]}))).toBe(
      'Comparing the last details with your photos',
    )
    expect(statusLine({...recreation('asking'), question: {id: 'q', stage: 'hair'}})).toBe('Waiting for you: the hair')
  })

  it('shows the kept attempt of a part, or the newest', () => {
    const attempts = [attempt(1), attempt(2), attempt(3)]
    expect(shownAttempt({id: 'face', state: 'done', attempts, kept: 2})?.number).toBe(2)
    expect(shownAttempt({id: 'face', state: 'making', attempts})?.number).toBe(3)
    const seen = {number: 1, pictures: ['/renders/a.png']}
    expect(shownAttempt({id: 'face', state: 'judging', attempts: [seen, attempt(2)]})?.number).toBe(1)
    expect(shownAttempt({id: 'face', state: 'waiting', attempts: []})).toBeUndefined()
  })

  it('reads a height as people type it', () => {
    expect(readHeight(' ')).toEqual({})
    expect(readHeight('172,5 cm')).toEqual({height: 172.5})
    expect(readHeight('1.72').problem).toContain('135')
    expect(readHeight('tall').problem).toContain('135')
  })
})
