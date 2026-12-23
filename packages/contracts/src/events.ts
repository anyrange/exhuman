import * as Schema from 'effect/Schema'
import {ErrorBody} from './errors.ts'
import {DiffEntry, IsoDateTime, Revision, StateHash} from './primitives.ts'
import {Preset} from './session.ts'

const sessionFields = {
  session: Schema.String,
  at: IsoDateTime,
  revision: Revision,
}

export const HelloEvent = Schema.Struct({
  type: Schema.Literal('hello'),
  session: Schema.NullOr(Schema.String),
  at: IsoDateTime,
})

export const EventsDroppedEvent = Schema.Struct({
  type: Schema.Literal('events.dropped'),
  session: Schema.NullOr(Schema.String),
  at: IsoDateTime,
  dropped: Schema.Int.annotate({description: 'How many events this subscriber missed'}),
}).annotate({
  description:
    'The subscriber read too slowly, so its oldest events were dropped. Read again what the dropped events would have said.',
})

export const SessionOpenedEvent = Schema.Struct({
  type: Schema.Literal('session.opened'),
  ...sessionFields,
  preset: Schema.optionalKey(Preset),
  recovered: Schema.Boolean,
})

export const SessionRecoveredEvent = Schema.Struct({
  type: Schema.Literal('session.recovered'),
  ...sessionFields,
})

export const SessionClosedEvent = Schema.Struct({
  type: Schema.Literal('session.closed'),
  ...sessionFields,
})

export const SessionCrashedEvent = Schema.Struct({
  type: Schema.Literal('session.crashed'),
  ...sessionFields,
  reason: Schema.String,
})

export const StateChangedEvent = Schema.Struct({
  type: Schema.Literal('state.changed'),
  ...sessionFields,
  stateHash: Schema.optionalKey(StateHash),
  command: Schema.String.annotate({
    description: 'Command that changed the state, including undo and redo',
  }),
  client: Schema.NullOr(Schema.String),
  changed: Schema.Array(Schema.String),
  merged: Schema.optionalKey(Schema.Boolean.annotate({description: 'Coalesced into the previous journal step'})),
})

export const CommandEvent = Schema.Struct({
  type: Schema.Literal('command'),
  session: Schema.NullOr(Schema.String),
  at: IsoDateTime,
  command: Schema.String,
  client: Schema.optionalKey(Schema.String),
  readOnly: Schema.Boolean,
  ms: Schema.Finite,
  input: Schema.Unknown.annotate({description: 'Pruned input, or "<large input>"'}),
  coalesce: Schema.optionalKey(Schema.String),
  ok: Schema.Boolean,
  error: Schema.optionalKey(ErrorBody),
  changed: Schema.optionalKey(Schema.Array(Schema.String)),
  revision: Schema.optionalKey(Revision),
  diff: Schema.optionalKey(Schema.Array(DiffEntry).check(Schema.isMaxLength(8))),
  path: Schema.optionalKey(Schema.String),
})

export const SnapshotCreatedEvent = Schema.Struct({
  type: Schema.Literal('snapshot.created'),
  ...sessionFields,
  name: Schema.String,
})

export const SnapshotDeletedEvent = Schema.Struct({
  type: Schema.Literal('snapshot.deleted'),
  ...sessionFields,
  name: Schema.String,
})

export const SnapshotRestoredEvent = Schema.Struct({
  type: Schema.Literal('snapshot.restored'),
  ...sessionFields,
  name: Schema.String,
})

export const PlaybackChangedEvent = Schema.Struct({
  type: Schema.Literal('playback.changed'),
  ...sessionFields,
  clip: Schema.NullOr(Schema.Struct({id: Schema.String, time: Schema.Finite, playing: Schema.Boolean})).annotate({
    description: 'What animation.play put up; null after animation.stop',
  }),
})

export const RenderEvent = Schema.Struct({
  type: Schema.Literal('render'),
  ...sessionFields,
  path: Schema.String,
  view: Schema.String,
})

export const ExportEvent = Schema.Struct({
  type: Schema.Literal('export'),
  ...sessionFields,
  path: Schema.String,
  format: Schema.String,
})

export const AgentsChangedEvent = Schema.Struct({
  type: Schema.Literal('agents.changed'),
  session: Schema.String,
  at: IsoDateTime,
  thread: Schema.String,
}).annotate({description: 'A conversation with an agent began, ended, waits or is gone. Read agent.list again.'})

export const DaemonEvent = Schema.Union([
  HelloEvent,
  EventsDroppedEvent,
  SessionOpenedEvent,
  SessionRecoveredEvent,
  SessionClosedEvent,
  SessionCrashedEvent,
  StateChangedEvent,
  CommandEvent,
  SnapshotCreatedEvent,
  SnapshotDeletedEvent,
  SnapshotRestoredEvent,
  PlaybackChangedEvent,
  RenderEvent,
  ExportEvent,
  AgentsChangedEvent,
])
export type DaemonEvent = typeof DaemonEvent.Type

export const DAEMON_EVENT_TYPES = [
  'hello',
  'events.dropped',
  'session.opened',
  'session.recovered',
  'session.closed',
  'session.crashed',
  'state.changed',
  'command',
  'snapshot.created',
  'snapshot.deleted',
  'snapshot.restored',
  'playback.changed',
  'render',
  'export',
  'agents.changed',
] as const satisfies ReadonlyArray<DaemonEvent['type']>
export const DaemonEventType = Schema.Literals(DAEMON_EVENT_TYPES)
export type DaemonEventType = typeof DaemonEventType.Type
