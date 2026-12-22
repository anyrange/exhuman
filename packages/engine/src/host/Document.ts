import * as Cause from 'effect/Cause'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as SubscriptionRef from 'effect/SubscriptionRef'
import type {Checkpoint, DocumentOrigin, EditOptions, EditPhase} from '../types/context.ts'
import type {EditorState, Viewpoint} from '../types/state.ts'
import {freeze, sameValue} from '../app/snapshots.ts'
import * as IdGenerator from './IdGenerator.ts'

const MAX_HISTORY = 90
const clone = structuredClone

export const Revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(Schema.brand('Revision'))
export type Revision = typeof Revision.Type

const decodeRevision = Schema.decodeSync(Revision)

export class RigLocked extends Schema.TaggedError<RigLocked>()('RigLocked', {
  operation: Schema.Literals(['edit', 'replace']),
  lockMessage: Schema.String,
}) {
  override get message() {
    return this.lockMessage
  }
}

export type EditRejectionReason =
  | 'uninitialized'
  | 'writeFailed'
  | 'applyFailed'
  | 'replaceDeclined'
  | 'replaceFailed'
  | 'restoreFailed'
  | 'travelFailed'

export class EditRejected extends Schema.TaggedError<EditRejected>()('EditRejected', {
  reason: Schema.Literals([
    'uninitialized',
    'writeFailed',
    'applyFailed',
    'replaceDeclined',
    'replaceFailed',
    'restoreFailed',
    'travelFailed',
  ]),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'uninitialized':
        return 'Document has not been initialized.'
      case 'writeFailed':
        return 'Document edit failed while updating state.'
      case 'applyFailed':
        return 'Document edit failed while applying changes.'
      case 'replaceDeclined':
        return 'Document replacement was declined.'
      case 'replaceFailed':
        return 'Document replacement failed.'
      case 'restoreFailed':
        return 'Document restore failed.'
      case 'travelFailed':
        return 'History navigation failed.'
    }
  }
}

export type DocumentChangeKind = 'init' | 'edit' | 'replace' | 'restore' | 'undo' | 'redo'

export interface DocumentChange {
  readonly kind: DocumentChangeKind
  readonly revision: Revision
  readonly state: EditorState
  readonly origin: DocumentOrigin | null
}

export interface DocumentInitOptions {
  readonly id?: string | undefined
  readonly origin?: DocumentOrigin | null | undefined
  readonly fresh?: boolean | undefined
  readonly fit?: boolean | undefined
  readonly restore?: boolean | undefined
  readonly keep?: boolean | undefined
  readonly newProject?: boolean | undefined
}

export interface PreparedTransition {
  readonly state: EditorState
  readonly viewpoint: Viewpoint | undefined
  readonly origin: DocumentOrigin | null
  readonly fit: boolean
  readonly restore: boolean
  readonly keep: boolean
  readonly newProject: boolean
  readonly fresh: boolean
  readonly id: string | undefined
}

export interface DocumentSnapshotOptions {
  readonly includeView?: boolean | undefined
  readonly saveView?: (() => Viewpoint | undefined) | undefined
  readonly solvedRaw?: ArrayLike<number> | null | undefined
}

export interface DocumentEditResult {
  readonly revision: Revision
  readonly changed: boolean
  readonly ended: boolean
}

export interface DocumentEditOptions extends EditOptions {
  readonly phase?: EditPhase | undefined
  readonly afterWrite?: (
    state: EditorState,
    meta: {readonly before: Checkpoint; readonly end: boolean; readonly options: EditOptions},
  ) => ArrayLike<number> | null | undefined
  readonly onRollback?: (restored: Checkpoint) => void
  readonly snapshotSolvedRaw?: () => ArrayLike<number> | null | undefined
}

