import {
  ARTIST,
  FOOT_CONTROLS,
  HAND_CONTROLS,
  RECREATE,
  type DaemonEvent,
  type DiffEntry,
  type ErrorBody,
} from '@exhuman/contracts'

export type Source = 'you' | 'web' | 'cli' | 'mcp' | 'agent' | 'daemon'

export const sourceOf = (client: string | null | undefined, self: string): Source => {
  if (client === undefined || client === null || client === '') return 'daemon'
  if (client === self) return 'you'
  if (client === 'web' || client.startsWith('web.')) return 'web'
  if (client === 'cli' || client.startsWith('cli.')) return 'cli'
  if (client === 'mcp' || client.startsWith('mcp.')) return 'mcp'
  return 'agent'
}

/** Who a mark names. The agents inside exhuman are called after what they do. */
export const sourceLabel = (source: Source, client: string | null) => {
  if (source === 'you') return 'you'
  if (client === null || client === '') return 'daemon'
  if (client === `agent.${ARTIST}`) return 'your agent'
  if (client === `agent.${RECREATE}`) return 'recreation'
  return client.replace(/^agent\./, '')
}

export interface ActivityEntry {
  readonly seq: number
  readonly at: string
  readonly session: string | null
  readonly command: string
  readonly client: string | null
  readonly source: Source
  readonly readOnly: boolean
  readonly ok: boolean
  readonly ms: number
  readonly input: unknown
  readonly error: ErrorBody | undefined
  readonly changed: ReadonlyArray<string>
  readonly diff: ReadonlyArray<DiffEntry>
  readonly revision: number | undefined
  readonly coalesce: string | undefined
  /** How many events this entry stands for: identical reads, or the steps of one drag. */
  readonly repeats: number
}

export interface StateChange {
  readonly seq: number
  readonly at: string
  readonly command: string
  readonly client: string | null
  readonly source: Source
  readonly changed: ReadonlyArray<string>
}

export interface SessionTrack {
  readonly revision: number
  readonly stateHash: string | undefined
  readonly live: boolean
  /** How often it was opened or recovered since this page connected. */
  readonly opens: number
  readonly lastChange: StateChange | undefined
  readonly lastOutsideChange: StateChange | undefined
  readonly outsideBySection: Readonly<Partial<Record<SectionId, StateChange>>>
  readonly snapshotsSeq: number
  readonly playbackSeq: number
  /** Moves on when a conversation with an agent begins, ends, waits or is gone. */
  readonly agentsSeq: number
  /** The same for one conversation, by its id. */
  readonly agentSeqs: Readonly<Record<string, number>>
}

export interface EventLog {
  readonly self: string
  readonly seq: number
  readonly connectedAt: string | undefined
  readonly connections: number
  /** Edits and failures, newest first. */
  readonly activity: ReadonlyArray<ActivityEntry>
  /** Reads that went well, newest first. Kept apart so that they never push an edit out. */
  readonly reads: ReadonlyArray<ActivityEntry>
  readonly sessions: Readonly<Record<string, SessionTrack>>
  readonly sessionsSeq: number
  /** How often the daemon dropped events this page read too slowly. Every read is stale then. */
  readonly resyncs: number
}

export const ACTIVITY_LIMIT = 300
export const READS_LIMIT = 100

export const emptyLog = (self: string): EventLog => ({
  self,
  seq: 0,
  connectedAt: undefined,
  connections: 0,
  activity: [],
  reads: [],
  sessions: {},
  sessionsSeq: 0,
  resyncs: 0,
})

const emptyTrack: SessionTrack = {
  revision: 0,
  stateHash: undefined,
  live: true,
  opens: 0,
  lastChange: undefined,
  lastOutsideChange: undefined,
  outsideBySection: {},
  snapshotsSeq: 0,
  playbackSeq: 0,
  agentsSeq: 0,
  agentSeqs: {},
}

const updateTrack = (
  log: EventLog,
  session: string,
  update: (track: SessionTrack) => SessionTrack,
): EventLog['sessions'] => ({
  ...log.sessions,
  [session]: update(log.sessions[session] ?? emptyTrack),
})

