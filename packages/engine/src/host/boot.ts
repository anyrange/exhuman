/**
 * Shell-free headless engine boot entry (`packages/engine/index.html`, gated by `EXH_ENGINE_HOST=1`).
 *
 * M1 services owned here:
 * - EngineClock, IdGenerator, AssetStore, EngineRuntime
 *
 * M2 services owned here:
 * - Document (state, Revision, SubscriptionRef changes, origin/hairHistoryId, rig lock, 90-step undo/redo)
 * - BodySolver (identity resolution/cache, regional blend planning, synchronous solve/ranges/measurements)
 * - EngineSession (Semaphore serialization, Latch ready/idle signals, edit/replace/restore/undo/redo/setup/draw)
 *
 * M3 services owned here:
 * - Stage (WebGL stage + cameraTools lifecycle, scoped teardown, explicit mount/surface readiness,
 *   camera framing/viewpoints, AssetStore-backed attachment restoration)
 * - Groom (hairstyle preparation, installed catalog lookup, synchronous deterministic settle without sleeps)
 * - Capture (deterministic still rendering and contact sheet composition with guaranteed floor/buffer rollback)
 *
 * M4 services owned here:
 * - Wardrobe (live garment layers, add/remove/dye/fit/visibility, After Hours looks, library preparation,
 *   imports, damage tests, committed publication, truthful cloth settling status without HTTP 503 requests)
 * - Motion (clip playback & worker-backed preview takes, soft-tissue dynamics, foot lift, and eye playback,
 *   driven by EngineClock with Latch readiness and scoped cleanup)
 *
 * Residual responsibilities intentionally deferred to M5:
 * - Exporter, ProjectCodec (`storage.readProject`/`bundle`, `headless.ts` download capture and `exportFile`),
 *   `stateFor`, `preferences`, removal of the legacy `ctx` facade and `editor.html` path.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import {setClock} from '../platform/clock.ts'
import type {DynamicsHistory} from '../types/B04.ts'
import type {ClothFitSnapshot} from '../types/B14.ts'
import type {DamageTarget} from '../types/B23.ts'
import type {ContactLayer} from '../types/B24.ts'
import type {Checkpoint, DocumentOrigin, EditOptions, EditPhase, ReplaceOptions} from '../types/context.ts'
import type {EngineKey, EngineRoot, EngineRuntime as LoadedRuntime, IdentityFile, RangeBounds} from '../types/engine.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {LegSide, LiftSurface, RuntimeBlendPlan, RuntimeFitOptions, RuntimeHost} from '../types/H1.ts'
import type {CameraTools, CropId, FocusAngle, Side, Stage as RawStage, ViewId} from '../types/stage.ts'
import type {DynamicsProfile, EditorState, Viewpoint} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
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
import * as Stage from './Stage.ts'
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

interface SetupOptions {
  fit?: boolean | undefined
  restore?: boolean | undefined
  id?: string | undefined
  origin?: DocumentOrigin | null | undefined
  keep?: boolean | undefined
  newProject?: boolean | undefined
  fresh?: boolean | undefined
}

interface HeadlessDom {
  readonly host: HTMLElement
  readonly references: {readonly active: boolean}
  readonly busy: {textContent: string}
}

interface HeadlessFiles {
  readonly activate: (next: {
    state: EditorState
    origin?: DocumentOrigin | null | undefined
    id?: string | undefined
    fresh?: boolean | undefined
  }) => Promise<boolean>
}

interface HeadlessEyeFacade {
  readonly set: (value: string | null | undefined) => void
  readonly still: <T>(fn: () => T | Promise<T>) => Promise<T>
  readonly seed: (fn: () => number) => void
  readonly mode: Motion.EyeMode
}

interface HeadlessClothingFacade {
  readonly attach: () => void
  readonly clear: () => void
  readonly sync: () => void
  readonly instances: () => Wardrobe.WardrobeRecord[]
  readonly previewSurface: (surface: LiftSurface, pose?: BodyFrame) => void
  readonly committed: <T>(fn: () => T, forceStill?: boolean) => T
  readonly animateGrip: () => void
  readonly hasDraft: (target?: DamageTarget) => boolean
  readonly confirmReplace: (target?: DamageTarget) => boolean
  readonly clearTests: (target?: DamageTarget) => () => void
  readonly damageStatus: (id?: string) => unknown
  readonly bakeDamage: () => void
  readonly restoreIntact: () => void
  readonly contactLayer: (id: string) => ContactLayer | undefined
  readonly previewSnapshot: (frame?: BodyFrame) => ClothFitSnapshot[]
  readonly baking: string | undefined
  readonly restStatus: (id: string) => Wardrobe.RestFitStatus | undefined
  readonly restError: (id: string) => string | undefined
  readonly clearRest: (id: string) => void
  readonly baked: (id: string) => boolean | undefined
  readonly diagnostics: (id: string) => Record<string, unknown> | null
  readonly elasticEdges: (id: string) => unknown
  readonly tearFields: (id: string) => unknown[]
  readonly contactAtHole: (id: string, tear: unknown, anchor: unknown) => number
  readonly contact: (id: string, side: string, point: unknown) => number
}

interface HeadlessDynamicsFacade {
  readonly update: (source: BodyFrame, time?: number, seek?: boolean, checkpoint?: DynamicsHistory | null) => BodyFrame
  readonly enter: () => void
  readonly hide: () => void
  readonly clear: () => void
  readonly active: () => boolean
  readonly settings: () => DynamicsProfile
  readonly tools: () => Record<string, unknown>
  readonly committedTools: () => Record<string, unknown>
  readonly hasGarments: () => boolean
  readonly recovering: () => boolean
  readonly enabled: boolean
  readonly frame: BodyFrame | undefined
}

interface HeadlessMotionFacade {
  readonly projectClip: (id: string | null | undefined) => void
  readonly redraw: () => void
  readonly play: () => void
  readonly step: (delta: number) => void
  readonly stop: (redraw?: boolean, cancel?: boolean) => void
  readonly cancelPreview: () => void
  readonly pause: () => void
  readonly still: <T>(fn: () => T | Promise<T>) => Promise<T>
  readonly start: (id?: string, dir?: number, seconds?: number | null) => Promise<void>
  readonly refresh: (fit?: boolean) => void
  readonly startRoutine: (at?: number) => void
  readonly hasClip: (id: string) => boolean
  readonly suspended: boolean
  readonly provisional: boolean
  readonly clothing: boolean
  readonly dynamic: boolean
  readonly baking: boolean
  readonly template: string
  readonly model: BodyFrame | undefined
  readonly active: boolean
  readonly playing: boolean
  readonly time: number
  readonly id: string
  readonly loading: boolean
}

interface HeadlessFootLiftFacade {
  readonly active: boolean
  readonly side: LegSide | null
  readonly toggle: (side: LegSide) => void
  readonly cancel: (redraw?: boolean) => void
  readonly update: (frame: EpicFrame, drag?: boolean) => void
  readonly closeUp: (angle: FocusAngle, side: LegSide) => void
  readonly refresh: () => void
}

interface HeadlessContext extends Omit<RuntimeHost, 'eyes'> {
  dom: HeadlessDom
  inspector: {select: () => void; refresh: () => void}
  files: HeadlessFiles
  tab: string
  sub: string
  tabs: Record<string, string>
  crop: CropId
  side: Side
  eyeSelection: Side
  readonly isolatedHands: boolean
  comparing: boolean
  compareKey: string | null
  poseMirror: boolean
  readonly bounds: RangeBounds[]
  view: CameraTools
  eyes: HeadlessEyeFacade
  clothing: HeadlessClothingFacade
  dynamics: HeadlessDynamicsFacade
  motion: HeadlessMotionFacade
  footLift: HeadlessFootLiftFacade
  suspendDental?: boolean
  drawnDentalPose?: string
  watch: () => void
  refresh: () => void
  repaint: () => void
  updateView: () => void
  panel: () => void
  drawer: () => void
  focus: (id: CropId, animated?: boolean, eyeSide?: Side) => void
  draw: (fit?: boolean, follow?: boolean, ranges?: boolean) => void
  setup: (state: EditorState, options?: SetupOptions) => Promise<void>
}

interface HeadlessApi {
  modules: Record<string, unknown>
  idle: (timeout?: number) => Promise<void>
  settled: (timeout?: number) => Promise<void>
  guard: <T>(fn: () => T | Promise<T>) => Promise<T>
  edit: (write: (state: EditorState) => void, options?: EditOptions) => Promise<void>
  replace: (state: EditorState, options?: ReplaceOptions) => Promise<boolean | undefined>
  restore: (state: EditorState) => Promise<void>
  snapshot: () => EditorState
  task: <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined>
  openProject: (base64: string) => Promise<{name: string}>
  render: (
    options?: Capture.StillOptions,
  ) => Promise<{width: number; height: number; base64: string; camera: Viewpoint}>
  sheet: (
    tiles: ReadonlyArray<Capture.SheetTile>,
    options: Capture.SheetOptions,
  ) => Promise<{width: number; height: number; base64: string}>
  fromBase64: (text: string) => Uint8Array<ArrayBuffer>
  toBase64: (bytes: Uint8Array) => string
  exportBytes: (format: string, options?: Exporter.ExportOptions) => Promise<Exporter.ExportedFile>
  exportFile: (
    format: string,
    options?: Exporter.ExportOptions,
  ) => Promise<{name: string; bytes: number; base64: string; notices: ReadonlyArray<string>}>
  saveProjectBytes: () => Promise<Exporter.ProjectFile>
  saveProject: () => Promise<{name: string; base64: string}>
}

export interface HeadlessHostHandle {
  readonly engine: EngineKey
  readonly shellFree: true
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
}

interface HeadlessWindow extends Window {
  exh?: HeadlessContext
  exhHost?: HeadlessHostHandle
  exhuman?: HeadlessApi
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

function showPackMessage(app: HTMLElement): void {
  const panel = document.createElement('section')
  panel.className = 'pack-message'
  const heading = document.createElement('h1')
  heading.textContent = 'Local character data required'
  const detail = document.createElement('p')
  detail.textContent = 'This editor needs a licensed character pack, stored separately from the code.'
  const hint = document.createElement('p')
  hint.textContent = 'Run exh setup in a terminal to review the terms and download the files.'
  panel.append(heading, detail, hint)
  app.replaceChildren(panel)
}

function showBootError(app: HTMLElement, message: string): void {
  const box = document.createElement('div')
  box.id = 'loading'
  const heading = document.createElement('h2')
  heading.textContent = 'The studio could not open'
  const detail = document.createElement('span')
  detail.textContent = message
  box.append(heading, detail)
  app.replaceChildren(box)
}

export async function startHeadlessPage(): Promise<void> {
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

    yield* Effect.tryPromise({
      try: async () => {
        const [runtimeMod, preferencesMod, storageMod, qualityMod, headlessMod] = await Promise.all([
          import('../app/runtime.ts'),
          import('../app/preferences.ts'),
          import('../app/storage.ts'),
          import('../studio/quality.ts'),
          import('../automation/headless.ts'),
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
          resolution: preferencesMod.preference('textureSize'),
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

        const api = headlessMod.install(activeCtx) as HeadlessApi
        // Let the stage ResizeObserver apply the full-viewport .canvas-host style
        // injected by headless.install() before signalling ready, using EngineClock frames.
        await managed.runPromise(stage.waitForLayout)
        // Preserve post-hook deterministic surface clock order using Effect EngineClock.
        setClock(clock.surfaceSeconds)

        // Latch-based readiness without polling. A stuck bake or clip load fails with its reason, as on
        // editor.html, so the caller never hangs.
        api.idle = async (timeout = 180000) => {
          const idle = await managed.runPromise(session.idle.pipe(Effect.timeoutOption(timeout)))
          if (idle._tag === 'None') {
            throw Error(
              `Editor stayed busy for ${Math.round(timeout / 1000)} s: ${session.busyReasonSync() ?? 'unknown'}`,
            )
          }
          await managed.runPromise(stage.surfaceReady)
        }
        api.settled = async (timeout?: number) => {
          await api.idle(timeout)
          const exit = await managed.runPromiseExit(groom.settle())
          if (exit._tag === 'Failure') {
            const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
            throw unwrapFailure(err ?? exit.cause)
          }
        }
        api.render = async (options?: Capture.StillOptions) => {
          await api.idle()
          const exit = await managed.runPromiseExit(capture.still(options))
          if (exit._tag === 'Success') {
            const {width, height, base64, camera} = exit.value
            return {width, height, base64, camera}
          }
          const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
          throw unwrapFailure(err ?? exit.cause)
        }
        api.sheet = async (tiles, options) => {
          const exit = await managed.runPromiseExit(capture.sheet(tiles, options))
          if (exit._tag === 'Success') {
            const {width, height, base64} = exit.value
            return {width, height, base64}
          }
          const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
          throw unwrapFailure(err ?? exit.cause)
        }
        const runOrThrow = async <A, E>(effect: Effect.Effect<A, E>): Promise<A> => {
          const exit = await managed.runPromiseExit(effect)
          if (exit._tag === 'Success') return exit.value
          throw unwrapFailure(exit.cause.reasons.find(r => r._tag === 'Fail')?.error ?? exit.cause)
        }
        // The bytes versions serve the RPC transport; the base64 ones answer page.evaluate, which only
        // carries JSON.
        api.exportBytes = async (format, options) => {
          await api.idle()
          return runOrThrow(exporter.file(format, options))
        }
        api.exportFile = async (format, options) => {
          const {name, bytes, notices} = await api.exportBytes(format, options)
          return {name, bytes: bytes.length, base64: api.toBase64(bytes), notices}
        }
        api.saveProjectBytes = async () => {
          await api.idle()
          return runOrThrow(exporter.project)
        }
        api.saveProject = async () => {
          const {name, bytes} = await api.saveProjectBytes()
          return {name, base64: api.toBase64(bytes)}
        }
        api.snapshot = () => session.snapshotSync(false)
        api.edit = async (write, options = {}) => {
          await api.idle()
          await api.guard(async () => {
            const exit = await managed.runPromiseExit(session.edit(write, {phase: 'commit', ...options}))
            if (exit._tag === 'Success') return
            const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
            if (err instanceof Document.RigLocked) {
              activeCtx.notify(err.message)
              return
            }
            activeCtx.error(unwrapFailure(err ?? exit.cause))
          })
        }
        api.replace = async (state, options = {}) => {
          await api.idle()
          return api.guard(() =>
            runSessionReplace(state, {
              fit: false,
              keep: true,
              ...(activeCtx.saveId !== undefined ? {id: activeCtx.saveId} : {}),
              ...options,
            }),
          )
        }
        api.restore = async state => {
          await api.idle()
          await api.guard(() => runSessionRestore(state))
        }
        api.task = async (label, fn) => {
          await api.idle()
          return api.guard(() => runSessionTask(label, fn))
        }
        api.modules = {
          ...api.modules,
          engineFor: loadEngine,
          installedGrooms: () => managed.runPromise(groom.installed),
        }
        api.openProject = async (base64: string) => {
          await api.idle()
          const library = (await loadEngine('epic')).library
          const state = await storageMod.readProject(api.fromBase64(base64), library)
          await api.guard(() => runSessionReplace(state, {newProject: true}))
          return {name: activeCtx.s.name}
        }

        const win = window as HeadlessWindow
        win.exh = activeCtx
        win.exhHost = {
          engine: engineKey,
          shellFree: true,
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
          dispose: () => managed.dispose(),
        }
        document.documentElement.dataset.ready = 'true'
      },
      catch: cause => (cause instanceof Error ? cause : Error(String(cause))),
    })
  })

  try {
    await managed.runPromise(
      program.pipe(
        Effect.catchTag('AssetMissing', () =>
          Effect.sync(() => {
            showPackMessage(app)
          }),
        ),
      ),
    )
  } catch (error) {
    console.error(error)
    showBootError(app, error instanceof Error ? error.message : String(error))
  }
}

if (typeof document !== 'undefined' && document.querySelector('#app[data-entry="headless"]')) {
  void startHeadlessPage()
}
