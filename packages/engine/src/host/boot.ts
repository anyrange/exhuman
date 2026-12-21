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
import type {
  EngineKey,
  EngineRoot,
  EngineRuntime as LoadedRuntime,
  EpicEngine,
  IdentityFile,
  RangeBounds,
} from '../types/engine.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {FaceShape} from '../types/B06.ts'
import type {CameraTools, CropId, Side, Stage} from '../types/stage.ts'
import type {CreatorRoot, EditorState} from '../types/state.ts'
import type {RuntimeFitOptions, RuntimeHost} from '../types/H1.ts'
import * as AssetStore from './AssetStore.ts'
import * as EngineClock from './EngineClock.ts'
import * as EngineRuntime from './EngineRuntime.ts'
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

export const layer = Layer.mergeAll(
  EngineClock.layer,
  IdGenerator.layer,
  EngineRuntime.layer.pipe(Layer.provideMerge(AssetStore.layer)),
)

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
  openProject: (base64: string) => Promise<{name: string}>
  guard: <T>(fn: () => T | Promise<T>) => Promise<T>
  idle: (timeout?: number) => Promise<void>
  fromBase64: (text: string) => Uint8Array<ArrayBuffer>
}

export interface HeadlessHostHandle {
  readonly engine: EngineKey
  readonly shellFree: true
  readonly clock: EngineClock.EngineClock['Service']
  readonly ids: IdGenerator.IdGenerator['Service']
  readonly assets: AssetStore.AssetStore['Service']
  readonly runtime: EngineRuntime.EngineRuntime['Service']
  readonly dispose: () => Promise<void>
}

interface HeadlessWindow extends Window {
  exh?: HeadlessContext
  exhHost?: HeadlessHostHandle
  exhuman?: HeadlessApi
}

function creatorSource(file: IdentityFile | null | undefined, s: EditorState): boolean {
  return (
    s.engine === 'epic' &&
    (file?.kind === 'preset' ||
      file?.kind === 'archive' ||
      file?.kind === 'blend' ||
      s.attachments?.body?.format === 'creator-body' ||
      s.layers?.length > 0)
  )
}

