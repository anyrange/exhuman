import {describe, expect, it} from '@effect/vitest'
import {foldWatch, isWorking, troubleOf, withoutPaths, type Timeline, type WatchPart} from './conversation'

const at = '2026-12-24T10:00:00.000Z'
const empty: Timeline = {
  thread: 'thr_1',
  title: 'T',
  status: 'idle',
  totalRuns: 0,
  hasMore: false,
  hasNewer: false,
  after: 0,
  runs: [],
}

let gseq = 0
const stored = (event: {readonly type: string}): WatchPart => ({
  type: 'event',
  event: {
    gseq: ++gseq,
    stream: {kind: 'run', id: 'run_1'},
    seq: gseq,
    at,
    project: 'hero',
    thread: 'thr_1',
    run: 'run_1',
    event,
  },
})
const live = (event: {readonly type: string}): WatchPart => ({
  type: 'event',
  event: {live: true, at, project: 'hero', thread: 'thr_1', run: 'run_1', after: gseq, event},
})
const begun = {
  type: 'run.started',
  run: 'run_1',
  thread: 'thr_1',
  project: 'hero',
  agent: 'artist',
  origin: {kind: 'caller'},
  input: {kind: 'message', text: 'Brighter'},
  models: ['claude/one'],
  permissions: 'auto',
}
const model = {type: 'attempt.started', model: 'claude/one', session: 's', resumed: false, preamble: 'none'}

describe('a conversation as it streams', () => {
  it('folds each event into the one before', () => {
    const parts = [
      stored(begun),
      stored(model),
      live({type: 'message.delta', item: 'm', text: 'It is '} as never),
      live({type: 'message.delta', item: 'm', text: 'brighter.', offset: 6} as never),
    ]
    const now = parts.reduce(foldWatch, foldWatch(undefined, {type: 'timeline', timeline: empty}))
    expect(now?.runs[0]).toMatchObject({
      prompt: 'Brighter',
      items: [{message: {text: 'It is brighter.', completed: false}}],
    })
    expect(isWorking(now)).toBe(true)
    const over = foldWatch(now, stored({type: 'run.succeeded', text: 'It is brighter.'} as never))
    expect(isWorking(over)).toBe(false)
  })

  it('waits for the timeline, and starts over when it comes again', () => {
    expect(foldWatch(undefined, stored(begun))).toBeUndefined()
    expect(foldWatch({...empty, title: 'old'}, {type: 'timeline', timeline: empty})).toBe(empty)
  })
})

describe('what is said', () => {
  it('leaves out the paths that were added for the agent', () => {
    expect(withoutPaths('this one\n\nThe attached pictures, as the path a command takes: /a.png, /b.jpg')).toEqual({
      text: 'this one',
      pictures: ['/a.png', '/b.jpg'],
    })
    expect(withoutPaths('plain')).toEqual({text: 'plain', pictures: []})
  })

  it('says what to do about a failure', () => {
    const limit = {_tag: 'ModelsExhausted', attempts: [{model: 'a/b', error: {kind: 'usage_limit', message: 'x'}}]}
    expect(troubleOf(limit).what).toContain('limit')
    expect(troubleOf({_tag: 'HarnessError', kind: 'auth'}).advice).toContain('sign in')
    expect(troubleOf({message: 'Odd.'}).what).toBe('Odd.')
    expect(troubleOf(undefined).what).toBe('It stopped before it was done.')
  })
})
