import {describe, expect, it} from '@effect/vitest'
import type {DaemonEvent} from '@exhuman/contracts'
import {
  ACTIVITY_LIMIT,
  emptyLog,
  isOutsideState,
  READS_LIMIT,
  reduceEvent,
  sectionForPath,
  sessionTrack,
  sourceLabel,
  sourceOf,
  type EventLog,
} from './eventLog'

const SELF = 'web.self0001'
const at = '2026-12-17T10:00:00.000Z'

const reduce = (events: ReadonlyArray<unknown>, log: EventLog = emptyLog(SELF)) =>
  events.reduce<EventLog>((current, event) => reduceEvent(current, event as DaemonEvent), log)

const command = (fields: Record<string, unknown>) => ({
  type: 'command',
  session: 'hero',
  at,
  command: 'body.set',
  client: 'mcp.claude',
  readOnly: false,
  ms: 12,
  input: {values: {waist: 70}},
  ok: true,
  ...fields,
})

const changed = (client: string | null, paths: ReadonlyArray<string>, revision = 1) => ({
  type: 'state.changed',
  session: 'hero',
  at,
  revision,
  command: 'body.set',
  client,
  changed: paths,
})

describe('event log reducer', () => {
  it('marks the connection on hello', () => {
    const hello = {type: 'hello', session: null, at}
    expect(reduce([hello]).connectedAt).toBe(at)
    expect(reduce([hello, hello]).connections).toBe(2)
  })

  it('classifies clients by label', () => {
    expect(sourceOf(SELF, SELF)).toBe('you')
    expect(sourceOf('web.other', SELF)).toBe('web')
    expect(sourceOf('cli', SELF)).toBe('cli')
    expect(sourceOf('mcp.claude', SELF)).toBe('mcp')
    expect(sourceOf('robot', SELF)).toBe('agent')
    expect(sourceOf(null, SELF)).toBe('daemon')
  })

  it('names the agents in here as a person would', () => {
    expect(sourceOf('agent.artist', SELF)).toBe('agent')
    expect(sourceLabel('agent', 'agent.artist')).toBe('your agent')
    expect(sourceLabel('agent', 'agent.recreate')).toBe('recreation')
    expect(sourceLabel('you', SELF)).toBe('you')
  })

  it('counts what agents do by session, without touching the character', () => {
    const news = (session: string) => ({type: 'agents.changed', session, thread: 'thr_1', at})
    const before = reduce([changed('cli', ['targets.1'])])
    const log = reduce([news('hero'), news('hero'), news('other')], before)
    expect(sessionTrack(log, 'hero').agentsSeq).not.toBe(sessionTrack(before, 'hero').agentsSeq)
    expect(sessionTrack(log, 'hero').revision).toBe(sessionTrack(before, 'hero').revision)
    expect(log.activity).toBe(before.activity)
  })

  it('knows that commands about agents leave the character alone', () => {
    for (const name of ['agent.send', 'agent.forget', 'recreate', 'recreate.answer'])
      expect(isOutsideState(name)).toBe(true)
    expect(isOutsideState('body.set')).toBe(false)
  })

  it('records commands newest first with their outcome', () => {
    const log = reduce([
      command({
        diff: [{path: 'targets.9', from: 66, to: 70}],
        changed: ['targets.9'],
        revision: 1,
      }),
      command({
        client: 'cli',
        ok: false,
        input: {values: {waist: 500}},
        error: {code: 'invalid_input', message: 'Waist must be between 55 and 120'},
      }),
    ])
    expect(log.activity.map(entry => [entry.source, entry.ok])).toEqual([
      ['cli', false],
      ['mcp', true],
    ])
    expect(log.activity[1]?.diff).toEqual([{path: 'targets.9', from: 66, to: 70}])
    expect(log.activity[0]?.error?.code).toBe('invalid_input')
  })

  it('keeps reads apart from edits and collapses identical ones', () => {
    const read = command({command: 'body.params', readOnly: true, input: {}})
    const log = reduce([command({}), read, read, read])
    expect(log.activity).toHaveLength(1)
    expect(log.reads).toHaveLength(1)
    expect(log.reads[0]?.repeats).toBe(3)
  })

  it('never lets reads push an edit out', () => {
    const reads = Array.from({length: ACTIVITY_LIMIT + 20}, (_, index) =>
      command({command: 'state.get', readOnly: true, input: {depth: index}}),
    )
    const log = reduce([command({}), ...reads])
    expect(log.activity.map(entry => entry.command)).toEqual(['body.set'])
    expect(log.reads).toHaveLength(READS_LIMIT)
  })

  it('shows failed reads and files written next to the edits', () => {
    const log = reduce([
      command({command: 'body.params', readOnly: true, ok: false}),
      command({command: 'export', readOnly: true}),
      command({command: 'snapshot.create', readOnly: true}),
      command({command: 'render', readOnly: true}),
    ])
    expect(log.activity.map(entry => entry.command)).toEqual(['snapshot.create', 'export', 'body.params'])
  })

  describe('the steps of one drag', () => {
    const step = (from: number, to: number, fields: Record<string, unknown> = {}) =>
      command({
        coalesce: 'waist.g1',
        input: {values: {waist: to}},
        diff: [{path: 'targets.9', from, to}],
        changed: ['targets.9'],
        ms: 10,
        ...fields,
      })

    it('fold into one row with the first value, the last value and the count', () => {
      const log = reduce([step(66, 67), step(67, 69), step(69, 72)])
      expect(log.activity).toHaveLength(1)
      const [row] = log.activity
      expect(row?.diff).toEqual([{path: 'targets.9', from: 66, to: 72}])
      expect(row?.repeats).toBe(3)
      expect(row?.ms).toBe(30)
      expect(row?.input).toEqual({values: {waist: 72}})
    })

    it("fold past another session's edit, but not past one in the same session", () => {
      const elsewhere = command({session: 'study'})
      expect(reduce([step(66, 67), elsewhere, step(67, 69)]).activity).toHaveLength(2)
      expect(reduce([step(66, 67), command({}), step(67, 69)]).activity).toHaveLength(3)
    })

    it('stay apart by client, gesture and outcome', () => {
      expect(reduce([step(66, 67), step(67, 69, {client: SELF})]).activity).toHaveLength(2)
      expect(reduce([step(66, 67), step(67, 69, {coalesce: 'waist.g2'})]).activity).toHaveLength(2)
      expect(reduce([step(66, 67), step(67, 69, {ok: false})]).activity).toHaveLength(2)
    })

    it('show no value change when the drag ended where it began', () => {
      expect(reduce([step(66, 70), step(70, 66)]).activity[0]?.diff).toEqual([])
    })
  })

  it('keeps the activity bounded', () => {
    const events = Array.from({length: ACTIVITY_LIMIT + 20}, (_, index) => command({input: {values: {waist: index}}}))
    expect(reduce(events).activity).toHaveLength(ACTIVITY_LIMIT)
  })

  it('tracks the revision and separates outside changes from our own', () => {
    const log = reduce([changed('mcp.claude', ['targets.9'], 1), changed(SELF, ['targets.11'], 2)])
    const track = sessionTrack(log, 'hero')
    expect(track.revision).toBe(2)
    expect(track.lastChange?.changed).toEqual(['targets.11'])
    expect(track.lastOutsideChange?.changed).toEqual(['targets.9'])
    expect(track.lastOutsideChange?.source).toBe('mcp')
  })

  it('remembers the last outside change per section until we edit there', () => {
    const before = reduce([changed('cli', ['targets.9'], 1), changed('mcp.claude', ['look.hairColor'], 2)])
    expect(sessionTrack(before, 'hero').outsideBySection.body?.source).toBe('cli')
    const log = reduce([changed(SELF, ['targets.10'], 3)], before)
    const {outsideBySection} = sessionTrack(log, 'hero')
    expect(outsideBySection.body).toBeUndefined()
    expect(outsideBySection.hair?.source).toBe('mcp')
    expect(outsideBySection.scene).toBeUndefined()
  })

  it('bumps snapshot and session counters', () => {
    const log = reduce([
      {type: 'snapshot.created', session: 'hero', at, revision: 1, name: 'a'},
      {type: 'snapshot.deleted', session: 'hero', at, revision: 1, name: 'a'},
      command({command: 'snapshot.list', readOnly: true, input: {}}),
      command({command: 'session.open', session: null, input: {name: 'b'}}),
      {type: 'session.closed', session: 'b', at, revision: 0},
    ])
    expect(sessionTrack(log, 'hero').snapshotsSeq).toBe(2)
    expect(log.sessionsSeq).toBe(2)
    expect(sessionTrack(log, 'b').live).toBe(false)
  })

  it('counts clip changes, and goes offline until the next hello', () => {
    const hello = {type: 'hello', session: null, at} as const
    const played = reduce([
      hello,
      {type: 'playback.changed', session: 'hero', at, revision: 1, clip: {id: 'Idle', time: 1, playing: false}},
    ])
    expect(sessionTrack(played, 'hero').playbackSeq).toBe(1)
    const lost = reduceEvent(played, {type: 'lost'})
    expect(lost.connectedAt).toBeUndefined()
    expect(reduceEvent(lost, {type: 'lost'})).toBe(lost)
    expect(reduceEvent(lost, hello)).toMatchObject({connectedAt: at, connections: 2})
  })

  it('counts the times the daemon dropped events, so that every read is made again', () => {
    const log = reduce([
      {type: 'hello', session: null, at},
      {type: 'events.dropped', session: null, at, dropped: 1024},
    ])
    expect(log.resyncs).toBe(1)
    expect(log.sessionsSeq).toBe(1)
    expect(log.connectedAt).toBe(at)
  })

  it('reads the sessions again after a save, which moves the saved path', () => {
    const save = command({command: 'session.save', readOnly: true, input: {path: '/a'}})
    const log = reduce([save])
    expect(log.sessionsSeq).toBe(1)
    expect(log.activity.map(entry => entry.command)).toEqual(['session.save'])
    expect(log.reads).toEqual([])
  })

  it('maps state paths to sections', () => {
    expect(sectionForPath('targets.9')).toBe('body')
    expect(sectionForPath('wardrobe.items')).toBe('clothing')
    expect(sectionForPath('look.hairColor')).toBe('hair')
    expect(sectionForPath('look.lightMood')).toBe('scene')
    expect(sectionForPath('look.skinTone')).toBe('look')
    expect(sectionForPath('head.shape')).toBe('face')
    expect(sectionForPath('pose.preset')).toBe('pose')
    expect(sectionForPath('extra')).toBeUndefined()
  })

  it('files look keys under the section that edits them', () => {
    const filed = (key: string) => sectionForPath(`look.${key}`)
    expect(['lashShape', 'creatorLashes', 'browDensity', 'showHair'].map(filed)).toEqual(Array(4).fill('hair'))
    expect(['light', 'keyPower', 'backdrop', 'floor', 'exposure'].map(filed)).toEqual(Array(5).fill('scene'))
    expect(['skin', 'skinMelanin', 'lipColor', 'creatorMakeup', 'eyeColor'].map(filed)).toEqual(Array(5).fill('look'))
    expect(filed('creatorDental')).toBe('face')
    expect(filed('shade')).toBeUndefined()
  })

  it('splits hands and feet between their pose and their shape', () => {
    expect(sectionForPath('digits.grip')).toBe('pose')
    expect(sectionForPath('digits.left.indexPip')).toBe('pose')
    expect(sectionForPath('digits.palmWidth')).toBe('body')
    expect(sectionForPath('digits.right.toePlates')).toBe('body')
  })
})
