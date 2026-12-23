import * as Effect from 'effect/Effect'
import {AsyncResult, Atom} from 'effect/reactivity'
import * as Schedule from 'effect/Schedule'
import * as Stream from 'effect/Stream'
import {withClient} from '~/rpc/ExhClient'
import {emptyLog, reduceEvent, sessionTrack} from './eventLog'
import {CLIENT_LABEL, exhRuntime} from './runtime'

export const eventLogResultAtom = Atom.keepAlive(
  exhRuntime.atom(
    Stream.unwrap(withClient(client => Effect.succeed(client['Events.Subscribe']({})))).pipe(
      // Say that the feed broke before trying again, so the page does not look connected.
      Stream.catch(error => Stream.concat(Stream.make({type: 'lost' as const}), Stream.fail(error))),
      Stream.retry(Schedule.spaced('1 second')),
      Stream.scan(() => emptyLog(CLIENT_LABEL), reduceEvent),
    ),
  ),
)

export const eventLogAtom = Atom.make(get =>
  AsyncResult.getOrElse(get(eventLogResultAtom), () => emptyLog(CLIENT_LABEL)),
)

// Counts reconnects, not the first connection, so a read that started before the greeting is not
// thrown away by it.
export const reconnectsAtom = Atom.make(get => Math.max(0, get(eventLogAtom).connections - 1))

export type Connection = 'connecting' | 'connected' | 'offline'

export const connectionAtom = Atom.make((get): Connection => {
  const result = get(eventLogResultAtom)
  if (AsyncResult.isFailure(result)) return 'offline'
  if (!AsyncResult.isSuccess(result)) return 'connecting'
  if (result.value.connectedAt !== undefined) return 'connected'
  return result.value.connections === 0 ? 'connecting' : 'offline'
})

export const sessionTrackAtom = Atom.family((session: string) =>
  Atom.make(get => sessionTrack(get(eventLogAtom), session)),
)

export const revisionAtom = Atom.family((session: string) => Atom.make(get => get(sessionTrackAtom(session)).revision))

export const sessionOpensAtom = Atom.family((session: string) => Atom.make(get => get(sessionTrackAtom(session)).opens))

export const snapshotsSeqAtom = Atom.family((session: string) =>
  Atom.make(get => get(sessionTrackAtom(session)).snapshotsSeq),
)

export const playbackSeqAtom = Atom.family((session: string) =>
  Atom.make(get => get(sessionTrackAtom(session)).playbackSeq),
)

export const agentsSeqAtom = Atom.family((session: string) =>
  Atom.make(get => get(sessionTrackAtom(session)).agentsSeq),
)

/** By `agentKey`. */
export const agentSeqAtom = Atom.family((key: string) => {
  const {session, thread} = JSON.parse(key) as {readonly session: string; readonly thread: string}
  return Atom.make(get => get(sessionTrackAtom(session)).agentSeqs[thread] ?? 0)
})

export const agentKey = (session: string, thread: string) => JSON.stringify({session, thread})

export const sessionsSeqAtom = Atom.make(get => get(eventLogAtom).sessionsSeq)

export const resyncsAtom = Atom.make(get => get(eventLogAtom).resyncs)

export const lastOutsideChangeAtom = Atom.family((session: string) =>
  Atom.make(get => get(sessionTrackAtom(session)).lastOutsideChange),
)

export const outsideBySectionAtom = Atom.family((session: string) =>
  Atom.make(get => get(sessionTrackAtom(session)).outsideBySection),
)
