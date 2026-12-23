// The sessions of this daemon: open ones in memory, parked ones on disk.
import {InvalidInput, SessionExists, SessionNotFound, type FrameRequest} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import {renderFrame} from '../commands/output.ts'
import type {State} from '../journal.ts'
import * as Activity from './Activity.ts'
import * as DaemonLog from './DaemonLog.ts'
import * as EngineHost from './EngineHost.ts'
import * as EventHub from './EventHub.ts'
import * as LiveSession from './LiveSession.ts'
import * as SessionStore from './SessionStore.ts'

type SessionError = LiveSession.SessionError
type Live = LiveSession.LiveSession

export interface OpenOptions {
  readonly preset?: string | undefined
  /** Discard an existing session with this name. */
  readonly replace?: boolean | undefined
}

export interface Opened {
  readonly session: Live
  /** Whether it continues from a crashed page or a parked session. */
  readonly recovered: boolean
}

export type SessionRow = ReturnType<Live['info']> | ReturnType<typeof parkedRow>

export interface DrawnFrame extends Effect.Success<ReturnType<typeof renderFrame>> {
  readonly revision: number
  readonly ms: number
}

export class Sessions extends Context.Service<
  Sessions,
  {
    readonly open: (name: string, options?: OpenOptions) => Effect.Effect<Opened, SessionError>
    /** The open session `name`. Reopens a parked one from disk. */
    readonly get: (name: string | undefined) => Effect.Effect<Live, SessionError>
    /** The session if it is in memory now. Never opens one. */
    readonly peek: (name: string) => Live | undefined
    readonly live: () => ReadonlyArray<Live>
    readonly list: Effect.Effect<ReadonlyArray<SessionRow>>
    /** One row of `list`, live or parked, without opening it. */
    readonly info: (name: string) => Effect.Effect<SessionRow, SessionError>
    /** Close a session; its state stays on disk unless `forget`. Gives false when it was not open. */
    readonly close: (name: string, options?: {readonly forget?: boolean}) => Effect.Effect<boolean, SessionError>
    /** Save and close; it resumes on next use. */
    readonly park: (name: string) => Effect.Effect<boolean, SessionError>
    /**
     * One preview frame, or null when a newer request with the same `viewer` replaced it in the queue.
     * `request` is read when the frame's turn comes, so a viewer that moves its camera while an edit
     * runs gets the camera it wants by then. With `reopen: false` a session that is not open gives
     * null too: a viewport that watches a session must never be the reason it opens. `live` frames do
     * not wait for the clothes and hair of a drag to be fitted; they answer `settling` instead.
     */
    readonly frame: (
      name: string,
      viewer: string,
      request: () => FrameRequest,
      options?: {readonly reopen?: boolean; readonly live?: () => boolean},
    ) => Effect.Effect<DrawnFrame | null, SessionError>
  }
>()('exh/Sessions') {}

const parkedRow = (name: string, summary: SessionStore.ParkedSummary) => ({
  name,
  status: 'parked' as const,
  busy: false,
  queued: 0,
  ...summary,
  stateHash: null,
  lastUsed: null,
  openMs: 0,
})

const notSelected = () =>
  new SessionNotFound({
    session: null,
    reason: 'notSelected',
    hint: 'Pass --session <name> (or set EXH_SESSION), after `exh session.open --name <name>`.',
  })