const sameCaller = (entry: ActivityEntry, next: ActivityEntry) =>
  entry.command === next.command &&
  entry.client === next.client &&
  entry.session === next.session &&
  entry.ok &&
  next.ok

const pushRead = (reads: ReadonlyArray<ActivityEntry>, entry: ActivityEntry) => {
  const [head, ...rest] = reads
  return head !== undefined && sameCaller(head, entry) && JSON.stringify(head.input) === JSON.stringify(entry.input)
    ? [{...entry, seq: head.seq, repeats: head.repeats + 1}, ...rest]
    : [entry, ...reads].slice(0, READS_LIMIT)
}

// These leave the character alone but write something a person will look for later.
const WRITES = new Set(['export', 'session.save', 'snapshot.create', 'snapshot.delete'])

/** Commands that do something other than edit the character: files, snapshots, sessions, agents. */
export const isOutsideState = (command: string) =>
  WRITES.has(command) || /^(session|daemon|agent)\.|^recreate(\.|$)/.test(command)

const isRead = (entry: ActivityEntry) => entry.readOnly && entry.ok && !WRITES.has(entry.command)

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// One drag is many commands with one gesture key. The row keeps where the gesture started and
// where it is now, and its place in the list.
const foldStep = (top: ActivityEntry, next: ActivityEntry): ActivityEntry => {
  const started = new Map(top.diff.map(change => [change.path, change.from]))
  const moved = new Set(next.diff.map(change => change.path))
  return {
    ...next,
    seq: top.seq,
    repeats: top.repeats + 1,
    ms: top.ms + next.ms,
    changed: [...new Set([...top.changed, ...next.changed])],
    diff: [
      ...next.diff.map(change => (started.has(change.path) ? {...change, from: started.get(change.path)} : change)),
      ...top.diff.filter(change => !moved.has(change.path)),
    ].filter(change => !same(change.from, change.to)),
  }
}

const pushEdit = (activity: ReadonlyArray<ActivityEntry>, entry: ActivityEntry) => {
  const at = activity.findIndex(other => other.session === entry.session)
  const top = activity[at]
  return top !== undefined && entry.coalesce !== undefined && top.coalesce === entry.coalesce && sameCaller(top, entry)
    ? activity.with(at, foldStep(top, entry))
    : [entry, ...activity].slice(0, ACTIVITY_LIMIT)
}

const bySection = (
  current: SessionTrack['outsideBySection'],
  change: StateChange,
  own: boolean,
): SessionTrack['outsideBySection'] => {
  const next = {...current}
  for (const path of change.changed) {
    const section = sectionForPath(path)
    if (section === undefined) continue
    if (own) delete next[section]
    else next[section] = change
  }
  return next
}

