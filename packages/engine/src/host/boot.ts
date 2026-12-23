/**
 * Boot entry of the engine page (`packages/engine/index.html`), which the daemon opens in headless
 * Chrome. It composes the Effect services of this folder, mounts the character of the `preset` query
 * parameter and serves `EngineRpcs` to the daemon over a WebSocket. When the engine cannot start, it
 * connects anyway, so that the daemon gets the reason.
 *
 * For tests and debugging the page has `window.exhuman` (the API the RPC handlers call),
 * `window.exhHost` (the services) and `window.exh` (the context object that the modules under
 * `src/app` read, answered by the services). `<html data-ready="true">` marks a started engine.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import {setClock} from '../platform/clock.ts'
import type {Checkpoint, DocumentOrigin, EditOptions, EditPhase, ReplaceOptions} from '../types/context.ts'
import type {EngineKey, EngineRoot, EngineRuntime as LoadedRuntime, IdentityFile, RangeBounds} from '../types/engine.ts'
import type {BodyFrame} from '../types/frame.ts'
import type {RuntimeBlendPlan, RuntimeFitOptions} from '../types/app.ts'
import type {CameraTools, CropId, Side, Stage as RawStage, ViewId} from '../types/stage.ts'
import type {EditorState} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
import {createBackend, createFailedBackend} from './backend.ts'
import * as BodySolver from './BodySolver.ts'
import * as Capture from './Capture.ts'
import * as Document from './Document.ts'
import * as EngineClock from './EngineClock.ts'
import * as EngineRuntime from './EngineRuntime.ts'
import * as EngineSession from './EngineSession.ts'
import * as Exporter from './Exporter.ts'
import * as Groom from './Groom.ts'
import * as IdGenerator from './IdGenerator.ts'
import * as Motion from './Motion.ts'
import type {
  EngineApi,
  HeadlessClothingFacade,
  HeadlessContext,
  HeadlessDom,
  HeadlessDynamicsFacade,
  HeadlessEyeFacade,
  HeadlessFootLiftFacade,
  HeadlessMotionFacade,
  SetupOptions,
} from './page-api.ts'
import * as Stage from './Stage.ts'
import * as Transport from './transport.ts'
import * as Wardrobe from './Wardrobe.ts'

export function makeLayer(hostHooks: EngineSession.SessionHostHooks = EngineSession.defaultHostHooks) {
  const base = Layer.mergeAll(EngineClock.layer, IdGenerator.layer, AssetStore.layer)
  const withRuntimeAndStage = Layer.mergeAll(EngineRuntime.layer, Stage.layer).pipe(Layer.provideMerge(base))
  const withCore = Layer.mergeAll(Document.layer, BodySolver.layer, Groom.layer).pipe(
    Layer.provideMerge(withRuntimeAndStage),
  )
  const withWardrobe = Wardrobe.layer.pipe(Layer.provideMerge(withCore))
  const withMotion = Motion.layer.pipe(Layer.provideMerge(withWardrobe))
  const withSession = EngineSession.layerWith(hostHooks).pipe(Layer.provideMerge(withMotion))
  return Layer.mergeAll(Capture.layer, Exporter.layer).pipe(Layer.provideMerge(withSession))
}

export const layer = makeLayer()

export interface HeadlessHostHandle {
  readonly engine: EngineKey
  readonly clock: EngineClock.EngineClock['Service']
  readonly ids: IdGenerator.IdGenerator['Service']
  readonly assets: AssetStore.AssetStore['Service']
  readonly runtime: EngineRuntime.EngineRuntime['Service']
  readonly document: Document.Document['Service']
  readonly bodySolver: BodySolver.BodySolver['Service']
  readonly stage: Stage.Stage['Service']
  readonly groom: Groom.Groom['Service']
  readonly wardrobe: Wardrobe.Wardrobe['Service']
  readonly motion: Motion.Motion['Service']
  readonly session: EngineSession.EngineSession['Service']
  readonly capture: Capture.Capture['Service']
  readonly exporter: Exporter.Exporter['Service']
  readonly runEffect: <A, E>(effect: Effect.Effect<A, E, never>) => Promise<A>
  readonly dispose: () => Promise<void>
  /** Runs a command of `src/commands`, as the daemon does. */
  readonly runCommand: (command: string, input: unknown) => Promise<unknown>
  /** Closes the channel to the daemon. */
  disconnect?: () => Promise<void>
}

