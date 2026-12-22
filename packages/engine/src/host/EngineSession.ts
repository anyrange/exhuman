import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Latch from 'effect/Latch'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Semaphore from 'effect/Semaphore'
import * as Stream from 'effect/Stream'
import * as SubscriptionRef from 'effect/SubscriptionRef'
import type {DocumentOrigin, EditOptions, EditPhase} from '../types/context.ts'
import type {EngineKey, EngineRuntime as LoadedRuntime, RangeBounds} from '../types/engine.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {LiftSurface, RuntimeBlendPlan, RuntimeFitOptions} from '../types/app.ts'
import type {EditorState} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
import * as BodySolver from './BodySolver.ts'
import * as Document from './Document.ts'
import * as EngineRuntime from './EngineRuntime.ts'
import * as Motion from './Motion.ts'
import * as Stage from './Stage.ts'
import * as Wardrobe from './Wardrobe.ts'

export type SessionErrorReason = 'uninitialized' | 'rigInvalid' | 'setupFailed' | 'taskFailed'

export class SessionError extends Schema.TaggedError<SessionError>()('SessionError', {
  reason: Schema.Literals(['uninitialized', 'rigInvalid', 'setupFailed', 'taskFailed']),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'uninitialized':
        return 'Engine session has not been initialized.'
      case 'rigInvalid':
        return 'Rig validation failed for this project.'
      case 'setupFailed':
        return 'Failed to configure the character scene.'
      case 'taskFailed':
        return 'Session task failed.'
    }
  }
}

export type SessionFailure =
  | SessionError
  | Document.EditRejected
  | Document.RigLocked
  | BodySolver.IdentityError
  | Stage.StageError
  | Wardrobe.WardrobeError
  | Motion.MotionError
  | AssetStore.AssetMissing
  | AssetStore.AttachmentError
  | EngineRuntime.EngineLoadError

export interface SessionStatus {
  readonly ready: boolean
  readonly busy: boolean
  readonly label: string
}

export interface SessionSetupOptions {
  readonly fit?: boolean | undefined
  readonly restore?: boolean | undefined
  readonly id?: string | undefined
  readonly origin?: DocumentOrigin | null | undefined
  readonly keep?: boolean | undefined
  readonly newProject?: boolean | undefined
  readonly fresh?: boolean | undefined
}

export interface SessionReplaceOptions {
  readonly fit?: boolean | undefined
  readonly keep?: boolean | undefined
  readonly restore?: boolean | undefined
  readonly newProject?: boolean | undefined
  readonly fresh?: boolean | undefined
  readonly id?: string | undefined
  readonly origin?: DocumentOrigin | null | undefined
}

export interface SessionDrawOptions {
  readonly fit?: boolean | undefined
  readonly follow?: boolean | undefined
  readonly ranges?: boolean | undefined
}

export interface SessionHostHooks {
  readonly stageHost?: (() => HTMLElement | undefined) | undefined
  readonly setBusyLabel?: ((label: string) => void) | undefined
  readonly notify?: ((label: string, error?: boolean) => void) | undefined
  readonly onError?: ((error: unknown) => void) | undefined
  readonly checkRig?: (state: EditorState, readAsset: (id: string) => Promise<Uint8Array<ArrayBuffer>>) => Promise<void>
}

export const defaultHostHooks: SessionHostHooks = {}