const make = Effect.gen(function* () {
  const activity = yield* Activity.Activity
  const engine = yield* EngineHost.EngineHost
  const events = yield* EventHub.EventHub
  const log = yield* DaemonLog.DaemonLog
  const store = yield* SessionStore.SessionStore

  const sessions = new Map<string, Live>()
  /** Sessions being opened now: a web UI asks for the same one several times at once. */
  const opening = new Map<string, Deferred.Deferred<Opened, SessionError>>()

  yield* Effect.addFinalizer(() =>
    Effect.forEach(
      [...sessions.values()],
      session =>
        session.persist.pipe(
          Effect.catchCause(cause => Effect.sync(() => log.line(`[${session.name}] not saved: ${String(cause)}`))),
          Effect.andThen(session.close),
        ),
      {discard: true},
    ),
  )

  const close = Effect.fn('Sessions.close')(function* (name: string, {forget = false}: {forget?: boolean} = {}) {
    const session = sessions.get(name)
    if (session !== undefined) {
      yield* session.close
      if (sessions.get(name) === session) sessions.delete(name)
    }
    if (forget) yield* store.forget(name)
    return session !== undefined
  })

  const boot = Effect.fnUntraced(function* (name: string, {preset = 'asian', replace = false}: OpenOptions) {
    const live = sessions.get(name)
    if (live !== undefined) yield* close(name)
    if (replace) yield* store.forget(name)
    // What it continues from: the crashed page's last journaled state, else the copy on disk.
    const objectIds = new WeakMap<object, string>()
    const saved: SessionStore.SavedSession | null = live?.info().crashReason
      ? {meta: live.meta, journal: live.journal, state: live.state()}
      : replace
        ? null
        : yield* store.load(name, objectIds)
    const meta = saved === null ? {name, preset, createdAt: new Date().toISOString()} : {...saved.meta}
    const session = LiveSession.make({engine, store, events, log}, {meta, journal: saved?.journal, objectIds})
    sessions.set(name, session)
    const state: State | null = saved?.state ?? null
    return yield* Effect.gen(function* () {
      yield* session.openPage(meta.preset || preset)
      if (state !== null) {
        yield* session.restoreState(state)
        session.emit('session.recovered')
      }
      yield* session.persist
      session.emit('session.opened', {preset: meta.preset, recovered: state !== null})
      return {session, recovered: state !== null}
    }).pipe(
      Effect.tapCause(() =>
        Effect.andThen(
          session.closePage,
          Effect.sync(() => sessions.get(name) === session && sessions.delete(name)),
        ),
      ),
    )
  })

  const open = Effect.fn('Sessions.open')(function* (name: string, options: OpenOptions = {}) {
    if (!SessionStore.validSessionName(name))
      return yield* new InvalidInput({
        reason: `Invalid session name "${name}".`,
        hint: 'Use letters, digits, ".", "_" or "-" (max 64).',
      })
    const current = sessions.get(name)?.status()
    if (!options.replace && (opening.has(name) || current === 'ready' || current === 'starting'))
      return yield* new SessionExists({
        session: name,
        live: true,
        hint: 'Use it directly, close it, or pass --replace true.',
      })
    const opened = Deferred.makeUnsafe<Opened, SessionError>()
    opening.set(name, opened)
    // In a fiber of its own: other callers wait for it too, so it goes on when this one gives up.
    const fiber = yield* boot(name, options).pipe(
      Effect.onExit(exit =>
        Effect.sync(() => {
          if (opening.get(name) === opened) opening.delete(name)
          Deferred.doneUnsafe(opened, exit)
        }),
      ),
      Effect.forkDetach,
    )
    return yield* Fiber.join(fiber)
  })

  const get = Effect.fn('Sessions.get')(function* (selected: string | undefined) {
    // Who names no session means the one that `run` and `session.open` open without a name.
    const name = selected || 'default'
    const live = sessions.get(name)
    if (live?.status() === 'ready') return live
    const pending = opening.get(name)
    if (pending !== undefined) return (yield* Deferred.await(pending)).session
    if (live?.status() === 'crashed') return live // commands report page_crashed with a hint
    const saved = SessionStore.validSessionName(name) ? yield* store.summary(name) : null
    if (saved === null && !selected) return yield* notSelected()
    if (saved === null)
      return yield* new SessionNotFound({
        session: name,
        reason: 'notFound',
        hint: `Open one with \`exh session.open --name ${name}\`.`,
      })
    // Another caller may have started to open it while the disk was read.
    const racing = opening.get(name)
    if (racing !== undefined) return (yield* Deferred.await(racing)).session
    const ready = sessions.get(name)
    if (ready?.status() === 'ready') return ready
    return (yield* open(name)).session
  })

  const list = Effect.gen(function* () {
    // Read the parked copies first: a session can go live while the disk is read, and the live
    // list taken afterwards must win.
    const parked: Array<ReturnType<typeof parkedRow>> = []
    for (const name of yield* store.names) {
      if (sessions.has(name)) continue
      const saved = yield* store.summary(name).pipe(
        Effect.catch(error =>
          Effect.sync(() => {
            const cause = 'cause' in error ? error.cause : error
            log.line(`[${name}] could not list parked session: ${String(cause)}`)
            return null
          }),
        ),
      )
      if (saved !== null) parked.push(parkedRow(name, saved))
    }
    return [...[...sessions.values()].map(s => s.info()), ...parked.filter(row => !sessions.has(row.name))]
  })

  const info = Effect.fn('Sessions.info')(function* (name: string) {
    const live = sessions.get(name)
    if (live !== undefined) return live.info()
    const saved = SessionStore.validSessionName(name) ? yield* store.summary(name) : null
    if (saved === null) return yield* new SessionNotFound({session: name, reason: 'notFound'})
    return parkedRow(name, saved)
  })

  const park = Effect.fn('Sessions.park')(function* (name: string) {
    const session = sessions.get(name)
    if (session === undefined) return false
    yield* session.persist.pipe(
      Effect.catch(error => Effect.sync(() => log.line(`[${name}] could not save before parking: ${String(error)}`))),
    )
    return yield* close(name)
  })

  // Runs once per frame of a moving viewport, so it has no span of its own.
  const frame = Effect.fnUntraced(function* (
    name: string,
    viewer: string,
    request: () => FrameRequest,
    {reopen = true, live = () => false}: {readonly reopen?: boolean; readonly live?: () => boolean} = {},
  ) {
    activity.touch()
    const session = reopen ? yield* get(name) : sessions.get(name)
    if (session === undefined || (!reopen && session.status() !== 'ready')) return null
    const t0 = Date.now()
    const draw = Effect.suspend(() => renderFrame(session, request(), live())).pipe(
      Effect.map((image): DrawnFrame => ({...image, revision: session.journal.revision, ms: Date.now() - t0})),
    )
    // Not cut short when the viewer leaves: the page would be left in the middle of a frame.
    return yield* session.frame(viewer, Effect.uninterruptible(draw)).pipe(
      Effect.catch(error => {
        if (session.status() !== 'closed') return Effect.fail(error)
        return reopen ? Effect.fail(new SessionNotFound({session: name, reason: 'notOpen'})) : Effect.succeed(null)
      }),
    )
  })

  return Sessions.of({
    open,
    get,
    peek: name => sessions.get(name),
    live: () => [...sessions.values()],
    list,
    info,
    close,
    park,
    frame,
  })
})

export const layer = Layer.effect(Sessions, make)
