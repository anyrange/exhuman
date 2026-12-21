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
 * Residual responsibilities intentionally deferred past M2:
 * - M3 (Stage, Capture, Groom): `createStage` / `cameraTools` lifecycle, `restoreAssets` (surface overrides,
 *   studio groom attach, imported GLB garments), `focus()`, and `headless.ts` `render`/`sheet`/`settled`.
 * - M4 (Wardrobe, Motion): `clothingWorkspace`, `dynamics`, `motionPlayback`, `footLift`, and
 *   `createHeadlessEyePlayback` (already on EngineClock).
 * - M5 (Exporter, ProjectCodec, cutover): `storage.readProject`/`bundle`, `headless.ts` download capture and
 *   `exportFile`, removal of the legacy `ctx` facade and `editor.html` path.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import {setClock} from '../platform/clock.ts'
import {eyeMotion} from '../portrait/eye-motion.ts'
import type {EyeFrame} from '../types/B08.ts'
import type {
  Checkpoint,
  ClothingWorkspace,
  DocumentOrigin,
  DynamicsLab,
  EditOptions,
  EditPhase,
  FootLift,
  MotionPlayback,
  ReplaceOptions,
} from '../types/context.ts'
import type {EngineKey, EngineRoot, EngineRuntime as LoadedRuntime, IdentityFile, RangeBounds} from '../types/engine.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {RuntimeBlendPlan, RuntimeFitOptions, RuntimeHost, StageWithImports, StudioWithAsset} from '../types/H1.ts'
import type {CameraTools, CropId, Side, Stage} from '../types/stage.ts'
import type {AttachmentRef, EditorState} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
import * as BodySolver from './BodySolver.ts'
import * as Document from './Document.ts'
import * as EngineClock from './EngineClock.ts'
import * as EngineRuntime from './EngineRuntime.ts'
import * as EngineSession from './EngineSession.ts'
import * as IdGenerator from './IdGenerator.ts'

export type EyeMode = 'off' | 'idle' | 'follow'

export interface HeadlessEyePlayback {
  readonly set: (value: string | null | undefined) => void
  readonly still: <T>(fn: () => T | Promise<T>) => Promise<T>
  readonly seed: (fn: () => number) => void
  readonly mode: EyeMode
}

export function createHeadlessEyePlayback(
  clock: EngineClock.EngineClock['Service'],
  draw: (sample: EyeFrame | null) => void,
): HeadlessEyePlayback {
  let mode: EyeMode = 'off'
  let step: ((dt: number) => EyeFrame) | undefined
  let raf = 0
  let last = 0
  let paused = 0
  let random = Math.random

  function tick(now: number): void {
    raf = 0
    if (paused || mode === 'off' || (typeof document !== 'undefined' && document.hidden)) return
    const dt = last ? Math.min(0.066, (now - last) / 1000) : 0
    last = now
    if (step) draw(step(dt))
    raf = clock.requestFrame(tick)
  }

  function reset(): void {
    if (raf) clock.cancelFrame(raf)
    raf = 0
    last = 0
    if (mode !== 'off' && !paused && !(typeof document !== 'undefined' && document.hidden)) {
      raf = clock.requestFrame(tick)
    } else {
      draw(null)
    }
  }

  function set(value: string | null | undefined): void {
    if (value !== 'idle' && value !== 'follow' && value !== 'off') return
    if (value === mode) return
    if (mode === 'off') step = eyeMotion(Math.floor(random() * 0xffffffff))
    mode = value
    reset()
  }

  async function still<T>(fn: () => T | Promise<T>): Promise<T> {
    if (mode === 'off') return fn()
    paused++
    reset()
    try {
      return await fn()
    } finally {
      paused--
      reset()
    }
  }

  return {
    set,
    still,
    seed(fn) {
      random = fn
    },
    get mode() {
      return mode
    },
  }
}

export function makeLayer(subsystems: EngineSession.SessionSubsystems = EngineSession.noopSubsystems) {
  const base = Layer.mergeAll(EngineClock.layer, IdGenerator.layer, AssetStore.layer)
  const withRuntime = EngineRuntime.layer.pipe(Layer.provideMerge(base))
  const withCore = Layer.mergeAll(Document.layer, BodySolver.layer).pipe(Layer.provideMerge(withRuntime))
  return EngineSession.layerWith(subsystems).pipe(Layer.provideMerge(withCore))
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
  eyes: HeadlessEyePlayback
  clothing: ClothingWorkspace
  dynamics: DynamicsLab
  motion: MotionPlayback
  footLift: FootLift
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
  guard: <T>(fn: () => T | Promise<T>) => Promise<T>
  edit: (write: (state: EditorState) => void, options?: EditOptions) => Promise<void>
  replace: (state: EditorState, options?: ReplaceOptions) => Promise<boolean | undefined>
  restore: (state: EditorState) => Promise<void>
  snapshot: () => EditorState
  task: <T>(label: string, fn: () => Promise<T>) => Promise<T | undefined>
  openProject: (base64: string) => Promise<{name: string}>
  fromBase64: (text: string) => Uint8Array<ArrayBuffer>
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
  readonly session: EngineSession.EngineSession['Service']
  readonly runEffect: <A, E>(effect: Effect.Effect<A, E, never>) => Promise<A>
  readonly dispose: () => Promise<void>
}