export class EngineSession extends Context.Service<
  EngineSession,
  {
    readonly initialize: (state: EditorState, options?: SessionSetupOptions) => Effect.Effect<void, SessionFailure>
    readonly ready: Effect.Effect<void>
    readonly idle: Effect.Effect<void>
    /** What `idle` is waiting for, in the words the page reports when the wait times out. */
    readonly busyReasonSync: () => string | undefined
    readonly status: Effect.Effect<SessionStatus>
    readonly statusChanges: Stream.Stream<SessionStatus>
    readonly currentState: Effect.Effect<EditorState, Document.EditRejected>
    readonly snapshot: (options?: {
      readonly includeView?: boolean | undefined
    }) => Effect.Effect<EditorState, Document.EditRejected>
    readonly edit: (
      write: (state: EditorState) => void,
      options?: EditOptions & {readonly phase?: EditPhase | undefined},
    ) => Effect.Effect<Document.DocumentEditResult, SessionFailure>
    readonly editSync: (
      write: (state: EditorState) => void,
      phase?: EditPhase,
      options?: EditOptions,
    ) => Effect.Effect<Document.DocumentEditResult | undefined, Document.EditRejected | Document.RigLocked>
    readonly abortEdit: () => Effect.Effect<boolean>
    readonly replace: (
      state: EditorState,
      options?: SessionReplaceOptions,
    ) => Effect.Effect<Document.Revision, SessionFailure>
    readonly restore: (
      state: EditorState,
      options?: {readonly fit?: boolean | undefined; readonly origin?: DocumentOrigin | null | undefined},
    ) => Effect.Effect<Document.Revision, SessionFailure>
    readonly setup: (state: EditorState, options?: SessionSetupOptions) => Effect.Effect<void, SessionFailure>
    readonly undo: Effect.Effect<Option.Option<Document.Revision>, SessionFailure>
    readonly redo: Effect.Effect<Option.Option<Document.Revision>, SessionFailure>
    readonly task: <A, E>(label: string, effect: Effect.Effect<A, E>) => Effect.Effect<A, E>
    readonly setPose: (id: string) => Effect.Effect<void, SessionFailure>
    readonly draw: (options?: SessionDrawOptions) => Effect.Effect<BodyFrame, SessionFailure>
    readonly openIdentity: (state: EditorState) => Effect.Effect<BodySolver.SolvedIdentity, SessionFailure>
    readonly planBlend: (state?: EditorState) => Effect.Effect<RuntimeBlendPlan | null, SessionFailure>
    readonly prepareBlend: (state?: EditorState) => Effect.Effect<void, SessionFailure>
    readonly bounds: Effect.Effect<RangeBounds[], SessionFailure>
    readonly measurements: Effect.Effect<string, SessionFailure>
    // Synchronous accessors for the thin compatibility bridge in host/boot.ts.
    readonly identitySync: () => BodySolver.SolvedIdentity | null
    readonly modelSync: () => BodyFrame | undefined
    readonly setModelSync: (frame: BodyFrame | undefined) => void
    readonly isBusySync: () => boolean
    readonly setBusySync: (busy: boolean) => void
    readonly reboundsSync: () => boolean
    readonly setReboundsSync: (value: boolean) => void
    readonly cachedBoundsSync: () => RangeBounds[] | null
    readonly setCachedBoundsSync: (bounds: RangeBounds[] | null) => void
    readonly rangeTableSync: () => RangeBounds[]
    readonly boundsSync: () => RangeBounds[]
    readonly fitIdentitySync: (follow?: boolean, state?: EditorState, options?: RuntimeFitOptions) => BodyFrame
    readonly drawSync: (fit?: boolean, follow?: boolean, ranges?: boolean) => BodyFrame
    /** Whether the last edits were steps of a drag whose clothes and hair still have to be fitted. */
    readonly isLiveSync: () => boolean
    /** Fit what live edits left out. The scene is then the one the same edits make without `live`. */
    readonly finishLive: Effect.Effect<void>
    readonly snapshotSync: (includeView?: boolean) => EditorState
    readonly presetChoicesSync: () => [key: string, label: string][]
    readonly blendChoicesSync: () => [key: string, label: string][]
  }
>()('exh/engine/EngineSession') {}