export interface DocumentReplaceOptions {
  readonly fit?: boolean | undefined
  readonly keep?: boolean | undefined
  readonly restore?: boolean | undefined
  readonly newProject?: boolean | undefined
  readonly fresh?: boolean | undefined
  readonly id?: string | undefined
  readonly origin?: DocumentOrigin | null | undefined
  readonly confirm?: (state: EditorState) => Effect.Effect<boolean, unknown>
  readonly apply?: (prepared: PreparedTransition) => Effect.Effect<void, unknown>
  readonly rollback?: (previous: Checkpoint) => Effect.Effect<void, unknown>
  readonly snapshotSolvedRaw?: () => ArrayLike<number> | null | undefined
}

export interface DocumentRestoreOptions {
  readonly fit?: boolean | undefined
  readonly origin?: DocumentOrigin | null | undefined
  readonly apply?: (prepared: PreparedTransition) => Effect.Effect<void, unknown>
  readonly rollback?: (previous: Checkpoint) => Effect.Effect<void, unknown>
  readonly snapshotSolvedRaw?: () => ArrayLike<number> | null | undefined
}

export interface DocumentTravelOptions {
  readonly comparing?: boolean | undefined
  readonly confirm?: (state: EditorState) => Effect.Effect<boolean, unknown>
  readonly apply?: (prepared: PreparedTransition) => Effect.Effect<void, unknown>
  readonly rollback?: (previous: Checkpoint) => Effect.Effect<void, unknown>
  readonly snapshotSolvedRaw?: () => ArrayLike<number> | null | undefined
}

export interface DocumentHistoryDepth {
  readonly undo: number
  readonly redo: number
}

export interface DocumentBackend {
  readonly isRigged: (state: EditorState) => boolean
  readonly identityKey: (state: EditorState) => string
  readonly lockMessage: string
  readonly resetPoint: (state: EditorState) => DocumentOrigin
}

export class Document extends Context.Service<
  Document,
  {
    readonly initialize: (
      state: EditorState,
      options?: DocumentInitOptions,
    ) => Effect.Effect<PreparedTransition, EditRejected>
    readonly current: Effect.Effect<EditorState, EditRejected>
    readonly changes: Stream.Stream<DocumentChange>
    readonly revision: Effect.Effect<Revision>
    readonly historyDepth: Effect.Effect<DocumentHistoryDepth>
    readonly snapshot: (options?: DocumentSnapshotOptions) => Effect.Effect<EditorState, EditRejected>
    readonly checkpoint: (options?: DocumentSnapshotOptions) => Effect.Effect<Checkpoint, EditRejected>
    readonly remember: (entry: Checkpoint | null | undefined) => Effect.Effect<void>
    readonly edit: (
      write: (state: EditorState) => void,
      options?: DocumentEditOptions,
    ) => Effect.Effect<DocumentEditResult, EditRejected | RigLocked>
    readonly abortEdit: (onRollback?: (restored: Checkpoint) => void) => Effect.Effect<Option.Option<Checkpoint>>
    readonly replace: (
      state: EditorState,
      options?: DocumentReplaceOptions,
    ) => Effect.Effect<Revision, EditRejected | RigLocked>
    readonly restore: (state: EditorState, options?: DocumentRestoreOptions) => Effect.Effect<Revision, EditRejected>
    readonly undo: (options?: DocumentTravelOptions) => Effect.Effect<Option.Option<Revision>, EditRejected>
    readonly redo: (options?: DocumentTravelOptions) => Effect.Effect<Option.Option<Revision>, EditRejected>
    // Synchronous bridge reads for legacy subsystems during M2-M4 migration.
    readonly stateSync: () => EditorState | undefined
    readonly setStateSync: (state: EditorState) => void
    readonly originSync: () => DocumentOrigin | null
    readonly setOriginSync: (origin: DocumentOrigin | null) => void
    readonly pendingSync: () => Checkpoint | null
    readonly setPendingSync: (pending: Checkpoint | null) => void
    readonly undoStackSync: () => Checkpoint[]
    readonly redoStackSync: () => Checkpoint[]
    readonly setUndoStackSync: (entries: Checkpoint[]) => void
    readonly setRedoStackSync: (entries: Checkpoint[]) => void
    readonly snapshotSync: (options?: DocumentSnapshotOptions) => EditorState
  }