interface HeadlessWindow extends Window {
  exh?: HeadlessContext
  exhHost?: HeadlessHostHandle
  exhuman?: HeadlessApi
}

const importSlots = ['outer', 'bottom', 'head'] as const
const clone = structuredClone

function matchingAttachment(a: AttachmentRef | null | undefined, b: AttachmentRef | null | undefined): boolean {
  return a?.id === b?.id && a?.fit === b?.fit
}

function unwrapFailure(error: unknown): Error {
  if (error instanceof Document.EditRejected || error instanceof EngineSession.SessionError) {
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

  // Mutable M3/M4 subsystem slots bound once stage/wardrobe/motion modules load after catalog verification.
  let ctx!: HeadlessContext
  let currentStage: Stage | undefined
  let currentView: CameraTools | undefined
  let createStageWithViewFn:
    | ((el: HTMLElement, root: EngineRoot) => Promise<{stage: Stage; view: CameraTools}>)
    | undefined
  let readAttachmentFn: ((id: string) => Promise<Uint8Array<ArrayBuffer>>) | undefined

  const restoreAssets = async (): Promise<void> => {
    if (!currentStage || !readAttachmentFn) return
    const state = ctx.s
    await currentStage.figure.surface.overrides.restore(
      state.attachments,
      readAttachmentFn,
      currentStage.renderer.capabilities.maxTextureSize,
    )
    const hair = currentStage.figure.studio as StudioWithAsset | null | undefined
    const item = state.attachments.groom
    if (hair && hair.assetId !== item?.id) {
      hair.attach(item?.id, item ? await readAttachmentFn(item.id) : null)
    }
    const wardrobe = currentStage.figure.wardrobe
    if (!wardrobe) return
    const active = ((currentStage as StageWithImports).imports ??= {})
    for (const slot of importSlots) {
      const file = state.attachments[slot]
      if (matchingAttachment(active[slot], file)) continue
      if (file) {
        await wardrobe.importGLB(await readAttachmentFn(file.id), {
          slot,
          fit: (file.fit as 'anchor' | 'auto' | undefined) || 'auto',
        })
      } else {
        wardrobe.removeImport(slot)
      }
      active[slot] = file ? clone(file) : null
    }
  }

  const subsystems: EngineSession.SessionSubsystems = {
    hasStage: () => currentStage !== undefined,
    isComparing: () => ctx.comparing,
    setBusyLabel: label => {
      dom.busy.textContent = label
    },
    saveViewpoint: () =>
      currentView ? currentView.save(ctx.crop, ctx.crop === 'eyes' ? ctx.eyeSelection || 'both' : ctx.side) : undefined,
    confirmReplace: wardrobe => ctx.clothing.confirmReplace(wardrobe),
    clearTests: wardrobe => ctx.clothing.clearTests(wardrobe),
    beforeSetup: prepared => {
      ctx.footLift.cancel(false)
      const continuing =
        ctx.motion.dynamic && !ctx.motion.clothing && prepared.restore && prepared.state.engine === 'epic'
      const resumeTime =
        ctx.motion.dynamic && !ctx.motion.clothing && !continuing && !prepared.newProject ? ctx.motion.time : null
      if (!continuing) ctx.motion.stop(false)
      ctx.clothing.clear()
      ctx.dynamics.clear()
      return {resumeTime}
    },
    onProjectClip: clip => {
      ctx.motion.projectClip(clip as Parameters<MotionPlayback['projectClip']>[0])
    },
    configureStage: async (identity, prepared, changeEngine) => {
      if (changeEngine) {
        ctx.eyes.set('off')
        currentView?.dispose()
        currentStage?.dispose()
        if (!createStageWithViewFn) throw Error('Stage constructors are not loaded.')
        const created = await createStageWithViewFn(host, identity.runtime.root)
        currentStage = created.stage
        currentView = created.view
      } else if (ctx.comparing && currentStage) {
        currentStage.clearComparison()
      }
      ctx.comparing = false
      currentView?.stop()
      ctx.clothing.attach()
      currentStage?.setOptics(prepared.state.camera ?? {})
      currentStage?.setProjection(Boolean(prepared.state.camera?.ortho))
    },
    restoreAssets,
    applyViewpointBeforeDraw: viewpoint => {
      ctx.crop = viewpoint.crop
      if (ctx.crop === 'eyes') ctx.eyeSelection = viewpoint.side
      else ctx.side = viewpoint.side
    },
    applyViewpointAfterDraw: (viewpoint, refit) => {
      if (viewpoint) {
        currentView?.restore(viewpoint)
      } else if (refit) {
        ctx.crop = 'full'
      }
    },
    afterSetup: async resumeTime => {
      if (resumeTime != null) await Promise.resolve(ctx.motion.startRoutine(resumeTime))
    },
    present: (frame, state, fit) => {
      if (ctx.motion.dynamic && ctx.motion.active) {
        ctx.motion.refresh()
        return
      }
      const simulate = ctx.dynamics.active() || (state.look.clothing !== false && ctx.dynamics.hasGarments())
      const shown = simulate && !ctx.motion.active ? ctx.dynamics.update(frame, 0, true, undefined) : frame
      currentStage?.update(shown, state.look, fit)
      if (ctx.footLift.active) ctx.footLift.update(shown, false)
      ctx.motion?.refresh()
    },
    stopMotionForPose: () => {
      ctx.motion.stop(false)
      return ctx.isolatedHands
    },
    reframeAfterPose: reframePair => {
      if (reframePair || ['head', 'feet', 'hands'].includes(ctx.crop)) {
        ctx.focus(ctx.crop)
      } else if (
        ctx.crop === 'full' &&
        currentStage &&
        currentStage.orbit.getDistance() >= 0.9 * currentStage.baseDistance
      ) {
        ctx.focus('full')
      }
    },
  }

  const managed = ManagedRuntime.make(makeLayer(subsystems))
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
    const session = yield* EngineSession.EngineSession

    const initialData = yield* engineRuntime.load(engineKey)

    const loadEngine = (key: string): Promise<LoadedRuntime> => {
      const target: EngineKey = key === 'momentum' ? 'momentum' : 'epic'
      return managed.runPromise(engineRuntime.load(target))
    }

    readAttachmentFn = (id: string) => managed.runPromise(assets.get(id))

    const runSessionEdit = (write: (state: EditorState) => void, phase: EditPhase, options: EditOptions): void => {
      const exit = managed.runSyncExit(session.editSync(write, phase, options))
      if (exit._tag === 'Success') return
      const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
      if (err instanceof Document.RigLocked) {
        ctx.notify(err.message)
        return
      }
      ctx.error(unwrapFailure(err ?? exit.cause))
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
      ctx.error(unwrapFailure(err ?? exit.cause))
      return undefined
    }

    const runSessionTravel = (dir: number): Promise<void> | undefined => {
      const stack = dir < 0 ? doc.undoStackSync() : doc.redoStackSync()
      if (!stack.length || session.isBusySync()) return undefined
      return managed.runPromiseExit(dir < 0 ? session.undo : session.redo).then(exit => {
        if (exit._tag === 'Success') return
        const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
        ctx.error(unwrapFailure(err ?? exit.cause))
      })
    }

    yield* Effect.tryPromise({
      try: async () => {
        const [
          runtimeMod,
          preferencesMod,
          storageMod,
          footLiftMod,
          dynamicsMod,
          motionMod,
          workspaceMod,
          stageMod,
          viewMod,
          qualityMod,
          headlessMod,
        ] = await Promise.all([
          import('../app/runtime.ts'),
          import('../app/preferences.ts'),
          import('../app/storage.ts'),
          import('../app/foot-lift.ts'),
          import('../app/dynamics.ts'),
          import('../app/motion.ts'),
          import('../clothing/workspace.ts'),
          import('../studio/stage.ts'),
          import('../studio/view.ts'),
          import('../studio/quality.ts'),
          import('../automation/headless.ts'),
        ])

        createStageWithViewFn = async (el, root) => {
          const createdStage = await stageMod.createStage(el, root, {panOnDrag: true})
          return {stage: createdStage, view: viewMod.cameraTools(createdStage, el)}
        }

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

        // Thin compatibility facade over M2 Effect services (Document, BodySolver, EngineSession)
        // plus M3/M4 residual subsystems. No duplicate state is kept here.
        ctx = {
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
          crop: 'full',
          side: 'both',
          eyeSelection: 'both',
          get isolatedHands() {
            return ctx.crop === 'handPair' && (currentStage?.cropDepth ?? 0) > 0
          },
          comparing: false,
          compareKey: null,
          get bounds() {
            return session.boundsSync()
          },
          get stage(): Stage {
            return currentStage!
          },
          set stage(value: Stage) {
            currentStage = value
          },
          get view(): CameraTools {
            return currentView!
          },
          set view(value: CameraTools) {
            currentView = value
          },
          // Bound below by M4 subsystem constructors.
          eyes: undefined as unknown as HeadlessEyePlayback,
          clothing: undefined as unknown as ClothingWorkspace,
          dynamics: undefined as unknown as DynamicsLab,
          motion: undefined as unknown as MotionPlayback,
          footLift: undefined as unknown as FootLift,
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
          restoreAssets,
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
            ctx.error(error)
          },
          setup: runSessionSetup,
          replace: runSessionReplace,
          travel: runSessionTravel,
          setPose: (id: string) => {
            const exit = managed.runSyncExit(session.setPose(id))
            if (exit._tag === 'Failure') {
              const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
              if (err instanceof Document.RigLocked) ctx.notify(err.message)
              else ctx.error(unwrapFailure(err ?? exit.cause))
            }
          },
          focus(id: CropId, animated = true, eyeSide: Side = ctx.eyeSelection || 'both') {
            ctx.crop = id
            const side = id === 'eyes' ? eyeSide : ctx.side
            if (id === 'full' && ctx.comparing && currentStage && currentView) {
              currentView.stop()
              currentStage.frame()
            } else if (currentView) {
              currentView.focus(
                id,
                ['head', 'eyes', 'mouth', 'full', 'far', 'handPair'].includes(id)
                  ? 'front'
                  : id === 'feet' || id === 'hands'
                    ? 'threeQuarter'
                    : null,
                animated,
                side,
              )
            }
          },
        }

        ctx.footLift = footLiftMod.footLift(ctx as unknown as Parameters<typeof footLiftMod.footLift>[0])
        ctx.eyes = createHeadlessEyePlayback(clock, sample => {
          const headFrame = (ctx.model as EpicFrame | undefined)?.head
          if (!currentStage || (ctx.loading && sample) || ctx.motion?.active || headFrame?.inspectTeeth) return
          if (currentStage.figure.animateEyes(sample, ctx.s.head)) {
            currentStage.renderer.shadowMap.needsUpdate = true
            currentStage.render()
          }
        })
        ctx.clothing = workspaceMod.clothingWorkspace(ctx)
        ctx.dynamics = dynamicsMod.dynamics(ctx)
        ctx.motion = motionMod.motionPlayback(ctx)

        await managed.runPromise(session.initialize(initial, {origin: undefined, fresh: false}))

        const view = params.get('view')
        if (view && currentView) currentView.orient(view as Parameters<CameraTools['orient']>[0], false)
        const focus = params.get('focus')
        if (focus) ctx.focus(focus as CropId, false)

        const api = headlessMod.install(ctx) as HeadlessApi
        // Let the stage ResizeObserver apply the full-viewport .canvas-host style
        // injected by headless.install() before signalling ready.
        await new Promise<void>(resolve =>
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve())
          }),
        )
        // Preserve post-hook deterministic surface clock order using Effect EngineClock.
        setClock(clock.surfaceSeconds)

        const legacyIdle = api.idle
        api.idle = async (timeout?: number) => {
          await managed.runPromise(session.idle)
          if (ctx.clothing?.baking || ctx.motion?.loading || ctx.pending) {
            await legacyIdle(timeout)
            return
          }
          await currentStage?.figure?.surface?.library?.ready?.()
        }
        api.snapshot = () => session.snapshotSync(false)
        api.edit = async (write, options = {}) => {
          await api.idle()
          await api.guard(async () => {
            const exit = await managed.runPromiseExit(session.edit(write, {phase: 'commit', ...options}))
            if (exit._tag === 'Success') return
            const err = exit.cause.reasons.find(r => r._tag === 'Fail')?.error
            if (err instanceof Document.RigLocked) {
              ctx.notify(err.message)
              return
            }
            ctx.error(unwrapFailure(err ?? exit.cause))
          })
        }
        api.replace = async (state, options = {}) => {
          await api.idle()
          return api.guard(() =>
            runSessionReplace(state, {
              fit: false,
              keep: true,
              ...(ctx.saveId !== undefined ? {id: ctx.saveId} : {}),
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
        api.modules = {...api.modules, engineFor: loadEngine}
        api.openProject = async (base64: string) => {
          await api.idle()
          const library = (await loadEngine('epic')).library
          const state = await storageMod.readProject(api.fromBase64(base64), library)
          await api.guard(() => runSessionReplace(state, {newProject: true}))
          return {name: ctx.s.name}
        }

        const win = window as HeadlessWindow
        win.exh = ctx
        win.exhHost = {
          engine: engineKey,
          shellFree: true,
          clock,
          ids,
          assets,
          runtime: engineRuntime,
          document: doc,
          bodySolver,
          session,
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