async function defaultCheckRig(
  state: EditorState,
  readAsset: (id: string) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<void> {
  const rigSchemaMod = await import('../rig/schema.ts')
  if (rigSchemaMod.isRigged(state)) {
    await rigSchemaMod.checkRig(state, readAsset)
  }
}

const make = (hostHooks: SessionHostHooks = defaultHostHooks) =>
  Effect.gen(function* () {
    const doc = yield* Document.Document
    const solver = yield* BodySolver.BodySolver
    const assets = yield* AssetStore.AssetStore
    const stage = yield* Stage.Stage
    const wardrobe = yield* Wardrobe.Wardrobe
    const motion = yield* Motion.Motion

    const semaphore = yield* Semaphore.make(1)
    const readyLatch = yield* Latch.make(false)
    const idleLatch = yield* Latch.make(true)
    const statusRef = yield* SubscriptionRef.make<SessionStatus>({ready: false, busy: false, label: ''})
    yield* Effect.addFinalizer(() => PubSub.shutdown(statusRef.pubsub))

    let identity: BodySolver.SolvedIdentity | null = null
    let model: BodyFrame | undefined
    let cachedBounds: RangeBounds[] | null = null
    let rebounds = false
    /** The body the clothes were last fitted to, while live edits only carry them along. */
    let carried: LiftSurface | null = null
    let readyFlag = false
    let busyDepth = 0
    let externalBusy = false
    let busyLabel = ''

    const currentRaw = (): ArrayLike<number> | null | undefined => (model as EpicFrame | undefined)?.raw

    const syncStatus = Effect.suspend(() => {
      const busy = busyDepth > 0 || externalBusy
      hostHooks.setBusyLabel?.(busy ? busyLabel : '')
      return SubscriptionRef.set(statusRef, {
        ready: readyFlag,
        busy,
        label: busy ? busyLabel : '',
      })
    })

    const withBusy = <A, E, R>(label: string, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.acquireUseRelease(
        Effect.gen(function* () {
          busyDepth++
          const previousLabel = busyLabel
          busyLabel = label
          if (busyDepth === 1 && !externalBusy) {
            yield* idleLatch.close
          }
          yield* syncStatus
          return previousLabel
        }),
        () => effect,
        previousLabel =>
          Effect.gen(function* () {
            busyDepth = Math.max(0, busyDepth - 1)
            busyLabel = previousLabel
            if (busyDepth === 0 && !externalBusy) {
              yield* idleLatch.open
            }
            yield* syncStatus
          }),
      )

    const fitIdentitySync = (follow = false, state?: EditorState, options?: RuntimeFitOptions): BodyFrame => {
      const activeIdentity = identity
      const activeState = state ?? doc.stateSync()
      if (!activeIdentity || !activeState) {
        throw Error('EngineSession has not been initialized.')
      }
      return solver.solve(activeIdentity, activeState, {
        follow,
        ...options,
      })
    }

    const rangeTableSync = (): RangeBounds[] => {
      const activeIdentity = identity
      const activeState = doc.stateSync()
      if (!activeIdentity || !activeState) return []
      return solver.ranges(activeIdentity, activeState, model)
    }

    const boundsSync = (): RangeBounds[] => {
      if (!cachedBounds) cachedBounds = rangeTableSync()
      return cachedBounds
    }

    const drawSync = (fit = false, follow = false, ranges = false): BodyFrame => {
      const activeState = doc.stateSync()
      if (!activeState) throw Error('EngineSession has not been initialized.')
      const frame = fitIdentitySync(follow, activeState, {inspectTeeth: false})
      model = frame
      wardrobe.setModelSync(frame)
      motion.setModelSync(frame)
      if (ranges) cachedBounds = rangeTableSync()
      presentSync(frame, activeState, fit)
      return frame
    }

    const presentSync = (frame: BodyFrame, activeState: EditorState, fit: boolean): void => {
      if (carried) wardrobe.endPreviewSync()
      carried = null
      motion.presentSync(frame, activeState, fit, (shown, fitStage) => {
        stage.present(shown, activeState.look, {fit: fitStage})
      })
    }

    const canDrawLive = (): boolean =>
      identity?.engine === 'epic' && stage.isMountedSync() && motion.isStillSync() && wardrobe.canPreviewSync()

    /**
     * Show a step of a drag. The body is solved exactly, since the next step continues from it. Fitting
     * the clothes and the hair takes several times as long and only shows in the last step, so until
     * `finishLive` the clothes move with the skin under them and the hair with the head.
     */
    const drawLiveSync = (follow: boolean, ranges: boolean): BodyFrame => {
      const activeState = doc.stateSync()
      if (!activeState || !model) throw Error('EngineSession has not been initialized.')
      // The solver writes the next body into the arrays of the last one.
      const surface = (carried ??= {
        base: Float32Array.from(model.positions),
        delta: new Float32Array(model.positions.length),
        scale: 1,
      })
      const frame = fitIdentitySync(follow, activeState, {inspectTeeth: false})
      model = frame
      wardrobe.setModelSync(frame)
      motion.setModelSync(frame)
      if (ranges) cachedBounds = rangeTableSync()
      const {base, delta} = surface
      for (let i = 0; i < base.length; i++) delta[i] = (frame.positions[i] ?? 0) - (base[i] ?? 0)
      if (activeState.look.clothing !== false) wardrobe.previewSurface(surface, frame)
      stage.present(frame, {...activeState.look, bodyEditing: true}, {draw: false})
      return frame
    }

    const finishLive = semaphore.withPermit(
      Effect.sync(() => {
        const activeState = doc.stateSync()
        if (carried && activeState && model) presentSync(model, activeState, false)
      }),
    )

    const openIdentityInternal = Effect.fn('EngineSession.openIdentityInternal')(function* (state: EditorState) {
      const opened = yield* solver.open(state, identity?.blendPlan)
      identity = opened
      doc.setStateSync(state)
      wardrobe.bindBodySync(opened.runtime.root)
      motion.bindBodySync(opened.runtime.root)
      return opened
    })

    const applyPreparedSetup = Effect.fn('EngineSession.applyPreparedSetup')(function* (
      prepared: Document.PreparedTransition,
    ) {
      const {state, viewpoint, fit, restore, keep, newProject} = prepared
      const {resumeTime} = motion.beforeSetupSync(prepared)
      wardrobe.clearSync()
      carried = null
      const changeEngine = !identity || identity.engine !== state.engine || !stage.isMountedSync()

      const rigCheck = hostHooks.checkRig ?? defaultCheckRig
      yield* Effect.tryPromise({
        try: () => rigCheck(state, id => Effect.runPromise(assets.get(id))),
        catch: cause => new SessionError({reason: 'rigInvalid', cause}),
      })

      const opened = yield* openIdentityInternal(state)
      yield* motion.prepare

      if (!restore && (!keep || newProject)) {
        motion.projectClipSync(state.startClip as string | null | undefined)
      }

      if (changeEngine) {
        motion.setEyeModeSync('off')
        const host = hostHooks.stageHost?.()
        if (host) {
          yield* stage.mount(host, opened.runtime.root)
        }
      } else {
        stage.clearComparison()
      }
      stage.camera.stop()
      yield* wardrobe.attach(opened.runtime.root)
      stage.setOptics(state.camera)
      stage.setProjection(Boolean(state.camera?.ortho))
      yield* stage.attach(state)

      if (viewpoint) {
        stage.camera.applyViewpointBeforeDraw(viewpoint)
      }

      drawSync(fit || changeEngine, false, true)
      stage.camera.applyViewpointAfterDraw(viewpoint, fit || changeEngine)

      if (resumeTime != null) {
        yield* motion.afterSetup(resumeTime)
      }
    })

    const initialize = Effect.fn('EngineSession.initialize')(function* (
      state: EditorState,
      options: SessionSetupOptions = {},
    ) {
      yield* semaphore.withPermit(
        withBusy(
          'Loading…',
          Effect.gen(function* () {
            const prepared = yield* doc.initialize(state, options)
            yield* applyPreparedSetup(prepared)
            readyFlag = true
            yield* readyLatch.open
            yield* syncStatus
          }),
        ),
      )
    })

    const runEditBody = (
      write: (state: EditorState) => void,
      phase: EditPhase,
      options: EditOptions,
    ): Effect.Effect<Document.DocumentEditResult, Document.EditRejected | Document.RigLocked> =>
      doc.edit(write, {
        ...options,
        phase,
        snapshotSolvedRaw: currentRaw,
        afterWrite: (_state, meta) => {
          const {measure, resetFit, scene = true, range, fit, live} = meta.options
          const adjust = meta.end && Boolean(range || measure || rebounds)
          if (scene) {
            const follow = Boolean(measure && !resetFit)
            const frame =
              live && !fit && canDrawLive() ? drawLiveSync(follow, adjust) : drawSync(Boolean(fit), follow, adjust)
            if (meta.end) rebounds = false
            return (frame as EpicFrame | undefined)?.raw
          }
          if (adjust) {
            cachedBounds = rangeTableSync()
          }
          if (meta.end) rebounds = false
          return currentRaw()
        },
        onRollback: () => {
          rebounds = false
          try {
            drawSync(false, false, true)
          } catch {
            // Preserve the original EditRejected failure if the rollback redraw also fails.
          }
        },
      })

    const edit = Effect.fn('EngineSession.edit')(function* (
      write: (state: EditorState) => void,
      options: EditOptions & {readonly phase?: EditPhase | undefined} = {},
    ) {
      const {phase = 'commit', ...rest} = options
      return yield* semaphore.withPermit(runEditBody(write, phase, rest))
    })

    const editSync = (
      write: (state: EditorState) => void,
      phase: EditPhase = 'commit',
      options: EditOptions = {},
    ): Effect.Effect<Document.DocumentEditResult | undefined, Document.EditRejected | Document.RigLocked> =>
      Effect.suspend(() => {
        if (busyDepth > 0 || externalBusy) return Effect.succeed(undefined)
        return runEditBody(write, phase, options)
      })

    wardrobe.bindSession({
      applyEdit: (write, options) =>
        semaphore.withPermit(runEditBody(write, 'commit', options ?? {})).pipe(Effect.asVoid),
      applyEditSync: (write, phase = 'commit', options = {}) => {
        void Effect.runSyncExit(editSync(write, phase, options))
      },
      isDynamicsRecovering: () => motion.dynamicsRecoveringSync(),
      updateDynamics: frame => motion.updateDynamicsSync(frame),
      ...(hostHooks.notify ? {notify: hostHooks.notify} : {}),
      ...(hostHooks.onError ? {onError: hostHooks.onError} : {}),
    })

    motion.bindSession({
      isBusy: () => busyDepth > 0 || externalBusy,
      applyEditSync: (write, phase = 'commit', options = {}) => {
        void Effect.runSyncExit(editSync(write, phase, options))
      },
      ...(hostHooks.notify ? {notify: hostHooks.notify} : {}),
      ...(hostHooks.onError ? {onError: hostHooks.onError} : {}),
    })

    const abortEdit = Effect.fn('EngineSession.abortEdit')(function* () {
      const restored = yield* doc.abortEdit(() => {
        rebounds = false
        drawSync(false, false, true)
      })
      return Option.isSome(restored)
    })

    const replace = Effect.fn('EngineSession.replace')(function* (
      state: EditorState,
      options: SessionReplaceOptions = {},
    ) {
      return yield* semaphore.withPermit(
        withBusy(
          '',
          doc.replace(state, {
            fit: options.fit,
            keep: options.keep,
            restore: options.restore,
            newProject: options.newProject,
            fresh: options.fresh,
            id: options.id,
            origin: options.origin,
            snapshotSolvedRaw: currentRaw,
            confirm: nextState => Effect.sync(() => wardrobe.confirmReplace(nextState.wardrobe)),
            apply: prepared =>
              Effect.gen(function* () {
                const restoreTests = wardrobe.clearTests(prepared.state.wardrobe)
                const outcome = yield* Effect.exit(applyPreparedSetup(prepared))
                if (outcome._tag === 'Failure') {
                  restoreTests()
                  return yield* Effect.failCause(outcome.cause)
                }
              }),
            rollback: prev =>
              applyPreparedSetup({
                state: prev.s,
                viewpoint: undefined,
                origin: prev.origin,
                fit: false,
                restore: true,
                keep: false,
                newProject: false,
                fresh: false,
                id: undefined,
              }),
          }),
        ),
      )
    })

    const restore = Effect.fn('EngineSession.restore')(function* (
      state: EditorState,
      options: {readonly fit?: boolean | undefined; readonly origin?: DocumentOrigin | null | undefined} = {},
    ) {
      return yield* semaphore.withPermit(
        withBusy(
          '',
          doc.restore(state, {
            fit: options.fit,
            origin: options.origin,
            snapshotSolvedRaw: currentRaw,
            apply: prepared => applyPreparedSetup(prepared),
            rollback: prev =>
              applyPreparedSetup({
                state: prev.s,
                viewpoint: undefined,
                origin: prev.origin,
                fit: false,
                restore: true,
                keep: false,
                newProject: false,
                fresh: false,
                id: undefined,
              }),
          }),
        ),
      )
    })

    const setup = Effect.fn('EngineSession.setup')(function* (state: EditorState, options: SessionSetupOptions = {}) {
      if (options.restore) {
        yield* restore(state, {fit: options.fit, origin: options.origin})
        return
      }
      if (!readyFlag) {
        yield* initialize(state, options)
        return
      }
      yield* semaphore.withPermit(
        withBusy(
          '',
          doc.restore(state, {
            fit: options.fit ?? true,
            origin: options.origin,
            snapshotSolvedRaw: currentRaw,
            apply: prepared =>
              applyPreparedSetup({
                ...prepared,
                restore: Boolean(options.restore),
                keep: Boolean(options.keep),
                newProject: Boolean(options.newProject),
                fresh: Boolean(options.fresh),
                id: options.id,
              }),
          }),
        ),
      )
    })

    const travel = (dir: -1 | 1, label: string) =>
      Effect.suspend(() =>
        semaphore.withPermit(
          withBusy(
            label,
            (dir < 0 ? doc.undo : doc.redo)({
              comparing: stage.comparingSync(),
              snapshotSolvedRaw: currentRaw,
              confirm: nextState => Effect.sync(() => wardrobe.confirmReplace(nextState.wardrobe)),
              apply: prepared =>
                Effect.gen(function* () {
                  const restoreTests = wardrobe.clearTests(prepared.state.wardrobe)
                  const outcome = yield* Effect.exit(applyPreparedSetup(prepared))
                  if (outcome._tag === 'Failure') {
                    restoreTests()
                    return yield* Effect.failCause(outcome.cause)
                  }
                }),
              rollback: prev =>
                applyPreparedSetup({
                  state: prev.s,
                  viewpoint: undefined,
                  origin: prev.origin,
                  fit: false,
                  restore: true,
                  keep: false,
                  newProject: false,
                  fresh: false,
                  id: undefined,
                }),
            }),
          ),
        ),
      )

    const undo = travel(-1, 'Undoing…').pipe(Effect.withSpan('EngineSession.undo'))
    const redo = travel(1, 'Redoing…').pipe(Effect.withSpan('EngineSession.redo'))

    const task = <A, E>(label: string, effect: Effect.Effect<A, E>): Effect.Effect<A, E> =>
      semaphore.withPermit(withBusy(label, effect)).pipe(Effect.withSpan('EngineSession.task'))

    const setPose = Effect.fn('EngineSession.setPose')(function* (id: string) {
      const current = yield* doc.current
      motion.stopSync(false)
      const isolatedHands = stage.isolatedHandsSync()
      const reframePair =
        isolatedHands && (id !== current.pose || Boolean(current.poseOffsets) || current.poseGround != null)
      yield* edit(
        s => {
          if (s.poseOffsets) {
            s.angles = {}
            s.translations = {}
            s.poseOffsets = null
            delete s.keepRootHeight
          }
          delete s.poseGround
          s.pose = id
        },
        {panel: false},
      )
      stage.camera.reframeAfterPose(reframePair)
    })

    const draw = Effect.fn('EngineSession.draw')(function* (options: SessionDrawOptions = {}) {
      if (!identity) {
        return yield* Effect.fail(new SessionError({reason: 'uninitialized', cause: Error('Session not initialized')}))
      }
      return yield* Effect.try({
        try: () => drawSync(Boolean(options.fit), Boolean(options.follow), Boolean(options.ranges)),
        catch: cause => new SessionError({reason: 'setupFailed', cause}),
      })
    })

    const openIdentity = Effect.fn('EngineSession.openIdentity')(function* (state: EditorState) {
      return yield* openIdentityInternal(state)
    })

    const planBlend = Effect.fn('EngineSession.planBlend')(function* (state?: EditorState) {
      if (!identity) {
        return yield* Effect.fail(new SessionError({reason: 'uninitialized', cause: Error('Session not initialized')}))
      }
      const target = state ?? (yield* doc.current)
      return yield* solver.planBlend(identity, target, identity.blendPlan)
    })

    const prepareBlend = Effect.fn('EngineSession.prepareBlend')(function* (state?: EditorState) {
      if (!identity) {
        return yield* Effect.fail(new SessionError({reason: 'uninitialized', cause: Error('Session not initialized')}))
      }
      const target = state ?? (yield* doc.current)
      yield* solver.prepareBlend(identity, target)
    })

    const bounds: Effect.Effect<RangeBounds[], SessionFailure> = Effect.suspend(() => {
      if (!identity) {
        return Effect.fail(new SessionError({reason: 'uninitialized', cause: Error('Session not initialized')}))
      }
      return Effect.succeed(boundsSync())
    }).pipe(Effect.withSpan('EngineSession.bounds'))

    const measurements: Effect.Effect<string, SessionFailure> = Effect.gen(function* () {
      if (!identity) {
        return yield* Effect.fail(new SessionError({reason: 'uninitialized', cause: Error('Session not initialized')}))
      }
      const state = yield* doc.current
      return solver.measurements(identity, state, model, boundsSync())
    }).pipe(Effect.withSpan('EngineSession.measurements'))

    const snapshot = Effect.fn('EngineSession.snapshot')(function* (options?: {
      readonly includeView?: boolean | undefined
    }) {
      return yield* doc.snapshot({
        includeView: options?.includeView,
        saveView: stage.comparingSync() ? undefined : stage.camera.save,
        solvedRaw: currentRaw(),
      })
    })

    const snapshotSync = (includeView = false): EditorState =>
      doc.snapshotSync({
        includeView,
        saveView: stage.comparingSync() ? undefined : stage.camera.save,
        solvedRaw: currentRaw(),
      })

    const ready: Effect.Effect<void> = readyLatch.await.pipe(Effect.withSpan('EngineSession.ready'))

    const idle: Effect.Effect<void> = Effect.gen(function* () {
      yield* readyLatch.await
      // One subsystem can start work while another is awaited, so return only when all are open at once.
      do {
        yield* idleLatch.await
        yield* wardrobe.idle
        yield* motion.idle
      } while (!idleLatch.isOpen() || !wardrobe.isIdleSync() || !motion.isIdleSync())
    }).pipe(Effect.withSpan('EngineSession.idle'))

    const busyReasonSync = (): string | undefined => {
      if (!readyFlag) return 'Editor is still starting.'
      if (!idleLatch.isOpen()) return 'Editor task running.'
      if (!wardrobe.isIdleSync()) return 'Clothing bake running.'
      if (!motion.isIdleSync()) return 'Animation clip loading.'
      return undefined
    }

    const status: Effect.Effect<SessionStatus> = SubscriptionRef.get(statusRef)

    const currentEngineKey = (): EngineKey => {
      const state = doc.stateSync()
      return state?.engine === 'momentum' ? 'momentum' : 'epic'
    }

    const presetChoicesSync = () => solver.presetChoices(currentEngineKey())

    const blendChoicesSync = () => {
      const runtime: LoadedRuntime | undefined = identity?.runtime
      if (!runtime) return presetChoicesSync()
      return solver.blendChoices(runtime, currentEngineKey())
    }

    return EngineSession.of({
      initialize,
      ready,
      idle,
      busyReasonSync,
      status,
      statusChanges: SubscriptionRef.changes(statusRef),
      currentState: doc.current,
      snapshot,
      edit,
      editSync,
      abortEdit,
      replace,
      restore,
      setup,
      undo,
      redo,
      task,
      setPose,
      draw,
      openIdentity,
      planBlend,
      prepareBlend,
      bounds,
      measurements,
      identitySync: () => identity,
      modelSync: () => model,
      setModelSync: frame => {
        model = frame
        wardrobe.setModelSync(frame)
        motion.setModelSync(frame)
      },
      isBusySync: () => busyDepth > 0 || externalBusy,
      setBusySync: busy => {
        externalBusy = busy
        if (busy) idleLatch.closeUnsafe()
        else if (busyDepth === 0) idleLatch.openUnsafe()
      },
      reboundsSync: () => rebounds,
      setReboundsSync: value => {
        rebounds = value
      },
      cachedBoundsSync: () => cachedBounds,
      setCachedBoundsSync: value => {
        cachedBounds = value
      },
      rangeTableSync,
      boundsSync,
      fitIdentitySync,
      drawSync,
      isLiveSync: () => carried !== null,
      finishLive,
      snapshotSync,
      presetChoicesSync,
      blendChoicesSync,
    })
  })

export const layer = Layer.effect(EngineSession, make())

export const layerWith = (hostHooks: SessionHostHooks) => Layer.effect(EngineSession, make(hostHooks))
