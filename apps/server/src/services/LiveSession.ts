// One open session: a browser page with the engine, and its journal. Work on a session runs one job at
// a time; different sessions run beside each other. Sessions.ts opens, finds and parks them.
import {
  EngineCrashed,
  EngineFailure,
  InvalidInput,
  isAgentLabel,
  SessionNotFound,
  SetupRequired,
  type CommandError,
  type EngineExportFormat,
  type GameExportRequest,
  type Preset,
  type RenderRequest,
  type SessionStatus,
  type CompareRequest,
  type DiffRequest,
  type SheetRequest,
  type TextureResolution,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import * as Semaphore from 'effect/Semaphore'
import * as Stream from 'effect/Stream'
import type {Page} from 'playwright-core'
import {
  diffValues,
  Journal,
  sameState,
  stateHash,
  without,
  type JournalEntry,
  type RecordMeta,
  type State,
} from '../journal.ts'
import type * as DaemonLog from './DaemonLog.ts'
import type * as EngineHost from './EngineHost.ts'
import * as EngineTransport from './EngineTransport.ts'
import type * as EventHub from './EventHub.ts'
import type * as SessionStore from './SessionStore.ts'

export type SessionError = CommandError | SessionStore.SessionStoreError

/** The services a live session works with. */
export interface Dependencies {
  readonly engine: EngineHost.EngineHost['Service']
  readonly store: SessionStore.SessionStore['Service']
  readonly events: EventHub.EventHub['Service']
  readonly log: DaemonLog.DaemonLog['Service']
}

export interface Initial {
  readonly meta: SessionStore.SessionMeta
  readonly journal?: Journal | undefined
  readonly objectIds?: WeakMap<object, string> | undefined
}

export type LiveSession = ReturnType<typeof make>

/** How long a page may take to start its engine (it loads the character and solves it). */
const ENGINE_START_MS = 180_000
/** How long close() waits for queued work before it closes the page anyway. */
const CLOSE_WAIT = '10 seconds'
const REASON_LIMIT = 1900

export const make = (
  {engine, store, events, log}: Dependencies,
  {meta, journal = new Journal(), objectIds = new WeakMap()}: Initial,
) => {
  const {name} = meta
  const queue = Semaphore.makeUnsafe(1)
  let status: SessionStatus = 'starting'
  let crashReason = ''
  let pending = 0
  let lastUsed = Date.now()
  let state: State | null = null
  let openMs = 0
  // Where opening the page spent its time: starting the engine (0 when warm), loading the page until its
  // engine is ready, and the first state read.
  let openPhases = {engineMs: 0, pageMs: 0, hookMs: 0}
  let page: Page | null = null
  let pageScope: Scope.Closeable | null = null
  let rpc: EngineTransport.EngineRpcConnection | null = null
  let viewport = {width: 1024, height: 1024}
  /** Latest preview-frame ticket per viewer (see frame). */
  const frameTickets = new Map<string, number>()
  /** Set once close() is called: frames still waiting in the queue give up instead of drawing. */
  let closing = false

  const say = (text: string) => log.line(`[${name}] ${text}`)

  const emit = (type: string, data: Record<string, unknown> = {}) =>
    events.publish({
      type,
      session: name,
      revision: journal.revision,
      at: new Date().toISOString(),
      ...(type === 'state.changed' && state ? {stateHash: stateHash(state)} : {}),
      ...data,
    })

  /** Run `job` after the work already queued on this session. */
  const enqueue = <A, E, R>(job: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        pending += 1
      }),
      () => queue.withPermit(job),
      // Released before the caller goes on, so info() right after an awaited job is idle.
      () =>
        Effect.sync(() => {
          pending -= 1
          lastUsed = Date.now()
        }),
    )

  // --- the page -------------------------------------------------------------------

  const markCrashed = (reason: string) => {
    if (status === 'closed' || status === 'crashed') return
    status = 'crashed'
    crashReason = reason
    say(reason)
    emit('session.crashed', {reason})
  }

  const closePage = Effect.suspend(() => {
    const scope = pageScope
    pageScope = null
    page = null
    rpc = null
    return scope === null ? Effect.void : Scope.close(scope, Exit.void)
  })

  const inBrowser = <A>(run: () => Promise<A>) => Effect.tryPromise({try: run, catch: error => error})

  const watchPage = (opened: Page, url: string, errors: Array<string>) => {
    opened.on('pageerror', error => {
      errors.push(error.message)
      say(`pageerror ${error.message}`)
    })
    opened.on('console', message => {
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
        say(`console ${message.text().slice(0, 300)}`)
    })
    opened.on('response', response => {
      if (response.status() >= 400) say(`http ${response.status()} ${response.url().replace(url, '/').slice(0, 200)}`)
    })
    opened.on('crash', () => markCrashed('The editor page crashed (renderer process died).'))
    opened.on('close', () => {
      if (status === 'ready' && page === opened) markCrashed('The editor page closed unexpectedly.')
    })
  }

  /** Why the page did not start. One that never connected usually logged the reason. */
  const startFailure = (errors: ReadonlyArray<string>) => (error: unknown) => {
    if (Schema.is(SetupRequired)(error)) return error
    const answered = EngineTransport.isEngineError(error)
    const reason = answered
      ? error.message
      : (errors.at(-1) ?? (error instanceof Error ? error.message : String(error)))
    return new EngineFailure({
      stage: 'start',
      reason: `The editor failed to start: ${reason}`.slice(0, REASON_LIMIT),
      ...(answered && 'hint' in error && error.hint !== undefined ? {hint: error.hint} : {}),
    })
  }

  const openPage = Effect.fn('LiveSession.openPage')(function* (preset: string) {
    const t0 = Date.now()
    status = 'starting'
    const {url} = yield* engine.start
    const transport = yield* engine.transport
    const tPage = Date.now()
    yield* closePage
    const scope = yield* Scope.make()
    pageScope = scope
    viewport = {width: 1024, height: 1024}
    const errors: Array<string> = []
    yield* Effect.gen(function* () {
      const context = yield* Effect.acquireRelease(engine.newContext, opened =>
        Effect.promise(() => opened.close().catch(() => {})),
      )
      const opened = yield* inBrowser(() => context.newPage())
      page = opened
      watchPage(opened, url, errors)
      opened.setDefaultTimeout(ENGINE_START_MS)
      const ticket = yield* Effect.acquireRelease(
        transport.register(name, {
          onDisconnect: reason => {
            if (status === 'ready' && pageScope === scope)
              markCrashed(`The engine RPC channel closed unexpectedly: ${reason}`)
          },
        }),
        registered => registered.cancel,
      )
      yield* inBrowser(() =>
        opened.addInitScript((config: unknown) => {
          ;(globalThis as {__EXH_ENGINE_RPC__?: unknown}).__EXH_ENGINE_RPC__ = config
        }, ticket.bootstrap),
      )
      yield* inBrowser(() => opened.goto(`${url}index.html?qa=1&preset=${encodeURIComponent(preset)}`))
      // The page connects once its engine has started, or failed to: then the handshake says why.
      const connection = yield* ticket.awaitConnected(ENGINE_START_MS)
      yield* Effect.addFinalizer(() => connection.close)
      rpc = connection
    }).pipe(
      Scope.provide(scope),
      Effect.tapCause(() => closePage),
      Effect.mapError(startFailure(errors)),
    )
    const tHook = Date.now()
    status = 'ready'
    crashReason = ''
    yield* readState
    openMs = Date.now() - t0
    openPhases = {engineMs: tPage - t0, pageMs: tHook - tPage, hookMs: Date.now() - tHook}
  })

  /**
   * Close the page after the work already queued, so a frame or command in flight never sees its
   * page vanish. A page that hangs must not keep the session open, so the wait has a limit.
   */
  const close = Effect.fn('LiveSession.close')(function* () {
    if (status === 'closed') return
    closing = true
    const shut = Effect.suspend(() => {
      if (status === 'closed') return Effect.void
      status = 'closed'
      return closePage
    })
    const done = yield* Effect.timeoutOption(enqueue(shut), CLOSE_WAIT)
    if (Option.isNone(done)) {
      say(`closing without waiting for its queue, which is still busy after ${CLOSE_WAIT}`)
      yield* shut
    }
    emit('session.closed')
  })

  const notOpen = () =>
    new SessionNotFound({session: name, reason: 'notOpen', hint: 'Open it with `exh session.open`.'})

  const crashed = () =>
    new EngineCrashed({
      session: name,
      reason: crashReason,
      hint: `Run \`exh session.open ${name}\` to reopen it from its last journaled state (revision ${journal.revision}).`,
    })

  // --- engine calls ---------------------------------------------------------------

  /** Call the engine in this session's page. */
  const call = <A, E>(use: (client: EngineTransport.EngineRpcClient) => Effect.Effect<A, E>) =>
    Effect.suspend((): Effect.Effect<A, CommandError> => {
      if (status === 'crashed') return Effect.fail(crashed())
      if (status === 'closed' || rpc === null) return Effect.fail(notOpen())
      return use(rpc.client).pipe(
        Effect.catchCause(cause =>
          Effect.suspend(() => {
            if (status === 'crashed') return Effect.fail(crashed())
            if (Cause.hasInterruptsOnly(cause))
              return Effect.fail(new EngineCrashed({session: name, reason: 'The engine call was interrupted.'}))
            return Effect.fail(EngineTransport.engineCallError(name, Cause.squash(cause)))
          }),
        ),
      )
    })

  /** Run an engine command (packages/engine/src/commands) in the page, with input its contract decoded. */
  const runCommand = (command: string, input: unknown, {live = false}: {live?: boolean} = {}) =>
    call(client => client['Command.Run']({command, input, ...(live ? {live} : {})})).pipe(
      Effect.map(({output}) => output),
    )

  const readState: Effect.Effect<State, CommandError> = call(client => client['Document.Get']()).pipe(
    Effect.map(document => {
      state = document.state as State
      return state
    }),
  )

  const restoreState = Effect.fn('LiveSession.restoreState')(function* (wanted: State) {
    yield* call(client => client['Document.Restore']({state: JSON.parse(JSON.stringify(wanted))}))
    const now = yield* readState
    if (sameState(now, wanted)) return
    say(`restore mismatch ${JSON.stringify(diffValues(wanted, now, 5, '', 8))}`)
    yield* new EngineFailure({
      stage: 'restore',
      reason: 'The editor did not reproduce the stored state exactly.',
      hint: 'The difference is in `exh daemon.logs`.',
    })
  })

  const setViewport = Effect.fn('LiveSession.setViewport')(function* (width: number, height: number) {
    const current = page
    if (current === null) return yield* status === 'crashed' ? crashed() : notOpen()
    // Keep the CSS viewport modest; the drawing buffer is sized separately.
    const scale = Math.min(1, 1400 / Math.max(width, height))
    const size = {width: Math.max(64, Math.round(width * scale)), height: Math.max(64, Math.round(height * scale))}
    // Only the aspect matters (the drawing buffer is sized per render), so a
    // same-aspect request at another size (a low-res drag frame, then the
    // full-res settle frame) reuses the page as is instead of a ~100 ms resize.
    if (size.width * viewport.height === size.height * viewport.width) return
    yield* inBrowser(async () => {
      await current.setViewportSize(size)
      // Let the stage's ResizeObserver apply the new aspect before rendering.
      await current.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
    }).pipe(
      Effect.mapError(error =>
        status === 'crashed'
          ? crashed()
          : new EngineFailure({stage: 'render', reason: String(error).slice(0, REASON_LIMIT)}),
      ),
    )
    viewport = size
  })

  // --- journaled work -------------------------------------------------------------

  const persist = Effect.suspend(() => store.save({meta, state, journal, objectIds, isOpen: () => status !== 'closed'}))

  const rollback = (before: State) =>
    Effect.gen(function* () {
      if (status !== 'ready') return
      if (sameState(yield* readState, before)) return
      yield* restoreState(before)
      say('rolled back a failed command')
    }).pipe(Effect.catchCause(cause => Effect.sync(() => say(`rollback failed: ${Cause.pretty(cause)}`))))

  /** Run an edit as one journal step; roll back on failure. */
  const mutate = Effect.fn('LiveSession.mutate')(function* <A, E, R>(
    command: string,
    input: unknown,
    edit: Effect.Effect<A, E, R>,
    record: RecordMeta = {},
  ) {
    const before = yield* readState
    const result = yield* edit.pipe(Effect.tapCause(() => rollback(before)))
    const after = yield* readState
    const entry = journal.record(command, input, before, after, record)
    if (entry) {
      yield* persist
      emit('state.changed', {
        command,
        changed: entry.changed,
        client: record.client ?? null,
        ...(entry.merged ? {merged: true} : {}),
      })
    }
    return {result, entry}
  })

  /** Walk the history `steps` times. A step whose state cannot be restored goes back where it was. */
  const travel = Effect.fn('LiveSession.travel')(function* (
    direction: 'undo' | 'redo',
    steps: number,
    client: string | undefined,
  ) {
    const undo = direction === 'undo'
    const done: Array<JournalEntry> = []
    if (client !== undefined && isAgentLabel(client)) {
      while (done.length < steps) {
        const entry = journal.ownStep(direction, client)
        if (!entry) break
        const current = yield* readState
        const next = without(current, entry)
        if (next === null) {
          const later = journal.laterStepOn(entry)
          // The steps before this one are done and journaled: they stay.
          if (done.length > 0) break
          return yield* new InvalidInput({
            reason: `Cannot ${direction} step ${entry.revision} (${entry.command}) of "${client}"${later ? `: step ${later.revision} (${later.command}) of "${later.client ?? 'api'}" changed the same values since` : ': the same values changed since'}.`,
            hint: 'Set the values you want instead, or run `undo` without an agent name to walk back every step.',
          })
        }
        yield* mutate(direction, {}, restoreState(next), {client, reverts: entry.revision})
        done.push(entry)
      }
      return done
    }
    while (done.length < steps) {
      const entry = undo ? journal.takeUndo() : journal.takeRedo()
      if (!entry) break
      yield* restoreState(undo ? entry.before : entry.after).pipe(
        Effect.tapCause(() => Effect.sync(() => (undo ? journal.revertUndo(entry) : journal.revertRedo(entry)))),
      )
      done.push(entry)
    }
    if (done.length > 0) {
      yield* persist
      emit('state.changed', {command: direction, changed: done.flatMap(e => e.changed), client: client ?? null})
    }
    return done
  })

  /**
   * Latest-wins preview frames. Each viewer (one browser tab) holds a ticket; a frame still queued
   * behind other work when a newer one from the same viewer arrives gives null instead of drawing
   * a stale camera.
   */
  const frame = <A, E, R>(viewer: string, draw: Effect.Effect<A, E, R>): Effect.Effect<A | null, E, R> =>
    Effect.suspend(() => {
      const ticket = (frameTickets.get(viewer) ?? 0) + 1
      frameTickets.set(viewer, ticket)
      const oldest = frameTickets.keys().next().value
      if (frameTickets.size > 64 && oldest !== undefined) frameTickets.delete(oldest)
      return enqueue(
        Effect.suspend((): Effect.Effect<A | null, E, R> =>
          closing || frameTickets.get(viewer) !== ticket ? Effect.succeed(null) : draw,
        ),
      )
    })

  /** `inside` is true when asked by a command that runs on this session's own queue. */
  const info = ({inside = false}: {inside?: boolean} = {}) => {
    const queued = Math.max(0, pending - (inside ? 1 : 0))
    return {
      name,
      status,
      busy: queued > 0,
      queued,
      preset: meta.preset,
      characterName: typeof state?.name === 'string' ? state.name : null,
      revision: journal.revision,
      undo: journal.undo.length,
      redo: journal.redo.length,
      snapshots: [...journal.snapshots.keys()],
      stateHash: state ? stateHash(state) : null,
      createdAt: meta.createdAt,
      lastUsed: new Date(lastUsed).toISOString(),
      openMs,
      openPhases,
      source: meta.source ?? null,
      savedPath: meta.savedPath ?? null,
      crashReason: crashReason || undefined,
    }
  }

  return {
    name,
    meta,
    journal,
    status: () => status,
    /** The document as it was last read from the page. */
    state: () => state,
    lastUsed: () => lastUsed,
    hello: () => rpc?.hello ?? null,
    /** The browser page, for the integration tests that look inside it. */
    page: () => page,
    emit,
    enqueue,
    openPage,
    closePage,
    close: close(),
    call,
    runCommand,
    waitIdle: call(client => client['Engine.Idle']()),
    readState,
    restoreState,
    resetPreset: (preset: Preset) => call(client => client['Document.Reset']({preset})),
    saveProject: call(client => client['Project.Save']()),
    openProject: (bytes: Uint8Array) => call(client => client['Project.Open']({bytes})),
    renderStill: (request: RenderRequest) => call(client => client['Render.Still'](request)),
    renderSheet: (request: SheetRequest) => call(client => client['Render.Sheet'](request)),
    renderCompare: (request: CompareRequest) => call(client => client['Render.Compare'](request)),
    renderDiff: (request: DiffRequest) => call(client => client['Render.Diff'](request)),
    exportFile: (format: EngineExportFormat, resolution?: typeof TextureResolution.Type, clips?: readonly string[]) =>
      call(client =>
        client['Export.File']({
          format,
          ...(resolution !== undefined ? {resolution} : {}),
          ...(clips !== undefined ? {clips} : {}),
        }),
      ),
    exportGame: (request: GameExportRequest) => call(client => Stream.runCollect(client['Export.Game'](request))),
    setViewport,
    persist,
    mutate,
    travel,
    frame,
    info,
  }
}