interface HeadlessWindow extends Window {
  exh?: HeadlessContext
  exhHost?: HeadlessHostHandle
  exhuman?: EngineApi
  __EXH_ENGINE_RPC__?: unknown
}

function unwrapFailure(error: unknown): Error {
  if (
    error instanceof Document.EditRejected ||
    error instanceof EngineSession.SessionError ||
    error instanceof Stage.StageError ||
    error instanceof Groom.GroomError ||
    error instanceof Wardrobe.WardrobeError ||
    error instanceof Motion.MotionError ||
    error instanceof Capture.CaptureError ||
    error instanceof Exporter.ExportError
  ) {
    if (error.cause instanceof Error) return unwrapFailure(error.cause)
    if (typeof error.cause === 'string' && error.cause.length > 0) return Error(error.cause)
    return Error(error.message)
  }
  if (error instanceof Error) return error
  return Error(String(error))
}

export async function startHeadlessPage(): Promise<void> {
  const page = window as HeadlessWindow
  const bootstrap = Transport.takeBootstrap(page)
  const app = document.querySelector<HTMLElement>('#app') ?? document.body
  const host = document.querySelector<HTMLElement>('#view') ?? document.createElement('div')
  if (!host.parentElement) {
    host.id = 'view'
    host.className = 'canvas-host'
    app.replaceChildren(host)
  }

  const dom: HeadlessDom = {
    host,
    references: {active: false},
    busy: {textContent: ''},
  }

  let ctx: HeadlessContext | undefined

  const hostHooks: EngineSession.SessionHostHooks = {
    stageHost: () => host,
    setBusyLabel: label => {
      dom.busy.textContent = label
    },
    notify: (label, error) => {
      ctx?.notify(label, error)
    },
    onError: error => {
      if (ctx) ctx.error(error)
      else console.error(error)
    },
  }

  const managed = ManagedRuntime.make(makeLayer(hostHooks))
  window.addEventListener(
    'pagehide',
    () => {
      void managed.dispose()
    },
    {once: true},
  )

  const params = new URLSearchParams(location.search)
  const engineKey: EngineKey = params.get('engine') === 'momentum' ? 'momentum' : 'epic'

  const program = Effect.gen(function* () {
    const clock = yield* EngineClock.EngineClock
    const ids = yield* IdGenerator.IdGenerator
    const assets = yield* AssetStore.AssetStore
    const engineRuntime = yield* EngineRuntime.EngineRuntime
    const doc = yield* Document.Document
    const bodySolver = yield* BodySolver.BodySolver
    const stage = yield* Stage.Stage
    const groom = yield* Groom.Groom
    const wardrobe = yield* Wardrobe.Wardrobe
    const motion = yield* Motion.Motion
    const session = yield* EngineSession.EngineSession
    const capture = yield* Capture.Capture
    const exporter = yield* Exporter.Exporter

    const initialData = yield* engineRuntime.load(engineKey)

    const loadEngine = (key: string): Promise<LoadedRuntime> => {
      const target: EngineKey = key === 'momentum' ? 'momentum' : 'epic'
      return managed.runPromise(engineRuntime.load(target))
    }

    const runSessionEdit = (write: (state: EditorState) => void, phase: EditPhase, options: EditOptions): void => {
      const exit = managed.runSyncExit(session.editSync(write, phase, options))
      if (exit._tag === 'Success') return
      const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
      if (err instanceof Document.RigLocked) {
        ctx?.notify(err.message)
        return
      }
      ctx?.error(unwrapFailure(err ?? exit.cause))
    }

    const runSessionReplace = async (state: EditorState, options: ReplaceOptions = {}): Promise<boolean> => {
      const replaceOptions: EngineSession.SessionReplaceOptions = {
        fit: typeof options.fit === 'boolean' ? options.fit : undefined,
        keep: typeof options.keep === 'boolean' ? options.keep : undefined,
        restore: typeof options.restore === 'boolean' ? options.restore : undefined,
        newProject: Boolean(options.newProject),
        fresh: typeof options.fresh === 'boolean' ? options.fresh : undefined,
        id: options.id,
        origin: options.origin as DocumentOrigin | null | undefined,
      }
      const exit = await managed.runPromiseExit(session.replace(state, replaceOptions))
      if (exit._tag === 'Success') return true
      const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
      if (err instanceof Document.EditRejected && err.reason === 'replaceDeclined') return false
      throw unwrapFailure(err ?? exit.cause)
    }

    const runSessionRestore = async (state: EditorState, options?: {fit?: boolean; origin?: DocumentOrigin | null}) => {
      const exit = await managed.runPromiseExit(session.restore(state, options))
      if (exit._tag === 'Success') return
      const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
      throw unwrapFailure(err ?? exit.cause)
    }

    const runSessionSetup = async (state: EditorState, options: SetupOptions = {}) => {
      const exit = await managed.runPromiseExit(session.setup(state, options))
      if (exit._tag === 'Success') return
      const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
      throw unwrapFailure(err ?? exit.cause)
    }

    const runSessionTask = async <T>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
      if (session.isBusySync()) return undefined
      const exit = await managed.runPromiseExit(
        session.task(
          label,
          Effect.tryPromise({
            try: fn,
            catch: cause => cause,
          }),
        ),
      )
      if (exit._tag === 'Success') return exit.value
      const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
      ctx?.error(unwrapFailure(err ?? exit.cause))
      return undefined
    }

    const runSessionTravel = (dir: number): Promise<void> | undefined => {
      const stack = dir < 0 ? doc.undoStackSync() : doc.redoStackSync()
      if (!stack.length || session.isBusySync()) return undefined
      return managed.runPromiseExit(dir < 0 ? session.undo : session.redo).then(exit => {
        if (exit._tag === 'Success') return
        const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
        ctx?.error(unwrapFailure(err ?? exit.cause))
      })
    }

    return yield* Effect.tryPromise({
      try: async () => {
        const [runtimeMod, storageMod, qualityMod, headlessMod, commandsMod] = await Promise.all([
          import('../app/runtime.ts'),
          import('../app/storage.ts'),
          import('../studio/quality.ts'),
          import('../automation/headless.ts'),
          import('../commands/index.ts'),
        ])

        const preset = params.get('preset') ?? ''
        const initial = runtimeMod.stateFor(preset, engineKey, initialData.library)
        const quality = params.get('quality')
        if (quality && qualityMod.profileNames.includes(quality)) {
          initial.look.quality = qualityMod.qualitySet(quality)
        }
        const pose = params.get('pose')
        if (pose && Object.hasOwn(initialData.root.poses, pose)) {
          initial.pose = pose
        }
        if (params.get('sculpt') === 'off') initial.custom = false

        const eyesFacade: HeadlessEyeFacade = {
          set: value => motion.setEyeModeSync(value),
          still: fn => motion.holdEyesStillPromise(fn),
          seed: fn => motion.seedEyes(fn),
          get mode() {
            return motion.eyeModeSync()
          },
        }

        const clothingFacade: HeadlessClothingFacade = {
          attach: () => wardrobe.attachSync(),
          clear: () => wardrobe.clearSync(),
          sync: () => wardrobe.syncUi(),
          instances: () => wardrobe.instancesSync(),
          previewSurface: (surface, frame) => wardrobe.previewSurface(surface, frame),
          committed: (fn, forceStill) => wardrobe.committed(fn, forceStill),
          animateGrip: () => wardrobe.animateGrip(),
          hasDraft: target => wardrobe.hasDraft(target),
          confirmReplace: target => wardrobe.confirmReplace(target),
          clearTests: target => wardrobe.clearTests(target),
          damageStatus: id => wardrobe.damageStatusSync(id),
          bakeDamage: () => wardrobe.bakeDamageSync(),
          restoreIntact: () => wardrobe.restoreIntactSync(),
          contactLayer: id => wardrobe.contactLayerSync(id),
          previewSnapshot: frame => wardrobe.previewSnapshotSync(frame),
          get baking() {
            return wardrobe.isBakingSync()
          },
          restStatus: id => wardrobe.restStatusSync(id),
          restError: id => wardrobe.restErrorSync(id),
          clearRest: id => wardrobe.clearRestSync(id),
          baked: id => wardrobe.bakedSync(id),
          diagnostics: id => wardrobe.diagnosticsSync(id),
          elasticEdges: id => wardrobe.elasticEdgesSync(id),
          tearFields: id => wardrobe.tearFieldsSync(id),
          contactAtHole: (id, tear, anchor) => wardrobe.contactAtHoleSync(id, tear, anchor),
          contact: (id, side, point) => wardrobe.contactSync(id, side, point),
        }

        const dynamicsFacade: HeadlessDynamicsFacade = {
          update: (source, time, seek, checkpoint) => motion.updateDynamicsSync(source, time, seek, checkpoint),
          enter: () => {},
          hide: () => {},
          clear: () => motion.clearDynamicsSync(),
          active: () => motion.dynamicsActiveSync(),
          settings: () => motion.dynamicsSettingsSync(),
          tools: () => motion.dynamicsToolsSync(),
          committedTools: () => motion.committedDynamicsToolsSync(),
          hasGarments: () => motion.hasGarmentsSync(),
          recovering: () => motion.dynamicsRecoveringSync(),
          get enabled() {
            return motion.dynamicsEnabledSync()
          },
          get frame() {
            return motion.dynamicsFrameSync()
          },
        }

        const motionFacade: HeadlessMotionFacade = {
          projectClip: id => motion.projectClipSync(id),
          redraw: () => motion.redrawSync(),
          play: () => {
            if (motion.isPlayingSync()) motion.pauseSync()
            else void motion.startSync(motion.idSync(), 1, null)
          },
          step: delta => motion.stepSync(delta),
          stop: (redraw, cancel) => motion.stopSync(redraw, cancel),
          cancelPreview: () => motion.stopSync(true, true),
          pause: () => motion.pauseSync(),
          still: fn => motion.stillPromise(fn),
          start: (id, dir, seconds) => motion.startSync(id, dir, seconds),
          refresh: fit => motion.refreshSync(fit),
          startRoutine: at => motion.startRoutineSync(at),
          hasClip: id => motion.hasClipSync(id),
          get suspended() {
            return motion.isSuspendedSync()
          },
          get provisional() {
            return false
          },
          get clothing() {
            return motion.isClothingSync()
          },
          get dynamic() {
            return motion.isDynamicSync()
          },
          get baking() {
            return motion.isBakingSync()
          },
          get template() {
            return motion.templateSync()
          },
          get model() {
            return motion.modelSync()
          },
          get active() {
            return motion.isActiveSync()
          },
          get playing() {
            return motion.isPlayingSync()
          },
          get time() {
            return motion.timeSync()
          },
          get id() {
            return motion.idSync()
          },
          get loading() {
            return motion.isLoadingSync()
          },
        }

        const footLiftFacade: HeadlessFootLiftFacade = {
          get active() {
            return motion.footLiftActiveSync()
          },
          get side() {
            return motion.footLiftSideSync()
          },
          toggle: side => motion.toggleFootLiftSync(side),
          cancel: redraw => motion.cancelFootLiftSync(redraw),
          update: (frame, drag) => motion.updateFootLiftSync(frame, drag),
          closeUp: (angle, side) => motion.footLiftCloseUpSync(angle, side),
          refresh: () => motion.refreshFootLiftSync(),
        }

        // Thin compatibility facade over M1-M4 Effect services; zero duplicate state is kept here.
        const activeCtx: HeadlessContext = {
          dom,
          inspector: {select() {}, refresh() {}},
          files: {
            activate: next =>
              runSessionReplace(next.state, {
                newProject: true,
                origin: next.origin,
                ...(next.id !== undefined ? {id: next.id} : {}),
                ...(next.fresh !== undefined ? {fresh: next.fresh} : {}),
              }),
          },
          get s(): EditorState {
            return doc.stateSync() ?? initial
          },
          set s(value: EditorState) {
            doc.setStateSync(value)
          },
          get runtime(): LoadedRuntime {
            return session.identitySync()?.runtime ?? initialData
          },
          set runtime(_value: LoadedRuntime) {},
          get library() {
            return session.identitySync()?.library ?? initialData.library
          },
          set library(_value) {},
          get body(): EngineRoot {
            return session.identitySync()?.body ?? initialData.root
          },
          set body(_value: EngineRoot) {},
          get file(): IdentityFile | null | undefined {
            return session.identitySync()?.file ?? null
          },
          set file(_value: IdentityFile | null | undefined) {},
          get activeFile(): IdentityFile | null | undefined {
            return session.identitySync()?.activeFile ?? null
          },
          set activeFile(value: IdentityFile | null | undefined) {
            const id = session.identitySync()
            if (id) id.activeFile = value
          },
          get fixed(): boolean {
            return session.identitySync()?.fixed ?? false
          },
          set fixed(_value: boolean) {},
          get layers(): RuntimeBlendPlan | null | undefined {
            return session.identitySync()?.blendPlan ?? null
          },
          set layers(value: RuntimeBlendPlan | null | undefined) {
            const id = session.identitySync()
            if (id) id.blendPlan = value ?? null
          },
          get model(): BodyFrame | undefined {
            return session.modelSync()
          },
          set model(value: BodyFrame | undefined) {
            session.setModelSync(value)
          },
          get origin(): DocumentOrigin | null {
            return doc.originSync()
          },
          set origin(value: DocumentOrigin | null) {
            doc.setOriginSync(value)
          },
          get saveId() {
            return doc.originSync()?.id
          },
          get pending(): Checkpoint | null {
            return doc.pendingSync()
          },
          set pending(value: Checkpoint | null) {
            doc.setPendingSync(value)
          },
          get undo(): Checkpoint[] {
            return doc.undoStackSync()
          },
          set undo(value: Checkpoint[]) {
            doc.setUndoStackSync(value)
          },
          get redo(): Checkpoint[] {
            return doc.redoStackSync()
          },
          set redo(value: Checkpoint[]) {
            doc.setRedoStackSync(value)
          },
          get loading(): boolean {
            return session.isBusySync()
          },
          set loading(value: boolean) {
            session.setBusySync(value)
          },
          poseMirror: true,
          resolution: Exporter.defaultTextureSize,
          saved: [],
          get rebounds(): boolean {
            return session.reboundsSync()
          },
          set rebounds(value: boolean) {
            session.setReboundsSync(value)
          },
          get cachedBounds(): RangeBounds[] | null {
            return session.cachedBoundsSync()
          },
          set cachedBounds(value: RangeBounds[] | null) {
            session.setCachedBoundsSync(value)
          },
          tab: 'Body',
          sub: 'Params',
          tabs: {},
          get crop(): CropId {
            return stage.cropSync()
          },
          set crop(value: CropId) {
            stage.setCropSync(value)
          },
          get side(): Side {
            return stage.sideSync()
          },
          set side(value: Side) {
            stage.setSideSync(value)
          },
          get eyeSelection(): Side {
            return stage.eyeSelectionSync()
          },
          set eyeSelection(value: Side) {
            stage.setEyeSelectionSync(value)
          },
          get isolatedHands() {
            return stage.isolatedHandsSync()
          },
          get comparing(): boolean {
            return stage.comparingSync()
          },
          set comparing(value: boolean) {
            stage.setComparingSync(value)
          },
          get compareKey(): string | null {
            return stage.compareKeySync()
          },
          set compareKey(value: string | null) {
            stage.setCompareKeySync(value)
          },
          get bounds() {
            return session.boundsSync()
          },
          get stage(): RawStage {
            return stage.rawSync()!
          },
          set stage(value: RawStage) {
            stage.setRawSync(value)
          },
          get view(): CameraTools {
            return stage.viewSync()!
          },
          set view(value: CameraTools) {
            stage.setViewSync(value)
          },
          eyes: eyesFacade,
          clothing: clothingFacade,
          dynamics: dynamicsFacade,
          motion: motionFacade,
          footLift: footLiftFacade,
          openIdentity: async (state: EditorState) => {
            await managed.runPromise(session.openIdentity(state))
          },
          fitIdentity: (follow = false, state?: EditorState, options?: RuntimeFitOptions) =>
            session.fitIdentitySync(follow, state, options),
          planBlend: (state?: EditorState) => managed.runPromise(session.planBlend(state)),
          prepareBlend: (state?: EditorState) => managed.runPromise(session.prepareBlend(state)),
          warmBlend: async () => {},
          rangeTable: () => session.rangeTableSync(),
          presetChoices: () => session.presetChoicesSync(),
          blendChoices: () => session.blendChoicesSync(),
          restoreAssets: async () => {
            await managed.runPromise(stage.attach(activeCtx.s))
          },
          compareFrame: async () => {
            throw Error('Comparison is unavailable in headless mode.')
          },
          importCreatorState: async () => {
            throw Error('Creator import is unavailable in headless mode.')
          },
          importDNA: async () => {
            throw Error('DNA import is unavailable in headless mode.')
          },
          watch() {},
          refresh() {},
          repaint() {},
          updateView() {},
          panel() {},
          drawer() {},
          notify() {},
          error(error: unknown) {
            console.error(error)
          },
          snapshot: (includeView = false) => session.snapshotSync(includeView),
          checkpoint: (): Checkpoint => ({s: session.snapshotSync(false), origin: doc.originSync()}),
          remember: entry => {
            managed.runSync(doc.remember(entry))
          },
          task: runSessionTask,
          draw: (fit = false, follow = false, ranges = false) => {
            session.drawSync(fit, follow, ranges)
          },
          edit: (write: (state: EditorState) => void, phase: EditPhase = 'commit', options: EditOptions = {}) => {
            runSessionEdit(write, phase, options)
          },
          abortEdit: (error: unknown) => {
            managed.runSync(session.abortEdit())
            activeCtx.error(error)
          },
          setup: runSessionSetup,
          replace: runSessionReplace,
          travel: runSessionTravel,
          setPose: (id: string) => {
            const exit = managed.runSyncExit(session.setPose(id))
            if (exit._tag === 'Failure') {
              const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
              if (err instanceof Document.RigLocked) activeCtx.notify(err.message)
              else activeCtx.error(unwrapFailure(err ?? exit.cause))
            }
          },
          focus(id: CropId, animated = true, eyeSide?: Side) {
            stage.camera.focus(id, {animated, ...(eyeSide !== undefined ? {side: eyeSide} : {})})
          },
        }
        ctx = activeCtx

        await managed.runPromise(session.initialize(initial, {origin: undefined, fresh: false}))

        const view = params.get('view')
        if (view) stage.camera.orient(view as ViewId, false)
        const focus = params.get('focus')
        if (focus) stage.camera.focus(focus as CropId, {animated: false})

        const runOrThrow = async <A, E>(effect: Effect.Effect<A, E>): Promise<A> => {
          const exit = await managed.runPromiseExit(effect)
          if (exit._tag === 'Success') return exit.value
          throw unwrapFailure(exit.cause.reasons.find(r => r._tag === 'Fail')?.error ?? exit.cause)
        }
        // A stuck bake or clip load fails with its reason, so the caller never hangs.
        const idle = async (timeout = 180000) => {
          const done = await managed.runPromise(session.idle.pipe(Effect.timeoutOption(timeout)))
          if (done._tag === 'None') {
            throw Error(
              `Editor stayed busy for ${Math.round(timeout / 1000)} s: ${session.busyReasonSync() ?? 'unknown'}`,
            )
          }
          await managed.runPromise(stage.surfaceReady)
        }
        const guard = headlessMod.guardErrors(activeCtx, idle)
        const guarded = async <T>(fn: () => T | Promise<T>): Promise<T> => {
          await idle()
          return guard.run(fn)
        }
        // Eye glances and blinks draw their pattern from a seed when motion starts.
        motion.seedEyes(headlessMod.seeded(0x65786875))
        headlessMod.preparePage()
        // Let the stage ResizeObserver apply the full-page .canvas-host style before signalling ready.
        await managed.runPromise(stage.waitForLayout)
        // Every surface update is a whole second after the previous one, so the same edits give the
        // same pixels and foot pressure recovery is always settled.
        setClock(clock.surfaceSeconds)

        const replace = (state: EditorState, options: ReplaceOptions = {}) =>
          guarded(() =>
            runSessionReplace(state, {
              fit: false,
              keep: true,
              ...(activeCtx.saveId !== undefined ? {id: activeCtx.saveId} : {}),
              ...options,
            }),
          )
        const api: EngineApi = {
          version: 1,
          ctx: activeCtx,
          get lastNotices() {
            return guard.notices
          },
          loadEngine,
          installedGrooms: () => managed.runPromise(groom.installed),
          idle,
          finishLive: async () => {
            if (!session.isLiveSync()) return
            await idle()
            await managed.runPromise(session.finishLive)
          },
          settled: async timeout => {
            await idle(timeout)
            await managed.runPromise(session.finishLive)
            await runOrThrow(groom.settle())
          },
          guard: fn => guard.run(fn),
          snapshot: () => session.snapshotSync(false),
          edit: (write, options = {}) =>
            guarded(async () => {
              const exit = await managed.runPromiseExit(session.edit(write, {phase: 'commit', ...options}))
              if (exit._tag === 'Success') return
              const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
              if (err instanceof Document.RigLocked) {
                activeCtx.notify(err.message)
                return
              }
              activeCtx.error(unwrapFailure(err ?? exit.cause))
            }),
          replace,
          restore: state => guarded(() => runSessionRestore(state)),
          reset: async preset => {
            const {library} = await loadEngine('epic')
            await replace(runtimeMod.stateFor(preset, 'epic', library), {fit: true, keep: false})
          },
          openProject: async bytes => {
            const {library} = await loadEngine('epic')
            const state = await storageMod.readProject(bytes, library)
            await guarded(() => runSessionReplace(state, {newProject: true}))
          },
          render: async options => {
            await idle()
            return runOrThrow(capture.still(options))
          },
          sheet: (tiles, options) => runOrThrow(capture.sheet(tiles, options)),
          compare: (reference, render, options) => runOrThrow(capture.compare(reference, render, options)),
          difference: (before, after, options) => runOrThrow(capture.difference(before, after, options)),
          exportFile: async (format, options) => {
            await idle()
            return runOrThrow(exporter.file(format, options))
          },
          exportGame: async options => {
            await idle()
            return runOrThrow(exporter.game(options))
          },
          saveProject: async () => {
            await idle()
            return runOrThrow(exporter.project)
          },
        }

        page.exhuman = api
        page.exh = activeCtx
        page.exhHost = {
          engine: engineKey,
          clock,
          ids,
          assets,
          runtime: engineRuntime,
          document: doc,
          bodySolver,
          stage,
          groom,
          wardrobe,
          motion,
          session,
          capture,
          exporter,
          runEffect: effect => managed.runPromise(effect),
          runCommand: (command, input) => commandsMod.runCommand(api, command, input),
          dispose: () => managed.dispose(),
        }
        return {api, runCommand: commandsMod.runCommand}
      },
      catch: cause => (cause instanceof Error ? cause : Error(String(cause))),
    })
  })

  const connect = async (backend: Transport.EngineRpcBackend) => {
    if (!bootstrap) return
    const transport = await Transport.startEngineTransport({bootstrap, backend})
    window.addEventListener('pagehide', () => void transport.close(), {once: true})
    if (page.exhHost) page.exhHost.disconnect = () => transport.close()
  }

  try {
    const {api, runCommand} = await managed.runPromise(program)
    await connect(createBackend(api, runCommand))
    document.documentElement.dataset.ready = 'true'
  } catch (error) {
    console.error(error)
    await connect(createFailedBackend(error))
  }
}

if (typeof document !== 'undefined' && document.querySelector('#app[data-entry="headless"]')) {
  void startHeadlessPage()
}