function adapt(body: EngineRoot, file: IdentityFile | null | undefined): EngineRoot {
  return file ? ({...body, evaluate: file.evaluate} as EpicEngine) : body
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

const clone = structuredClone

export async function startHeadlessPage(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app') ?? document.body
  const host = document.querySelector<HTMLElement>('#view') ?? document.createElement('div')
  if (!host.parentElement) {
    host.id = 'view'
    host.className = 'canvas-host'
    app.replaceChildren(host)
  }

  const managed = ManagedRuntime.make(layer)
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

    const initialData = yield* engineRuntime.load(engineKey)

    const loadEngine = (key: string): Promise<LoadedRuntime> => {
      const target: EngineKey = key === 'momentum' ? 'momentum' : 'epic'
      return managed.runPromise(engineRuntime.load(target))
    }

    const readAttachment = (id: string): Promise<Uint8Array<ArrayBuffer>> => managed.runPromise(assets.get(id))

    const bootState = yield* Effect.tryPromise({
      try: async () => {
        const [
          runtimeMod,
          resetMod,
          preferencesMod,
          storageMod,
          footLiftMod,
          dynamicsMod,
          motionMod,
          workspaceMod,
          stageMod,
          viewMod,
          qualityMod,
          eyeAccessoriesMod,
          eyeAtlasMod,
          headMaterialMod,
          makeupMaterialMod,
          epicGroomsMod,
          headRegionsMod,
          identityFilesMod,
          rigSchemaMod,
          headlessMod,
        ] = await Promise.all([
          import('../app/runtime.ts'),
          import('../app/reset.ts'),
          import('../app/preferences.ts'),
          import('../app/storage.ts'),
          import('../app/foot-lift.ts'),
          import('../app/dynamics.ts'),
          import('../app/motion.ts'),
          import('../clothing/workspace.ts'),
          import('../studio/stage.ts'),
          import('../studio/view.ts'),
          import('../studio/quality.ts'),
          import('../portrait/eye-accessories.ts'),
          import('../portrait/eye-atlas.ts'),
          import('../portrait/head-material.ts'),
          import('../portrait/makeup-material.ts'),
          import('../hair-studio/epic-grooms.ts'),
          import('../head/regions.ts'),
          import('../epic/identity-files.ts'),
          import('../rig/schema.ts'),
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

        const identityCache = new Map<string, IdentityFile>()
        async function cachedIdentity(cacheKey: string, load: () => Promise<IdentityFile>): Promise<IdentityFile> {
          const existing = identityCache.get(cacheKey)
          if (existing) return existing
          const loaded = await load()
          if (identityCache.size >= 10) {
            const first = identityCache.keys().next().value
            if (first !== undefined) identityCache.delete(first)
          }
          identityCache.set(cacheKey, loaded)
          return loaded
        }

        async function resolveIdentity(s: EditorState, engine: LoadedRuntime): Promise<IdentityFile | null> {
          if (s.engine !== 'epic') return null
          for (const kind of ['face', 'body'] as const) {
            const meta = s.attachments[kind]
            if (!meta) continue
            const file = await cachedIdentity(kind + '/' + meta.id, async () =>
              identityFilesMod.readIdentity(engine.root as CreatorRoot, kind, await readAttachment(meta.id), meta),
            )
            if (kind === 'body') return file
          }
          if (s.preset.startsWith('ue:') && engine.library) {
            const library = engine.library
            return cachedIdentity(s.preset, () => library.load(s.preset))
          }
          return null
        }

        const dom: HeadlessDom = {
          host,
          references: {active: false},
          busy: {textContent: ''},
        }

        let currentStage!: Stage
        let currentView!: CameraTools

        const ctx: HeadlessContext = {
          dom,
          inspector: {select() {}, refresh() {}},
          files: {
            async activate(next) {
              const prev = ctx.checkpoint()
              const restoreTests = ctx.clothing.clearTests(next.state.wardrobe)
              try {
                ctx.undo = []
                ctx.redo = []
                await ctx.setup(next.state, {
                  origin: next.origin,
                  id: next.id,
                  fresh: next.fresh,
                  newProject: true,
                })
                return true
              } catch (error) {
                restoreTests()
                await ctx.setup(prev.s, {origin: prev.origin, fit: false, restore: true})
                throw error
              }
            },
          },
          s: initial,
          runtime: initialData,
          library: initialData.library,
          body: initialData.root,
          file: null,
          activeFile: null,
          fixed: false,
          layers: null,
          model: undefined,
          origin: null,
          get saveId() {
            return ctx.origin?.id
          },
          pending: null,
          undo: [],
          redo: [],
          loading: false,
          poseMirror: true,
          resolution: preferencesMod.preference('textureSize'),
          saved: [],
          rebounds: false,
          cachedBounds: null,
          tab: 'Body',
          sub: 'Params',
          tabs: {},
          crop: 'full',
          side: 'both',
          eyeSelection: 'both',
          get isolatedHands() {
            return ctx.crop === 'handPair' && (ctx.stage?.cropDepth ?? 0) > 0
          },
          comparing: false,
          compareKey: null,
          get bounds() {
            return (ctx.cachedBounds ??= ctx.rangeTable())
          },
          get stage() {
            return currentStage
          },
          set stage(value: Stage) {
            currentStage = value
          },
          get view() {
            return currentView
          },
          set view(value: CameraTools) {
            currentView = value
          },
          // Bound below by bindRuntime and subsystem constructors.
          eyes: undefined as unknown as HeadlessEyePlayback,
          clothing: undefined as unknown as ClothingWorkspace,
          dynamics: undefined as unknown as DynamicsLab,
          motion: undefined as unknown as MotionPlayback,
          footLift: undefined as unknown as FootLift,
          openIdentity: async () => {},
          fitIdentity: (() => undefined) as unknown as (
            follow?: boolean,
            s?: EditorState,
            options?: RuntimeFitOptions,
          ) => BodyFrame,
          planBlend: async () => null,
          prepareBlend: async () => {},
          warmBlend: async () => {},
          rangeTable: () => [],
          presetChoices: () => [],
          blendChoices: () => [],
          restoreAssets: async () => {},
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
          snapshot(includeView = false) {
            const copy = clone(ctx.s)
            if (includeView && ctx.view && !ctx.comparing) {
              copy.viewpoint = ctx.view.save(ctx.crop, ctx.crop === 'eyes' ? ctx.eyeSelection || 'both' : ctx.side)
            }
            const raw = (ctx.model as EpicFrame | undefined)?.raw
            if (copy.engine === 'epic' && raw && Object.keys(copy.targets).length) {
              copy.solved = Array.from(raw)
            }
            return copy
          },
          checkpoint(): Checkpoint {
            return {s: ctx.snapshot(), origin: ctx.origin}
          },
          remember(entry) {
            if (!entry) return
            ctx.undo.push(entry)
            if (ctx.undo.length > 90) ctx.undo.shift()
            ctx.redo.length = 0
          },
          async task<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
            if (ctx.loading) return undefined
            ctx.loading = true
            dom.busy.textContent = label
            try {
              return await fn()
            } catch (error) {
              ctx.error(error)
              return undefined
            } finally {
              ctx.loading = false
              dom.busy.textContent = ''
            }
          },
          draw(fit = false, follow = false, ranges = false) {
            const m = ctx.fitIdentity(follow, ctx.s, {inspectTeeth: false})
            ctx.model = m
            if (ranges) ctx.cachedBounds = ctx.rangeTable()
            if (ctx.motion.dynamic && ctx.motion.active) {
              ctx.motion.refresh()
              return
            }
            const simulate = ctx.dynamics.active() || (ctx.s.look.clothing !== false && ctx.dynamics.hasGarments())
            const shown = simulate && !ctx.motion.active ? ctx.dynamics.update(m, 0, true, undefined) : m
            ctx.stage.update(shown, ctx.s.look, fit)
            if (ctx.footLift.active) ctx.footLift.update(shown, false)
            ctx.motion?.refresh()
          },
          edit(write: (s: EditorState) => void, phase: EditPhase = 'commit', options: EditOptions = {}) {
            if (ctx.loading) return
            if (!ctx.pending) ctx.pending = ctx.checkpoint()
            const end = phase !== 'drag'
            const {measure, resetFit, scene = true, range, fit} = options
            try {
              write(ctx.s)
              if (
                rigSchemaMod.isRigged(ctx.pending.s) &&
                rigSchemaMod.identityKey(ctx.s) !== rigSchemaMod.identityKey(ctx.pending.s)
              ) {
                ctx.s = ctx.pending.s
                ctx.pending = null
                ctx.notify(rigSchemaMod.lockMessage)
                return
              }
              if (measure) {
                ctx.s.solved = null
                const layer = ctx.s.layers.at(-1)
                if (layer?.sources.some(v => v.weight > 0)) layer.sealed = true
              }
              const adjust = end && !!(range || measure || ctx.rebounds)
              if (scene) ctx.draw(!!fit, !!(measure && !resetFit), adjust)
              else if (adjust) ctx.cachedBounds = ctx.rangeTable()
              if (
                measure &&
                scene &&
                ctx.s.ranges?.creatorFit &&
                Object.keys(ctx.pending.s.targets).length &&
                !Object.keys(ctx.s.targets).length
              ) {
                const raw = (ctx.model as EpicFrame | undefined)?.raw
                if (raw) ctx.s.solved = Array.from(raw)
              }
              if (end) {
                ctx.rebounds = false
                if (JSON.stringify(ctx.pending.s) !== JSON.stringify(ctx.snapshot())) ctx.remember(ctx.pending)
                ctx.pending = null
              }
            } catch (error) {
              ctx.abortEdit(error)
            }
          },
          abortEdit(error: unknown) {
            const saved = ctx.pending
            ctx.pending = null
            if (saved) {
              ctx.s = saved.s
              ctx.draw(false, false, true)
            }
            ctx.error(error)
          },
          async setup(state: EditorState, options: SetupOptions = {}) {
            const {fit = true, restore = false, id, origin, keep = false, newProject = false, fresh = false} = options
            ctx.footLift.cancel(false)
            const continuing = ctx.motion.dynamic && !ctx.motion.clothing && restore && state.engine === 'epic'
            const resume =
              ctx.motion.dynamic && !ctx.motion.clothing && !continuing && !newProject ? ctx.motion.time : null
            if (!continuing) ctx.motion.stop(false)
            ctx.clothing.clear()
            ctx.dynamics.clear()
            const changeEngine = ctx.s?.engine !== state.engine || !ctx.stage
            const viewpoint = state.viewpoint
            if (viewpoint) {
              state = {...state}
              delete state.viewpoint
            }
            // Assign the project history scope via Effect IdGenerator before the first checkpoint.
            if (state.engine === 'epic') state.hairHistoryId ??= id || ids.next()
            if (origin?.state?.hairHistoryId) state.hairHistoryId = origin.state.hairHistoryId
            if (rigSchemaMod.isRigged(state)) await rigSchemaMod.checkRig(state, readAttachment)
            await ctx.openIdentity(state)
            if (!restore && (!keep || newProject)) ctx.motion.projectClip(state.startClip)
            if (changeEngine) {
              ctx.eyes.set('off')
              ctx.view?.dispose()
              ctx.stage?.dispose()
              const createdStage = await stageMod.createStage(host, ctx.runtime.root, {panOnDrag: true})
              ctx.stage = createdStage
              ctx.view = viewMod.cameraTools(createdStage, host)
            } else if (ctx.comparing) {
              ctx.stage.clearComparison()
            }
            ctx.comparing = false
            ctx.view.stop()
            ctx.clothing.attach()
            ctx.stage.setOptics(state.camera ?? {})
            ctx.stage.setProjection(!!state.camera?.ortho)
            await ctx.restoreAssets()
            const point = resetMod.resetPoint(state, undefined)
            ctx.origin = origin ?? {state: point.state, ...(point.id !== undefined ? {id: point.id} : {})}
            if (fresh && ctx.origin) ctx.origin.fresh = true
            ctx.pending = null
            if (viewpoint) {
              ctx.crop = viewpoint.crop
              if (ctx.crop === 'eyes') ctx.eyeSelection = viewpoint.side
              else ctx.side = viewpoint.side
            }
            ctx.draw(fit || changeEngine, false, true)
            if (viewpoint) {
              ctx.view.restore(viewpoint)
            } else if (fit || changeEngine) {
              ctx.crop = 'full'
            }
            if (resume != null) await Promise.resolve(ctx.motion.startRoutine(resume))
          },
          async replace(state: EditorState, options: ReplaceOptions = {}) {
            if (options.newProject) {
              return ctx.files.activate({
                state,
                origin: options.origin as DocumentOrigin | null | undefined,
                id: options.id,
                fresh: typeof options.fresh === 'boolean' ? options.fresh : undefined,
              })
            }
            if (
              rigSchemaMod.isRigged(ctx.s) &&
              ctx.s.rig?.signature === state.rig?.signature &&
              rigSchemaMod.identityKey(ctx.s) !== rigSchemaMod.identityKey(state)
            ) {
              throw Error(rigSchemaMod.lockMessage)
            }
            if (!ctx.clothing.confirmReplace(state.wardrobe)) return false
            const prev = ctx.checkpoint()
            const restoreTests = ctx.clothing.clearTests(state.wardrobe)
            try {
              await ctx.setup(state, {
                origin: ctx.origin,
                fit: typeof options.fit === 'boolean' ? options.fit : undefined,
                keep: typeof options.keep === 'boolean' ? options.keep : undefined,
                restore: typeof options.restore === 'boolean' ? options.restore : undefined,
                id: options.id,
              })
              ctx.remember(prev)
              return true
            } catch (error) {
              restoreTests()
              await ctx.setup(prev.s, {origin: prev.origin, fit: false, restore: true})
              throw error
            }
          },
          travel(dir: number) {
            const from = dir < 0 ? ctx.undo : ctx.redo
            const to = dir < 0 ? ctx.redo : ctx.undo
            if (!from.length || ctx.loading) return undefined
            return ctx.task(dir < 0 ? 'Undoing…' : 'Redoing…', async () => {
              const next = from.at(-1)
              if (!next || !ctx.clothing.confirmReplace(next.s.wardrobe)) return
              const last = ctx.checkpoint()
              const fit = last.s.preset !== next.s.preset || ctx.comparing
              const restoreTests = ctx.clothing.clearTests(next.s.wardrobe)
              try {
                await ctx.setup(clone(next.s), {fit, origin: next.origin, restore: true})
                to.push(last)
                from.pop()
              } catch (error) {
                restoreTests()
                await ctx.setup(last.s, {fit: false, origin: last.origin, restore: true})
                throw error
              }
            })
          },
          setPose(id: string) {
            ctx.motion.stop(false)
            const reframePair =
              ctx.isolatedHands && (id !== ctx.s.pose || !!ctx.s.poseOffsets || ctx.s.poseGround != null)
            ctx.edit(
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
              'commit',
              {panel: false},
            )
            if (reframePair || ['head', 'feet', 'hands'].includes(ctx.crop)) ctx.focus(ctx.crop)
            else if (ctx.crop === 'full' && ctx.stage.orbit.getDistance() >= 0.9 * ctx.stage.baseDistance)
              ctx.focus('full')
          },
          focus(id: CropId, animated = true, eyeSide: Side = ctx.eyeSelection || 'both') {
            ctx.crop = id
            const side = id === 'eyes' ? eyeSide : ctx.side
            if (id === 'full' && ctx.comparing) {
              ctx.view.stop()
              ctx.stage.frame()
            } else {
              ctx.view.focus(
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
          if (!ctx.stage || (ctx.loading && sample) || ctx.motion?.active || headFrame?.inspectTeeth) return
          if (ctx.stage.figure.animateEyes(sample, ctx.s.head)) {
            ctx.stage.renderer.shadowMap.needsUpdate = true
            ctx.stage.render()
          }
        })
        ctx.clothing = workspaceMod.clothingWorkspace(ctx)
        ctx.dynamics = dynamicsMod.dynamics(ctx)
        ctx.motion = motionMod.motionPlayback(ctx)
        runtimeMod.bindRuntime(ctx as unknown as RuntimeHost)

        // Route identity loading through Effect EngineRuntime and AssetStore
        // instead of app/runtime.ts's module-level engineFor cache.
        ctx.openIdentity = async (s: EditorState) => {
          const engine = await loadEngine(s.engine)
          const file = await resolveIdentity(s, engine)
          if (s.engine === 'epic' && s.detail?.muscleDefinition && !engine.athletic) {
            throw Error('This project requires the local Athletic body data.')
          }
          await Promise.all([
            eyeAccessoriesMod.prepareEyeSurfaces(s.look),
            eyeAtlasMod.prepareLookEyes(s.look),
            makeupMaterialMod.prepareMakeup(s.look.creatorMakeup),
            epicGroomsMod.prepareEpicGroom(s.look.groom?.cut),
            s.engine === 'epic' ? headMaterialMod.prepareHeadMaterials() : null,
          ])
          if (headRegionsMod.hasRegions(s.head as unknown as FaceShape) || creatorSource(file, s)) {
            await (engine.root as EpicEngine).head?.enableCreator()
          }
          ctx.s = s
          ctx.runtime = engine
          ctx.library = engine.library
          ctx.file = file
          ctx.body = adapt(engine.root, file)
          ctx.fixed = !s.parametric && !!(file?.kind === 'fixed' || file?.fixed || file?.info?.fixed)
          await ctx.prepareBlend(s)
        }

        await ctx.setup(initial, {origin: undefined, fresh: false})

        const view = params.get('view')
        if (view) ctx.view.orient(view as Parameters<CameraTools['orient']>[0], false)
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
        api.modules = {...api.modules, engineFor: loadEngine}
        api.openProject = async (base64: string) => {
          await api.idle()
          const library = (await loadEngine('epic')).library
          const state = await storageMod.readProject(api.fromBase64(base64), library)
          await api.guard(() => ctx.replace(state, {newProject: true}))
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
          dispose: () => managed.dispose(),
        }
        document.documentElement.dataset.ready = 'true'
      },
      catch: cause => (cause instanceof Error ? cause : Error(String(cause))),
    })

    return bootState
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