export const reduceEvent = (log: EventLog, event: DaemonEvent | {readonly type: 'lost'}): EventLog => {
  const seq = log.seq + 1
  switch (event.type) {
    case 'lost':
      return log.connectedAt === undefined ? log : {...log, seq, connectedAt: undefined}
    case 'hello':
      return {...log, seq, connectedAt: event.at, connections: log.connections + 1}
    case 'events.dropped':
      return {...log, seq, resyncs: log.resyncs + 1, sessionsSeq: log.sessionsSeq + 1}
    case 'session.opened':
    case 'session.recovered':
      return {
        ...log,
        seq,
        sessionsSeq: log.sessionsSeq + 1,
        sessions: updateTrack(log, event.session, track => ({
          ...track,
          revision: event.revision,
          live: true,
          opens: track.opens + 1,
        })),
      }
    case 'session.closed':
    case 'session.crashed':
      return {
        ...log,
        seq,
        sessionsSeq: log.sessionsSeq + 1,
        sessions: updateTrack(log, event.session, track => ({...track, live: false})),
      }
    case 'state.changed': {
      const source = sourceOf(event.client, log.self)
      const change: StateChange = {
        seq,
        at: event.at,
        command: event.command,
        client: event.client,
        source,
        changed: event.changed,
      }
      return {
        ...log,
        seq,
        sessions: updateTrack(log, event.session, track => ({
          ...track,
          revision: event.revision,
          stateHash: event.stateHash ?? track.stateHash,
          lastChange: change,
          lastOutsideChange: source === 'you' ? track.lastOutsideChange : change,
          outsideBySection: bySection(track.outsideBySection, change, source === 'you'),
        })),
      }
    }
    case 'snapshot.created':
    case 'snapshot.deleted':
      return {
        ...log,
        seq,
        sessions: updateTrack(log, event.session, track => ({
          ...track,
          snapshotsSeq: track.snapshotsSeq + 1,
        })),
      }
    case 'playback.changed':
      return {
        ...log,
        seq,
        sessions: updateTrack(log, event.session, track => ({...track, playbackSeq: track.playbackSeq + 1})),
      }
    case 'agents.changed':
      return {
        ...log,
        seq,
        sessions: updateTrack(log, event.session, track => ({
          ...track,
          agentsSeq: seq,
          agentSeqs: {...track.agentSeqs, [event.thread]: seq},
        })),
      }
    case 'command': {
      const entry: ActivityEntry = {
        seq,
        at: event.at,
        session: event.session,
        command: event.command,
        client: event.client ?? null,
        source: sourceOf(event.client, log.self),
        readOnly: event.readOnly,
        ok: event.ok,
        ms: event.ms,
        input: event.input,
        error: event.error,
        changed: event.changed ?? [],
        diff: event.diff ?? [],
        revision: event.revision,
        coalesce: event.coalesce,
        repeats: 1,
      }
      const touchesSessions =
        event.ok && event.command.startsWith('session.') && (!event.readOnly || WRITES.has(event.command))
      return {
        ...log,
        seq,
        ...(isRead(entry) ? {reads: pushRead(log.reads, entry)} : {activity: pushEdit(log.activity, entry)}),
        sessionsSeq: touchesSessions ? log.sessionsSeq + 1 : log.sessionsSeq,
      }
    }
    case 'snapshot.restored':
    case 'render':
    case 'export':
      return {...log, seq}
  }
}

export const sessionTrack = (log: EventLog, session: string): SessionTrack => log.sessions[session] ?? emptyTrack

export type SectionId = 'body' | 'face' | 'look' | 'hair' | 'clothing' | 'pose' | 'scene'

const TOP_LEVEL: Readonly<Record<string, SectionId>> = {
  targets: 'body',
  detail: 'body',
  ranges: 'body',
  prior: 'body',
  solved: 'body',
  layers: 'body',
  parametric: 'body',
  bodyDelta: 'body',
  head: 'face',
  wardrobe: 'clothing',
  pose: 'pose',
  amount: 'pose',
  correctives: 'pose',
  angles: 'pose',
  translations: 'pose',
  poseOffsets: 'pose',
  poseGround: 'pose',
}

// look.* holds five sections. First match wins; what is left is skin, lips, nails and makeup.
const LOOK_KEYS: ReadonlyArray<readonly [RegExp, SectionId | undefined]> = [
  // The viewport's render mode. Every look command may set it, so it says nothing about a section.
  [/^shade$/, undefined],
  [/^(hair|showHair|groom|brow|lash|creatorLashes)/, 'hair'],
  [/^(light|backdrop|floor|style$|toon|exposure|key|fill|edge|ambient|rim)/, 'scene'],
  [/^creatorDental$/, 'face'],
  [/^(clothing|top|shorts|trim|head|tailored|details|scarfColor|stock|skirt|outer|bottom)/, 'clothing'],
]

const POSE_DIGITS: ReadonlySet<string> = new Set([...HAND_CONTROLS, ...FOOT_CONTROLS].map(control => control.key))

export const sectionForPath = (path: string): SectionId | undefined => {
  const [top = '', second = '', third] = path.split('.')
  if (top === 'look') {
    if (second === '') return undefined
    const known = LOOK_KEYS.find(([pattern]) => pattern.test(second))
    return known === undefined ? 'look' : known[1]
  }
  if (top === 'head' && second === 'lashes') return 'hair'
  if (top === 'attachments') return second === 'groom' ? 'hair' : undefined
  if (top === 'digits') {
    const key = second === 'left' || second === 'right' ? third : second
    return key === undefined || POSE_DIGITS.has(key) ? 'pose' : 'body'
  }
  return TOP_LEVEL[top]
}