>()('exh/engine/Document') {}

async function loadDefaultBackend(): Promise<DocumentBackend> {
  const [rigSchemaMod, resetMod] = await Promise.all([import('../rig/schema.ts'), import('../app/reset.ts')])
  return {
    isRigged: state => rigSchemaMod.isRigged(state),
    identityKey: state => rigSchemaMod.identityKey(state),
    lockMessage: rigSchemaMod.lockMessage,
    resetPoint: state => {
      const point = resetMod.resetPoint(state, undefined)
      return {
        state: point.state,
        ...(point.id !== undefined ? {id: point.id} : {}),
      }
    },
  }
}

function makeSnapshot(state: EditorState, options?: DocumentSnapshotOptions): EditorState {
  const copy = clone(state)
  if (options?.includeView && options.saveView) {
    const view = options.saveView()
    if (view) copy.viewpoint = view
  }
  const raw = options?.solvedRaw
  if (copy.engine === 'epic' && raw && Object.keys(copy.targets).length) {
    copy.solved = Array.from(raw)
  }
  return copy
}

const make = (providedBackend?: DocumentBackend) =>
  Effect.gen(function* () {
    const ids = yield* IdGenerator.IdGenerator
    const ref = yield* SubscriptionRef.make<DocumentChange | null>(null)
    yield* Effect.addFinalizer(() => PubSub.shutdown(ref.pubsub))

    let backend: DocumentBackend | undefined = providedBackend
    let currentState: EditorState | undefined
    let currentOrigin: DocumentOrigin | null = null
    let pending: Checkpoint | null = null
    let undoStack: Checkpoint[] = []
    let redoStack: Checkpoint[] = []
    let rev: Revision = decodeRevision(0)

    const ensureBackend = Effect.fn('Document.ensureBackend')(function* () {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new EditRejected({reason: 'uninitialized', cause}),
      })
      backend = loaded
      return loaded
    })

    const requireState = (): Effect.Effect<EditorState, EditRejected> =>
      currentState
        ? Effect.succeed(currentState)
        : Effect.fail(new EditRejected({reason: 'uninitialized', cause: Error('Document not initialized')}))

    const publish = (kind: DocumentChangeKind, nextRev: Revision, state: EditorState, origin: DocumentOrigin | null) =>
      SubscriptionRef.set(ref, {kind, revision: nextRev, state, origin})

    const bumpRevision = (): Revision => {
      rev = decodeRevision(rev + 1)
      return rev
    }

    const prepareState = (
      rawState: EditorState,
      resolvedBackend: DocumentBackend,
      options: DocumentInitOptions = {},
    ): PreparedTransition => {
      const {fit = true, restore = false, id, origin, keep = false, newProject = false, fresh = false} = options
      let state = rawState
      const viewpoint = state.viewpoint
      if (viewpoint) {
        state = {...state}
        delete state.viewpoint
      }
      if (state.engine === 'epic') state.hairHistoryId ??= id || ids.next()
      if (origin?.state?.hairHistoryId) state.hairHistoryId = origin.state.hairHistoryId
      const resolvedOrigin: DocumentOrigin | null = origin ?? resolvedBackend.resetPoint(state)
      if (fresh && resolvedOrigin) resolvedOrigin.fresh = true
      return {
        state,
        viewpoint,
        origin: resolvedOrigin,
        fit,
        restore,
        keep,
        newProject,
        fresh,
        id,
      }
    }

    const pushUndo = (entry: Checkpoint | null | undefined): void => {
      if (!entry) return
      undoStack.push(entry)
      if (undoStack.length > MAX_HISTORY) undoStack.shift()
      redoStack.length = 0
    }

    const snapshotSync = (options?: DocumentSnapshotOptions): EditorState => {
      if (!currentState) throw Error('Document has not been initialized.')
      return makeSnapshot(currentState, options)
    }

    /** A read-only snapshot for the history, sharing what did not change since the last one. */
    let frozen: EditorState | undefined
    const freezeState = (solvedRaw?: ArrayLike<number> | null): EditorState => {
      if (!currentState) throw Error('Document has not been initialized.')
      const live = {...currentState}
      if (live.engine === 'epic' && solvedRaw && Object.keys(live.targets).length) live.solved = Array.from(solvedRaw)
      const next = freeze(live, frozen)
      frozen = next
      return next
    }

    const makeCheckpoint = (options?: DocumentSnapshotOptions): Checkpoint => ({
      s: freezeState(options?.solvedRaw),
      origin: currentOrigin,
    })

    const initialize = Effect.fn('Document.initialize')(function* (
      state: EditorState,
      options: DocumentInitOptions = {},
    ) {
      const resolvedBackend = yield* ensureBackend()
      const prepared = prepareState(state, resolvedBackend, options)
      currentState = prepared.state
      currentOrigin = prepared.origin
      pending = null
      undoStack = []
      redoStack = []
      rev = decodeRevision(0)
      yield* publish('init', rev, currentState, currentOrigin)
      return prepared
    })

    const current: Effect.Effect<EditorState, EditRejected> = Effect.suspend(() => requireState())

    const revision: Effect.Effect<Revision> = Effect.sync(() => rev)

    const historyDepth: Effect.Effect<DocumentHistoryDepth> = Effect.sync(() => ({
      undo: undoStack.length,
      redo: redoStack.length,
    }))

    const snapshot = Effect.fn('Document.snapshot')(function* (options?: DocumentSnapshotOptions) {
      const state = yield* requireState()
      return makeSnapshot(state, options)
    })

    const checkpoint = Effect.fn('Document.checkpoint')(function* (options?: DocumentSnapshotOptions) {
      const state = yield* requireState()
      return {s: makeSnapshot(state, options), origin: currentOrigin}
    })

    const remember = Effect.fn('Document.remember')(function* (entry: Checkpoint | null | undefined) {
      yield* Effect.sync(() => {
        pushUndo(entry)
      })
    })

    const abortEdit = Effect.fn('Document.abortEdit')(function* (onRollback?: (restored: Checkpoint) => void) {
      const saved = pending
      pending = null
      if (!saved) return Option.none<Checkpoint>()
      currentState = clone(saved.s)
      currentOrigin = saved.origin
      onRollback?.({...saved, s: currentState})
      yield* publish('edit', rev, currentState, currentOrigin)
      return Option.some(saved)
    })

    const edit = Effect.fn('Document.edit')(function* (
      write: (state: EditorState) => void,
      options: DocumentEditOptions = {},
    ) {
      const state = yield* requireState()
      const resolvedBackend = yield* ensureBackend()
      const phase: EditPhase = options.phase ?? 'commit'
      const end = phase !== 'drag'
      const {measure, scene = true} = options
      if (!pending) {
        pending = makeCheckpoint({solvedRaw: options.snapshotSolvedRaw?.()})
      }
      const before = pending

      try {
        write(state)
      } catch (cause) {
        currentState = clone(before.s)
        currentOrigin = before.origin
        pending = null
        options.onRollback?.({...before, s: currentState})
        return yield* Effect.fail(new EditRejected({reason: 'writeFailed', cause}))
      }

      if (
        resolvedBackend.isRigged(before.s) &&
        resolvedBackend.identityKey(state) !== resolvedBackend.identityKey(before.s)
      ) {
        currentState = clone(before.s)
        currentOrigin = before.origin
        pending = null
        return yield* Effect.fail(new RigLocked({operation: 'edit', lockMessage: resolvedBackend.lockMessage}))
      }

      if (measure) {
        state.solved = null
        const layer = state.layers.at(-1)
        if (layer?.sources.some(v => v.weight > 0)) layer.sealed = true
      }

      let rawFromApply: ArrayLike<number> | null | undefined
      try {
        rawFromApply = options.afterWrite?.(state, {before, end, options})
      } catch (cause) {
        currentState = clone(before.s)
        currentOrigin = before.origin
        pending = null
        options.onRollback?.({...before, s: currentState})
        return yield* Effect.fail(new EditRejected({reason: 'applyFailed', cause}))
      }

      if (
        measure &&
        scene &&
        state.ranges?.creatorFit &&
        Object.keys(before.s.targets).length &&
        !Object.keys(state.targets).length
      ) {
        const raw = rawFromApply ?? options.snapshotSolvedRaw?.()
        if (raw) state.solved = Array.from(raw)
      }

      let changed = false
      if (end) {
        const after = freezeState(rawFromApply ?? options.snapshotSolvedRaw?.())
        changed = !sameValue(before.s, after)
        if (changed) {
          pushUndo(before)
          const nextRev = bumpRevision()
          pending = null
          yield* publish('edit', nextRev, state, currentOrigin)
          return {revision: nextRev, changed: true, ended: true}
        }
        pending = null
      }
      return {revision: rev, changed, ended: end}
    })

    const replace = Effect.fn('Document.replace')(function* (
      nextState: EditorState,
      options: DocumentReplaceOptions = {},
    ) {
      const state = yield* requireState()
      const resolvedBackend = yield* ensureBackend()

      if (
        !options.newProject &&
        resolvedBackend.isRigged(state) &&
        state.rig?.signature === nextState.rig?.signature &&
        resolvedBackend.identityKey(state) !== resolvedBackend.identityKey(nextState)
      ) {
        return yield* Effect.fail(new RigLocked({operation: 'replace', lockMessage: resolvedBackend.lockMessage}))
      }

      if (!options.newProject && options.confirm) {
        const allowed = yield* options
          .confirm(nextState)
          .pipe(Effect.mapError(cause => new EditRejected({reason: 'replaceFailed', cause})))
        if (!allowed) {
          return yield* Effect.fail(new EditRejected({reason: 'replaceDeclined', cause: undefined}))
        }
      }

      const prev = makeCheckpoint({solvedRaw: options.snapshotSolvedRaw?.()})
      const prevUndo = undoStack.slice()
      const prevRedo = redoStack.slice()
      const targetOrigin = options.newProject ? options.origin : currentOrigin

      const prepared = prepareState(nextState, resolvedBackend, {
        fit: options.fit,
        keep: options.keep,
        restore: options.restore,
        id: options.id,
        origin: targetOrigin,
        newProject: options.newProject,
        fresh: options.fresh,
      })

      if (options.newProject) {
        undoStack = []
        redoStack = []
      }

      currentState = prepared.state
      currentOrigin = prepared.origin
      pending = null

      if (options.apply) {
        const applyResult = yield* Effect.exit(options.apply(prepared))
        if (applyResult._tag === 'Failure') {
          currentState = clone(prev.s)
          currentOrigin = prev.origin
          pending = null
          undoStack = prevUndo
          redoStack = prevRedo
          if (options.rollback) {
            yield* options.rollback({...prev, s: currentState}).pipe(Effect.ignore)
          }
          return yield* Effect.fail(new EditRejected({reason: 'replaceFailed', cause: Cause.squash(applyResult.cause)}))
        }
      }

      if (!options.newProject) {
        pushUndo(prev)
      }
      const nextRev = bumpRevision()
      yield* publish('replace', nextRev, currentState, currentOrigin)
      return nextRev
    })

    const restore = Effect.fn('Document.restore')(function* (
      nextState: EditorState,
      options: DocumentRestoreOptions = {},
    ) {
      const state = yield* requireState()
      const resolvedBackend = yield* ensureBackend()
      const prev = makeCheckpoint({solvedRaw: options.snapshotSolvedRaw?.()})
      const next = clone(nextState)
      const fit = options.fit ?? next.preset !== state.preset
      let origin = options.origin !== undefined ? options.origin : currentOrigin
      if (origin?.state && next.hairHistoryId && origin.state.hairHistoryId !== next.hairHistoryId) {
        origin = {...origin, state: {...origin.state, hairHistoryId: next.hairHistoryId}}
      }

      const prepared = prepareState(next, resolvedBackend, {
        fit,
        origin,
        restore: true,
      })
      currentState = prepared.state
      currentOrigin = prepared.origin
      pending = null

      if (options.apply) {
        const applyResult = yield* Effect.exit(options.apply(prepared))
        if (applyResult._tag === 'Failure') {
          currentState = clone(prev.s)
          currentOrigin = prev.origin
          pending = null
          if (options.rollback) {
            yield* options.rollback({...prev, s: currentState}).pipe(Effect.ignore)
          }
          return yield* Effect.fail(new EditRejected({reason: 'restoreFailed', cause: Cause.squash(applyResult.cause)}))
        }
      }

      const nextRev = bumpRevision()
      yield* publish('restore', nextRev, currentState, currentOrigin)
      return nextRev
    })

    const travel = (dir: -1 | 1, options: DocumentTravelOptions = {}) =>
      Effect.gen(function* () {
        yield* requireState()
        const resolvedBackend = yield* ensureBackend()
        const from = dir < 0 ? undoStack : redoStack
        const to = dir < 0 ? redoStack : undoStack
        const next = from.at(-1)
        if (!next) return Option.none<Revision>()

        if (options.confirm) {
          const allowed = yield* options
            .confirm(next.s)
            .pipe(Effect.mapError(cause => new EditRejected({reason: 'travelFailed', cause})))
          if (!allowed) return Option.none<Revision>()
        }

        const last = makeCheckpoint({solvedRaw: options.snapshotSolvedRaw?.()})
        const fit = last.s.preset !== next.s.preset || Boolean(options.comparing)
        const prepared = prepareState(clone(next.s), resolvedBackend, {
          fit,
          origin: next.origin,
          restore: true,
        })

        currentState = prepared.state
        currentOrigin = prepared.origin
        pending = null

        if (options.apply) {
          const applyResult = yield* Effect.exit(options.apply(prepared))
          if (applyResult._tag === 'Failure') {
            currentState = clone(last.s)
            currentOrigin = last.origin
            pending = null
            if (options.rollback) {
              yield* options.rollback({...last, s: currentState}).pipe(Effect.ignore)
            }
            return yield* Effect.fail(
              new EditRejected({reason: 'travelFailed', cause: Cause.squash(applyResult.cause)}),
            )
          }
        }

        to.push(last)
        from.pop()
        const nextRev = bumpRevision()
        yield* publish(dir < 0 ? 'undo' : 'redo', nextRev, currentState, currentOrigin)
        return Option.some(nextRev)
      })

    const undo = Effect.fn('Document.undo')(function* (options?: DocumentTravelOptions) {
      return yield* travel(-1, options)
    })

    const redo = Effect.fn('Document.redo')(function* (options?: DocumentTravelOptions) {
      return yield* travel(1, options)
    })

    const changes: Stream.Stream<DocumentChange> = SubscriptionRef.changes(ref).pipe(
      Stream.filter((entry): entry is DocumentChange => entry !== null),
    )

    return Document.of({
      initialize,
      current,
      changes,
      revision,
      historyDepth,
      snapshot,
      checkpoint,
      remember,
      edit,
      abortEdit,
      replace,
      restore,
      undo,
      redo,
      stateSync: () => currentState,
      setStateSync: state => {
        currentState = state
      },
      originSync: () => currentOrigin,
      setOriginSync: origin => {
        currentOrigin = origin
      },
      pendingSync: () => pending,
      setPendingSync: entry => {
        pending = entry
      },
      undoStackSync: () => undoStack,
      redoStackSync: () => redoStack,
      setUndoStackSync: entries => {
        undoStack = entries
      },
      setRedoStackSync: entries => {
        redoStack = entries
      },
      snapshotSync,
    })
  })

export const layer = Layer.effect(Document, make())

export const layerWith = (backend: DocumentBackend) => Layer.effect(Document, make(backend))
