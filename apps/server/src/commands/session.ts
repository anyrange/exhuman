// Session lifecycle, history, snapshots and batches.
import {readFile} from 'node:fs/promises'
import {NotFound, SessionExists, SessionNotFound} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {diffValues, sameState, stateHash, type State} from '../journal.ts'
import {atStep} from '../services/command-errors.ts'
import * as EngineHost from '../services/EngineHost.ts'
import * as Files from '../services/Files.ts'
import type {LiveSession} from '../services/LiveSession.ts'
import * as Sessions from '../services/Sessions.ts'
import type {DaemonHandlers, SessionHandlers} from './handler.ts'

/** The hash of the document as the page has it now; every caller has just read or restored it. */
const currentHash = (session: LiveSession) => stateHash(session.state() ?? {})

const snapshotOf = (session: LiveSession, name: string) => {
  const snapshot = session.journal.snapshots.get(name)
  return snapshot === undefined
    ? Effect.fail(new NotFound({resource: 'snapshot', id: name, hint: 'List them with `exh snapshot.list`.'}))
    : Effect.succeed(snapshot)
}

/** Replace the character of a new session with a project file, with a history that starts there. */
const openProject = Effect.fn('session.open.project')(function* (session: LiveSession, path: string) {
  const bytes = yield* Effect.tryPromise({
    try: () => readFile(path),
    catch: () => new NotFound({resource: 'projectFile', id: path}),
  })
  yield* session.enqueue(
    Effect.gen(function* () {
      yield* session.openProject(bytes)
      const state: State = yield* session.readState
      // The project names its own starting body; the page was booted from the default one.
      if (typeof state.preset === 'string') session.meta.preset = state.preset
      session.meta.source = path
      session.journal.clear()
      yield* session.persist
    }),
  )
})

export const sessionHandlers: DaemonHandlers = {
  'session.open': (caller, input) =>
    Effect.gen(function* () {
      const sessions = yield* Sessions.Sessions
      const name = input.name ?? caller.sessionName ?? 'default'
      const existing = (yield* sessions.list).find(row => row.name === name)
      if (existing !== undefined && (input.preset || input.path) && !input.replace)
        return yield* new SessionExists({
          session: name,
          live: existing.status !== 'parked',
          hint: `Resume it with \`exh session.open --name ${name}\`, or start over with --replace true.`,
        })
      const t0 = Date.now()
      const {session, recovered} = yield* sessions.open(name, {
        preset: input.preset,
        replace: input.replace || input.path !== undefined || input.preset !== undefined,
      })
      if (input.path !== undefined) yield* openProject(session, Files.absolute(input.path, caller.cwd))
      return {...session.info(), recovered, openMs: Date.now() - t0}
    }),
  'session.list': () =>
    Effect.gen(function* () {
      return {sessions: yield* (yield* Sessions.Sessions).list}
    }),
  'session.close': (caller, input) =>
    Effect.gen(function* () {
      const sessions = yield* Sessions.Sessions
      const name = input.name ?? caller.sessionName
      if (name === undefined)
        return yield* new SessionNotFound({session: null, reason: 'notSelected', hint: 'Pass a name or --session.'})
      return {closed: yield* sessions.close(name, {forget: input.forget}), forgotten: input.forget}
    }),
}

export const historyHandlers: SessionHandlers = {
  'session.info': ({session}) =>
    Effect.gen(function* () {
      const engine = (yield* EngineHost.EngineHost).info()
      return {
        ...session.info({inside: true}),
        engine: engine === null ? null : {gpuMode: engine.gpuMode, url: engine.url},
      }
    }),
  'session.reset': ({session}, input) => {
    const preset = input.preset ?? (session.meta.preset === 'neutral' ? 'neutral' : 'asian')
    return Effect.as(session.resetPreset(preset), {preset})
  },
  'session.save': ({session, cwd}, input) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      const path = Files.absolute(input.path, cwd)
      const {bytes} = yield* session.saveProject
      const replaced = yield* files.write(path, bytes)
      session.meta.savedPath = path
      yield* session.persist
      return {path, bytes: bytes.length, stateHash: currentHash(session), replaced}
    }),
  undo: ({session, client}, input) =>
    Effect.gen(function* () {
      const done = yield* session.travel('undo', input.steps, client)
      if (done.length === 0) return yield* new NotFound({resource: 'undo', id: session.name})
      return {
        undone: done.map(({revision, command}) => ({revision, command})),
        revision: session.journal.revision,
        stateHash: currentHash(session),
      }
    }),
  redo: ({session, client}, input) =>
    Effect.gen(function* () {
      const done = yield* session.travel('redo', input.steps, client)
      if (done.length === 0) return yield* new NotFound({resource: 'redo', id: session.name})
      return {
        redone: done.map(({revision, command}) => ({revision, command})),
        revision: session.journal.revision,
        stateHash: currentHash(session),
      }
    }),
  history: ({session}, input) => Effect.sync(() => session.journal.history(input.limit)),
  'snapshot.create': ({session}, input) =>
    Effect.gen(function* () {
      const snapshot = session.journal.snapshot(input.name, yield* session.readState, input.note)
      yield* session.persist
      session.emit('snapshot.created', {name: input.name})
      return {name: snapshot.name, revision: snapshot.revision, stateHash: snapshot.hash}
    }),
  'snapshot.list': ({session}) =>
    Effect.sync(() => ({
      snapshots: [...session.journal.snapshots.values()].map(({name, revision, hash, at, note}) => ({
        name,
        revision,
        stateHash: hash,
        at,
        note,
      })),
    })),
  'snapshot.restore': ({session}, input) =>
    Effect.gen(function* () {
      const snapshot = yield* snapshotOf(session, input.name)
      yield* session.restoreState(snapshot.state)
      session.emit('snapshot.restored', {name: snapshot.name})
      return {
        name: snapshot.name,
        stateHash: currentHash(session),
        exact: sameState(session.state() ?? {}, snapshot.state),
      }
    }),
  'snapshot.delete': ({session}, input) =>
    Effect.gen(function* () {
      const deleted = session.journal.snapshots.delete(input.name)
      yield* session.persist
      if (deleted) session.emit('snapshot.deleted', {name: input.name})
      return {deleted}
    }),
  'snapshot.diff': ({session}, input) =>
    Effect.gen(function* () {
      const snapshot = yield* snapshotOf(session, input.name)
      const now = yield* session.readState
      return {equal: sameState(now, snapshot.state), diff: diffValues(snapshot.state, now, 6, '', input.limit)}
    }),
  run: ({call}, input) =>
    Effect.forEach(input.commands, ({command, input: stepInput}, index) =>
      call(command, stepInput).pipe(
        Effect.map(result => ({command, result})),
        Effect.mapError(error => (error._tag === 'SessionStoreError' ? error : atStep(error, index + 1, command))),
      ),
    ).pipe(Effect.map(results => ({results}))),
}
