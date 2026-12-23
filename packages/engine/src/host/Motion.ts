import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Latch from 'effect/Latch'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as SubscriptionRef from 'effect/SubscriptionRef'
import {eyeMotion} from '../portrait/eye-motion.ts'
import type {DynamicsHistory, DynamicsInput, DynamicsSource, DynamicsTools} from '../types/posing.ts'
import type {EyeFrame} from '../types/portrait.ts'
import type {
  CapturedTake,
  DecodedFrame,
  PlayableClip,
  PreviewClient,
  PreviewInfo,
  PreviewInput,
  PreviewMessage,
  PreviewStats,
} from '../types/motion.ts'
import type {EditOptions} from '../types/context.ts'
import type {EngineRoot, EpicEngine} from '../types/engine.ts'
import type {BodyFrame, EpicFrame, HeadFrame} from '../types/frame.ts'
import type {LegSide, LiftSurface, PreviewPlayer, PreviewRequestOptions, StudioWithAsset} from '../types/app.ts'
import type {FocusAngle, Stage as RawStage} from '../types/stage.ts'
import type {DynamicsProfile, EditorState} from '../types/state.ts'
import * as Document from './Document.ts'
import * as EngineClock from './EngineClock.ts'
import * as Stage from './Stage.ts'
import * as Wardrobe from './Wardrobe.ts'

export type EyeMode = 'off' | 'idle' | 'follow'

export type MotionTrackMode = 'both' | 'body' | 'face'

export type MotionErrorReason =
  | 'unknownClip'
  | 'unsupportedEngine'
  | 'loadFailed'
  | 'playbackFailed'
  | 'bakeFailed'
  | 'invalidInput'
  | 'notMounted'

export class MotionError extends Schema.TaggedError<MotionError>()('MotionError', {
  reason: Schema.Literals([
    'unknownClip',
    'unsupportedEngine',
    'loadFailed',
    'playbackFailed',
    'bakeFailed',
    'invalidInput',
    'notMounted',
  ]),
  clip: Schema.optional(Schema.String),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'unknownClip':
        return this.clip ? `Unknown animation clip "${this.clip}".` : 'Unknown animation clip.'
      case 'unsupportedEngine':
        return 'Motion playback is only supported on the epic character engine.'
      case 'loadFailed':
        return this.clip ? `Failed to load animation clip "${this.clip}".` : 'Failed to load animation clip.'
      case 'playbackFailed':
        return 'Animation playback failed.'
      case 'bakeFailed':
        return 'Failed to prepare motion preview.'
      case 'invalidInput':
        return 'Invalid motion playback input.'
      case 'notMounted':
        return 'Character stage is not mounted for motion playback.'
    }
  }
}

export interface MotionState {
  readonly active: boolean
  readonly playing: boolean
  readonly loading: boolean
  readonly dynamic: boolean
  readonly clothing: boolean
  readonly baking: boolean
  readonly id: string
  readonly time: number
  readonly eyeMode: EyeMode
  readonly footLiftActive: boolean
  readonly footLiftSide: LegSide | null
  readonly dynamicsEnabled: boolean
  readonly dynamicsLabActive: boolean
}

export interface MotionPlayOptions {
  readonly at?: number | undefined
  readonly play?: boolean | undefined
  readonly direction?: -1 | 0 | 1 | undefined
  readonly waitReady?: boolean | undefined
}

export interface MotionStopOptions {
  readonly redraw?: boolean | undefined
  readonly cancel?: boolean | undefined
}

export interface FootLiftOptions {
  readonly immediate?: boolean | undefined
  readonly focus?: boolean | undefined
}

export interface MotionSessionHooks {
  readonly isBusy: () => boolean
  readonly applyEditSync?: (
    write: (state: EditorState) => void,
    phase?: 'commit' | 'drag' | 'end',
    options?: EditOptions,
  ) => void
  readonly notify?: (label: string, error?: boolean) => void
  readonly onError?: (error: unknown) => void
}

export interface MotionClipMeta {
  readonly label?: string | undefined
  readonly length: number
  readonly fps: number
  readonly frames?: number | undefined
  readonly planted?: boolean | undefined
  readonly rightToe?: boolean | undefined
  readonly seated?: boolean | undefined
  readonly external?: boolean | undefined
  readonly baked?: boolean | undefined
  readonly bytes?: Uint8Array | undefined
  readonly body?: boolean | undefined
  readonly face?: boolean | {frames: number; fps: number; length: number} | undefined
  readonly sampler?: PlayableClip['sampler'] | undefined
  readonly bind?: PlayableClip['bind'] | undefined
}

export interface LiveClipPlayer {
  readonly pose: (time: number, seek?: boolean) => BodyFrame
  readonly apply?: (state: EditorState) => void
  readonly physics?: {restore: (cages: unknown) => void} | null | undefined
  readonly model?: BodyFrame | undefined
  readonly dispose?: () => void
}

export interface DecodedTakePlayer {
  readonly pose: (time: number, immediate?: boolean, direction?: number) => BodyFrame | null | undefined
  readonly dispose: () => void
  readonly updateOutfit?: (items: unknown) => void
  readonly updateFace?: (face: unknown) => void
  readonly model?: BodyFrame | undefined
  readonly fps: number
  readonly index: number
  readonly buffering?: boolean | undefined
  readonly provisional?: boolean | undefined
}

export interface DynamicsInstance {
  readonly step: (source: DynamicsSource, input?: DynamicsInput, tools?: DynamicsTools, time?: number) => BodyFrame
  readonly garments: (source: DynamicsSource, input?: DynamicsInput, tools?: DynamicsTools) => BodyFrame
  readonly reset: () => void
  readonly clearGarments: () => void
  readonly recovering: () => boolean
  readonly retained: () => boolean
  readonly restore: (state: DynamicsHistory | null | undefined) => void
}

export interface MotionPreviewBaker {
  readonly acquire: (key: string, create: () => {input: unknown; face: unknown}, rebuild?: boolean) => PreviewClient
  readonly disposeAll: () => void
}

export interface MotionBackend {
  readonly clips: Readonly<Record<string, MotionClipMeta>>
  readonly labelOfClip: (id: string) => string
  readonly loadClip: (id: string, state: EditorState, root: EngineRoot | undefined) => Promise<PlayableClip>
  /** Whether a clip made from poses has this name, and what its motion depends on. */
  readonly madeSignature?: (state: EditorState | undefined, id: string) => string | undefined
  readonly animateIdentity: (
    body: EngineRoot,
    model: BodyFrame,
    state: EditorState,
    clip: PlayableClip,
    options: {ground: boolean; bodyTrack: boolean; faceTrack: boolean},
  ) => LiveClipPlayer
  readonly openBake: (bytes: Uint8Array, model: BodyFrame, body: EngineRoot) => {sample: (t: number) => BodyFrame}
  readonly createDynamics: (body: EngineRoot, model: BodyFrame) => DynamicsInstance
  readonly profile: (source?: DynamicsInput) => DynamicsProfile
  readonly hasContacts: (wardrobe: EditorState['wardrobe'], layerFor?: (id: string) => unknown) => boolean
  readonly contactSignature: (wardrobe: EditorState['wardrobe']) => Record<string, unknown>
  readonly legacyCuff: (look: EditorState['look'], wardrobe: EditorState['wardrobe']) => number | null
  readonly prepareContacts: (
    wardrobe: EditorState['wardrobe'],
    layerFor: ((id: string) => unknown) | undefined,
    model: BodyFrame,
  ) => Record<string, unknown>
  readonly createLegLift: (
    body: EngineRoot,
    source: EpicFrame,
  ) => (frame: EpicFrame, leg: LegSide, amount: number) => EpicFrame
  readonly createToeRelax: (
    body: EngineRoot,
    source: EpicFrame,
  ) => (frame: EpicFrame, leg: LegSide, amount: number, profile: unknown) => EpicFrame
  readonly restProfile: (digits: EditorState['digits'], leg: LegSide) => unknown
  readonly previewBakeSupported: boolean
  readonly createPreviewBaker?: (onSpawned?: (worker: Worker) => void) => MotionPreviewBaker
  readonly buildPreviewKey?: (
    ctx: {
      s: EditorState
      model: BodyFrame
      runtime: {root: EngineRoot}
      clothing: {previewSnapshot: () => unknown[]}
      stage: RawStage
    },
    template: string,
  ) => string
  readonly buildPreviewInput?: (
    ctx: {
      s: EditorState
      model: BodyFrame
      runtime: {root: EngineRoot}
      clothing: {previewSnapshot: () => unknown[]}
      stage: RawStage
    },
    template: string,
    faceOnly?: boolean,
  ) => PreviewInput
  readonly buildPreviewOutfit?: (state: EditorState, fits: unknown[]) => {items: unknown[]; cuff: number | null}
  readonly captureTake?: (
    ctx: {dynamics: {enabled: boolean}; runtime: {root: EngineRoot}; model: BodyFrame},
    clip: PlayableClip,
    options: {voice?: boolean; body?: boolean; face?: boolean},
  ) => CapturedTake
  readonly previewIndex?: (info: PreviewInfo, time: number) => number
  readonly openPreview?: (
    body: EngineRoot,
    model: BodyFrame,
    items: unknown[],
    client: PreviewClient,
    info: PreviewInfo,
    first: DecodedFrame,
    prepareOrder?: RawStage['figure']['studio'] extends {prepareOrder?: infer P} ? P : unknown,
  ) => DecodedTakePlayer
  readonly dynamicPose?: (
    player: DecodedTakePlayer,
    time: number,
    direction: number,
    immediate: boolean,
  ) => BodyFrame | null | undefined
  readonly usesPulloverGrid?: (type: string) => boolean
  readonly garmentBackend?: () => string | null | undefined
  readonly pulloverOptimizer?: () => string | null | undefined
  readonly rememberBackend?: (backend: unknown) => void
  readonly rememberOptimizer?: (optimizer: string | null | undefined) => void
  readonly solvedOptimizer?: (stats: PreviewStats | null | undefined) => string | null | undefined
  readonly routines?: Readonly<Record<string, {readonly label: string}>>
  readonly liveRoutine?: (ctx: unknown, template: string) => Promise<PreviewPlayer>
  readonly prefersReducedMotion?: () => boolean
}

export class Motion extends Context.Service<
  Motion,
  {
    readonly prepare: Effect.Effect<void, MotionError>
    readonly play: (clip: string, options?: MotionPlayOptions) => Effect.Effect<MotionState, MotionError>
    readonly seek: (seconds: number) => Effect.Effect<MotionState, MotionError>
    readonly pause: Effect.Effect<void>
    readonly stop: (options?: MotionStopOptions) => Effect.Effect<void>
    readonly idle: Effect.Effect<void>
    readonly isIdleSync: () => boolean
    readonly state: Effect.Effect<MotionState>
    readonly stateChanges: Stream.Stream<MotionState>
    readonly setEyeMode: (mode: EyeMode) => Effect.Effect<void>
    readonly seedEyes: (fn: () => number) => void
    readonly holdEyesStill: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
    readonly holdEyesStillPromise: <T>(fn: () => T | Promise<T>) => Promise<T>
    readonly setFootLift: (side: LegSide | null, options?: FootLiftOptions) => Effect.Effect<void, MotionError>
    readonly toggleFootLift: (side: LegSide, options?: FootLiftOptions) => Effect.Effect<void, MotionError>
    readonly cancelFootLift: (redraw?: boolean) => Effect.Effect<void>
    readonly setDynamicsEnabled: (enabled: boolean) => void
    readonly setDynamicsLabActive: (active: boolean) => void
    // Synchronous hot-path and runtime bridge methods (zero Effect allocation per frame)
    readonly bindBodySync: (root: EngineRoot | undefined) => void
    readonly setModelSync: (frame: BodyFrame | undefined) => void
    readonly bindSession: (hooks: MotionSessionHooks) => void
    readonly beforeSetupSync: (prepared: Document.PreparedTransition) => {readonly resumeTime: number | null}
    readonly afterSetup: (resumeTime: number | null) => Effect.Effect<void>
    /** Whether `presentSync` would only show the frame it is given: no clip, foot lift, dynamics or baking. */
    readonly isStillSync: () => boolean
    readonly presentSync: (
      frame: BodyFrame,
      state: EditorState,
      fit: boolean,
      presentStage: (shown: BodyFrame, fitStage: boolean) => void,
    ) => void
    readonly startSync: (id?: string, dir?: number, seconds?: number | null) => Promise<void>
    readonly pauseSync: () => void
    readonly stopSync: (redraw?: boolean, cancel?: boolean) => void
    readonly seekSync: (seconds: number) => void
    readonly stepSync: (delta: number) => void
    readonly refreshSync: (fit?: boolean) => void
    readonly redrawSync: () => void
    readonly stillPromise: <T>(fn: () => T | Promise<T>) => Promise<T>
    readonly projectClipSync: (id: string | null | undefined) => void
    readonly startRoutineSync: (at?: number, options?: {rebuild?: boolean; garmentTest?: boolean}) => void
    readonly hasClipSync: (id: string) => boolean
    readonly setEyeModeSync: (mode: string | null | undefined) => void
    readonly eyeModeSync: () => EyeMode
    readonly toggleFootLiftSync: (side: LegSide) => void
    readonly cancelFootLiftSync: (redraw?: boolean) => void
    readonly updateFootLiftSync: (frame: EpicFrame, drag?: boolean) => void
    readonly refreshFootLiftSync: () => void
    readonly footLiftCloseUpSync: (angle: FocusAngle, side: LegSide) => void
    readonly footLiftActiveSync: () => boolean
    readonly footLiftSideSync: () => LegSide | null
    readonly dynamicsActiveSync: () => boolean
    readonly hasGarmentsSync: () => boolean
    readonly updateDynamicsSync: (
      source: BodyFrame,
      time?: number,
      seek?: boolean,
      checkpoint?: DynamicsHistory | null,
    ) => BodyFrame
    readonly clearDynamicsSync: () => void
    readonly dynamicsSettingsSync: () => DynamicsProfile
    readonly dynamicsToolsSync: () => Record<string, unknown>
    readonly committedDynamicsToolsSync: () => Record<string, unknown>
    readonly dynamicsRecoveringSync: () => boolean
    readonly dynamicsEnabledSync: () => boolean
    readonly dynamicsFrameSync: () => BodyFrame | undefined
    readonly stateSync: () => MotionState
    readonly modelSync: () => BodyFrame | undefined
    readonly isSuspendedSync: () => boolean
    readonly isLoadingSync: () => boolean
    readonly isBakingSync: () => boolean
    readonly isActiveSync: () => boolean
    readonly isPlayingSync: () => boolean
    readonly isDynamicSync: () => boolean
    readonly isClothingSync: () => boolean
    readonly timeSync: () => number
    readonly idSync: () => string
    readonly templateSync: () => string
  }
>()('exh/engine/Motion') {}

const hasClip = (backend: MotionBackend, state: EditorState | undefined, id: string): boolean =>
  Object.hasOwn(backend.clips, id) || backend.madeSignature?.(state, id) !== undefined

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

async function loadDefaultBackend(): Promise<MotionBackend> {
  const [
    clipMod,
    libraryMod,
    madeMod,
    frameMod,
    routinesMod,
    previewCacheMod,
    previewInputMod,
    previewOutfitMod,
    previewJobsMod,
    takeMod,
    liveMod,
    drapeMod,
    clothHostMod,
    definitionsMod,
    restSettingsMod,
    dynamicsEngineMod,
    dynamicsCacheMod,
    clothingContactMod,
    liftMod,
    relaxMod,
    restProfileMod,
  ] = await Promise.all([
    import('../motion/clip.ts'),
    import('../motion/library.ts'),
    import('../motion/made.ts'),
    import('../motion/frame.ts'),
    import('../motion/routines.ts'),
    import('../motion/preview-cache.ts'),
    import('../motion/preview-input.ts'),
    import('../motion/preview-outfit.ts'),
    import('../motion/preview-jobs.ts'),
    import('../motion/take.ts'),
    import('../motion/preview-live.ts'),
    import('../clothing/drape.ts'),
    import('../clothing/cloth-host.ts'),
    import('../clothing/definitions.ts'),
    import('../motion/preview-rest-settings.ts'),
    import('../dynamics/engine.ts'),
    import('../dynamics/cache.ts'),
    import('../clothing/contact.ts'),
    import('../extremities/lift.ts'),
    import('../extremities/relax.ts'),
    import('../extremities/rest-profile.ts'),
  ])

  const matchesStats = (stats: PreviewStats | null | undefined): boolean =>
    (!stats?.backend || stats.backend === clothHostMod.garmentBackend()) &&
    (!clothHostMod.solvedOptimizer(stats) || clothHostMod.solvedOptimizer(stats) === clothHostMod.pulloverOptimizer())

  return {
    clips: clipMod.clips as Readonly<Record<string, MotionClipMeta>>,
    labelOfClip: id => clipMod.labelOfClip(id),
    loadClip: (id, state, root) => libraryMod.openClip(state, id, root as EpicEngine),
    madeSignature: (state, id) => {
      const recipe = state && libraryMod.findEntry(state, id)?.recipe
      return recipe && madeMod.clipSignature(recipe, state)
    },
    animateIdentity: (body, model, state, clip, options) =>
      frameMod.animateIdentity(
        body as Parameters<typeof frameMod.animateIdentity>[0],
        model as EpicFrame,
        state,
        clip,
        options,
      ) as unknown as LiveClipPlayer,
    openBake: (bytes, model, body) =>
      dynamicsCacheMod.openBake(
        bytes,
        model as EpicFrame,
        body as Parameters<typeof dynamicsCacheMod.openBake>[2],
      ) as unknown as {sample: (t: number) => BodyFrame},
    createDynamics: (body, model) =>
      dynamicsEngineMod.createDynamics(
        body as Parameters<typeof dynamicsEngineMod.createDynamics>[0],
        model as EpicFrame,
      ) as unknown as DynamicsInstance,
    profile: source => dynamicsEngineMod.profile(source),
    hasContacts: (wardrobe, layerFor) =>
      clothingContactMod.hasContacts(wardrobe, layerFor as Parameters<typeof clothingContactMod.hasContacts>[1]),
    contactSignature: wardrobe => clothingContactMod.contactSignature(wardrobe) as unknown as Record<string, unknown>,
    legacyCuff: (look, wardrobe) => clothingContactMod.legacyCuff(look, wardrobe),
    prepareContacts: (wardrobe, layerFor, model) =>
      clothingContactMod.prepareContacts(
        wardrobe,
        layerFor as Parameters<typeof clothingContactMod.prepareContacts>[1],
        model as EpicFrame,
      ) as unknown as Record<string, unknown>,
    createLegLift: (body, source) => liftMod.createLegLift(body as EpicEngine, source),
    createToeRelax: (body, source) =>
      relaxMod.createToeRelax(body as EpicEngine, source) as unknown as (
        frame: EpicFrame,
        leg: LegSide,
        amount: number,
        profile: unknown,
      ) => EpicFrame,
    restProfile: (digits, leg) => restProfileMod.restProfile(digits, leg),
    previewBakeSupported: typeof Worker !== 'undefined',
    createPreviewBaker: onSpawned => {
      const spawned = new Set<Worker>()
      const jobs = previewJobsMod.previewJobs(
        () => {
          const worker = new Worker(new URL('../motion/preview-worker.ts', import.meta.url), {
            type: 'module',
            name: 'Dynamic preview',
          })
          spawned.add(worker)
          onSpawned?.(worker)
          return worker
        },
        {canReuse: info => matchesStats(info.stats)},
      )
      return {
        acquire: (key, create, rebuild) => jobs.acquire(key, create, rebuild),
        disposeAll: () => {
          for (const worker of spawned) {
            try {
              worker.terminate()
            } catch {
              // Ignore already-terminated workers during teardown.
            }
          }
          spawned.clear()
        },
      }
    },
    buildPreviewKey: (ctx, template) => {
      const {s, model} = ctx
      const epicModel = model as EpicFrame & {head: HeadFrame}
      const {look} = s
      const outfit = previewInputMod.previewOutfit(
        s,
        ctx.clothing.previewSnapshot() as Parameters<typeof previewInputMod.previewOutfit>[1],
      )
      const custom = outfit.items.some(item => item.type === 'custom' || item.type === 'sunveil')
      const surface = drapeMod.fitKey(
        epicModel.restPositions,
        ctx.runtime.root as Parameters<typeof drapeMod.fitKey>[1],
        {type: custom ? 'custom' : 'body'},
      )
      const studio = ctx.stage.figure.studio as StudioWithAsset | null | undefined
      return JSON.stringify([
        template,
        s.pose,
        s.amount,
        s.angles,
        s.translations,
        s.poseOffsets,
        s.poseGround,
        epicModel.raw,
        surface,
        epicModel.head.scale,
        s.detail,
        s.custom,
        s.digits,
        s.correctives,
        s.dynamics,
        s.attachments.body?.id,
        s.layers,
        s.preset,
        s.targets,
        s.blend,
        s.bodyDelta,
        s.clean,
        look.hair === 'studio' && look.groom && !look.groom.pending
          ? [
              restSettingsMod.motionSettings(look.groom),
              studio?.assetId,
              drapeMod.fullFitKey(epicModel.head.anchor),
              look.groom.renderMode !== 'strands' && studio?.locks?.key,
            ]
          : null,
        previewOutfitMod.motionOutfit(outfit.items as Parameters<typeof previewOutfitMod.motionOutfit>[0], template),
        outfit.cuff,
      ])
    },
    buildPreviewInput: (ctx, template, faceOnly = false) =>
      previewInputMod.previewInput(
        ctx as unknown as Parameters<typeof previewInputMod.previewInput>[0],
        template,
        faceOnly,
      ) as unknown as PreviewInput,
    buildPreviewOutfit: (state, fits) =>
      previewInputMod.previewOutfit(state, fits as Parameters<typeof previewInputMod.previewOutfit>[1]),
    captureTake: (ctx, clip, options) =>
      takeMod.captureTake(ctx as unknown as Parameters<typeof takeMod.captureTake>[0], clip, options),
    previewIndex: (info, time) => previewCacheMod.previewIndex(info, time),
    openPreview: (body, model, items, client, info, first, prepareOrder) =>
      previewCacheMod.openPreview(
        body as EpicEngine,
        model as EpicFrame,
        items as Parameters<typeof previewCacheMod.openPreview>[2],
        client,
        info,
        first,
        prepareOrder as Parameters<typeof previewCacheMod.openPreview>[6],
      ) as unknown as DecodedTakePlayer,
    dynamicPose: (player, time, direction, immediate) =>
      previewCacheMod.dynamicPose(
        player as unknown as Parameters<typeof previewCacheMod.dynamicPose>[0],
        time,
        direction,
        immediate,
      ) as BodyFrame | null | undefined,
    usesPulloverGrid: type => definitionsMod.usesPulloverGrid(type),
    garmentBackend: () => clothHostMod.garmentBackend(),
    pulloverOptimizer: () => clothHostMod.pulloverOptimizer(),
    rememberBackend: backend => {
      clothHostMod.rememberBackend(backend)
    },
    rememberOptimizer: optimizer => {
      clothHostMod.rememberOptimizer(optimizer)
    },
    solvedOptimizer: stats => clothHostMod.solvedOptimizer(stats),
    routines: routinesMod.routines,
    liveRoutine: (ctx, template) =>
      liveMod.liveRoutine(ctx as Parameters<typeof liveMod.liveRoutine>[0], template) as Promise<PreviewPlayer>,
    prefersReducedMotion: () =>
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  }
}

const make = (providedBackend?: MotionBackend) =>
  Effect.gen(function* () {
    const doc = yield* Document.Document
    const stage = yield* Stage.Stage
    const wardrobe = yield* Wardrobe.Wardrobe
    const clock = yield* EngineClock.EngineClock

    let backend: MotionBackend | undefined = providedBackend
    let currentRoot: EngineRoot | undefined
    let currentModel: BodyFrame | undefined
    let sessionHooks: MotionSessionHooks | undefined

    // --- Clip & Routine Playback State ---
    let selected = 'Idle'
    const speed = 1
    let direction = 0
    const repeat = true
    let mode: MotionTrackMode = 'both'
    const template = 'standard'
    let dynamic = false
    let clothing = false
    let enabled = false
    let ready: PlayableClip | null = null
    let loading = false
    let time = 0
    let rendered = -1
    let taskGeneration = 0
    let rafHandle = 0
    let waitingRafHandle = 0
    let lastFrameTime: number | null = null
    let priorEyes: EyeMode = 'off'
    let suspended = 0
    let livePlayer: LiveClipPlayer | null = null
    let takePlayer: DecodedTakePlayer | null = null

    // --- Preview Bake State ---
    let previewBaker: MotionPreviewBaker | undefined
    let bakeGeneration = 0
    let bakeConnection: PreviewClient | null = null
    let bakeFitWatch: AbortController | null = null
    let currentBakeKey: string | null = null
    let pendingBakeKey: string | null = null
    let activeBakeStats: PreviewStats | null = null
    let bakeHandoff = false

    // --- Dynamics State ---
    let dynamicsEnabled = true
    let dynamicsLabActive = false
    let dynamicsBinding: BodyFrame | undefined
    let dynamicsEngine: DynamicsInstance | undefined
    let dynamicsFrame: BodyFrame | undefined
    const dynamicsOverride: [number | null, number | null] = [null, null]

    // --- Foot Lift State ---
    let footLiftLeg: LegSide | null = null
    let footLiftTarget: LegSide | null = null
    let footLiftPhase = 0
    let footLiftRaf = 0
    let footLiftLast: number | null = null
    let footLiftSource: EpicFrame | null = null
    let footLiftFn: ReturnType<MotionBackend['createLegLift']> | null = null
    let footLiftRelaxFn: ReturnType<MotionBackend['createToeRelax']> | null = null
    let footLiftSurface: LiftSurface | null = null
    let footCloseUp: {angle: FocusAngle; side: LegSide} | null = null

    // --- Eye Playback State ---
    let eyeMode: EyeMode = 'off'
    let eyeStep: ((dt: number) => EyeFrame) | undefined
    let eyeRaf = 0
    let eyeLast: number | null = null
    let eyePaused = 0
    let eyeRandom = Math.random

    const idleLatch = yield* Latch.make(true)

    const computeState = (): MotionState => ({
      active: enabled,
      playing: Boolean(direction) && !loading,
      loading: loading || (!direction && Boolean(takePlayer?.buffering)),
      dynamic,
      clothing,
      baking: Boolean(pendingBakeKey),
      id: dynamic ? template : selected,
      time,
      eyeMode,
      footLiftActive: footLiftLeg !== null,
      footLiftSide: footLiftTarget,
      dynamicsEnabled,
      dynamicsLabActive,
    })

    const stateRef = yield* SubscriptionRef.make<MotionState>(computeState())

    const isLoadingNow = (): boolean =>
      loading || Boolean(pendingBakeKey) || (!direction && Boolean(takePlayer?.buffering))

    const updateIdleLatch = (): void => {
      if (isLoadingNow()) idleLatch.closeUnsafe()
      else idleLatch.openUnsafe()
    }

    const publishStateSync = (): void => {
      updateIdleLatch()
      Effect.runSync(SubscriptionRef.set(stateRef, computeState()))
    }

    // Wire Wardrobe's playback reader so Wardrobe never needs a circular Motion dependency.
    wardrobe.setPlaybackReader(() => ({
      active: enabled,
      dynamic,
      clothing,
      baking: Boolean(pendingBakeKey),
      time,
    }))

    const ensureBackend = Effect.fn('Motion.ensureBackend')(function* () {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new MotionError({reason: 'loadFailed', cause}),
      })
      backend = loaded
      return loaded
    })

    const ensureBackendPromise = async (): Promise<MotionBackend> => {
      if (backend) return backend
      backend = await loadDefaultBackend()
      return backend
    }

    const isSessionBusy = (): boolean => Boolean(sessionHooks?.isBusy())

    // --- Eye Playback (driven by EngineClock) ---
    const drawEyesSync = (sample: EyeFrame | null): void => {
      const rawStage = stage.rawSync()
      const state = doc.stateSync()
      const headFrame = (currentModel as EpicFrame | undefined)?.head
      if (!rawStage || !state || (isSessionBusy() && sample) || enabled || headFrame?.inspectTeeth) return
      if (rawStage.figure.animateEyes(sample, state.head)) {
        rawStage.renderer.shadowMap.needsUpdate = true
        rawStage.render()
      }
    }

    const tickEyes = (now: number): void => {
      eyeRaf = 0
      if (eyePaused > 0 || eyeMode === 'off' || (typeof document !== 'undefined' && document.hidden)) return
      const dt = eyeLast != null ? Math.min(0.066, Math.max(0, (now - eyeLast) / 1000)) : 0
      eyeLast = now
      if (eyeStep) drawEyesSync(eyeStep(dt))
      eyeRaf = clock.requestFrame(tickEyes)
    }

    const resetEyesSync = (): void => {
      if (eyeRaf) clock.cancelFrame(eyeRaf)
      eyeRaf = 0
      eyeLast = null
      if (eyeMode !== 'off' && eyePaused === 0 && !(typeof document !== 'undefined' && document.hidden)) {
        eyeRaf = clock.requestFrame(tickEyes)
      } else {
        drawEyesSync(null)
      }
    }

    const setEyeModeSync = (value: string | null | undefined): void => {
      if (value !== 'idle' && value !== 'follow' && value !== 'off') return
      if (value === eyeMode) return
      if (eyeMode === 'off') eyeStep = eyeMotion(Math.floor(eyeRandom() * 0xffffffff))
      eyeMode = value
      resetEyesSync()
      publishStateSync()
    }

    const holdEyesStill = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const wasActive = eyeMode !== 'off'
          if (wasActive) {
            eyePaused++
            resetEyesSync()
          }
          return wasActive
        }),
        () => effect,
        wasActive =>
          Effect.sync(() => {
            if (wasActive) {
              eyePaused = Math.max(0, eyePaused - 1)
              resetEyesSync()
            }
          }),
      )

    const holdEyesStillPromise = async <T>(fn: () => T | Promise<T>): Promise<T> => {
      if (eyeMode === 'off') return fn()
      eyePaused++
      resetEyesSync()
      try {
        return await fn()
      } finally {
        eyePaused = Math.max(0, eyePaused - 1)
        resetEyesSync()
      }
    }

    // --- Dynamics (plain synchronous hot path) ---
    const layerFor = (id: string) => wardrobe.contactLayerSync(id)

    const activeWardrobeForDynamics = (): EditorState['wardrobe'] => {
      const state = doc.stateSync()
      return state && state.engine === 'epic' && state.look.clothing !== false ? state.wardrobe : undefined
    }

    const dynamicsActiveSync = (): boolean => {
      const state = doc.stateSync()
      return dynamicsLabActive && state?.engine === 'epic'
    }

    const hasGarmentsSync = (): boolean => {
      const state = doc.stateSync()
      const resolved = backend
      if (!resolved || !state || state.engine !== 'epic' || state.look.clothing === false) return false
      return (
        resolved.hasContacts(state.wardrobe, layerFor) ||
        Boolean(dynamicsEngine?.retained()) ||
        Boolean(dynamicsEngine?.recovering())
      )
    }

    const dynamicsSettingsSync = (): DynamicsProfile => {
      const state = doc.stateSync()
      if (backend) return backend.profile(state?.dynamics)
      return {
        weight: 100,
        lateral: 0,
        forward: 0,
        gravity: 100,
        softness: 100,
        joints: 100,
        spread: 100,
        elasticity: 100,
        inertia: 65,
        damping: 70,
        friction: 70,
        feet: 100,
        legs: 100,
        torso: 100,
        arms: 100,
        hands: 100,
        self: true,
        cuffs: true,
      }
    }

    const dynamicsControlsSync = (): Record<string, unknown> => {
      const state = doc.stateSync()
      return {
        override: dynamicsOverride,
        keys: [],
        ring: null,
        probe: null,
        cuff: backend && state ? backend.legacyCuff(state.look, state.wardrobe) : null,
        impulse: null,
      }
    }

    const dynamicsToolsSync = (): Record<string, unknown> => ({
      ...dynamicsControlsSync(),
      ...(backend ? backend.contactSignature(activeWardrobeForDynamics()) : {}),
    })

    const committedDynamicsToolsSync = (): Record<string, unknown> => ({
      ...structuredClone(dynamicsControlsSync()),
      ...(backend && currentModel ? backend.prepareContacts(activeWardrobeForDynamics(), undefined, currentModel) : {}),
    })

    const updateDynamicsSync = (
      source: BodyFrame,
      atTime = 0,
      seek = false,
      checkpoint?: DynamicsHistory | null,
    ): BodyFrame => {
      const resolved = backend
      const state = doc.stateSync()
      if (!resolved || !state || !currentRoot || !currentModel) {
        dynamicsFrame = source
        return source
      }
      const lab = dynamicsActiveSync()
      const worn = hasGarmentsSync()
      const dynamicsSource = source as DynamicsSource & {baked?: boolean; stance?: number | null}
      const standing = dynamicsSource.stance != null
      if (!lab && ((!worn && !standing) || dynamicsSource.baked)) {
        dynamicsEngine?.clearGarments()
        dynamicsFrame = source
        return source
      }
      if (dynamicsBinding !== currentModel) {
        dynamicsBinding = currentModel
        dynamicsEngine = resolved.createDynamics(currentRoot, currentModel)
      }
      if (!dynamicsEngine) {
        dynamicsFrame = source
        return source
      }
      const live: Record<string, unknown> = dynamicsControlsSync()
      if (worn) {
        Object.assign(live, resolved.prepareContacts(activeWardrobeForDynamics(), layerFor, currentModel))
        live.contactTime = enabled ? atTime * 1000 : clock.now()
      } else {
        dynamicsEngine.clearGarments()
      }
      if (!lab) {
        if (!standing) {
          dynamicsFrame = dynamicsEngine.garments(dynamicsSource, state.dynamics, live as DynamicsTools)
          return dynamicsFrame
        }
        if (seek) dynamicsEngine.reset()
        dynamicsFrame = dynamicsEngine.step(
          dynamicsSource,
          state.dynamics,
          {
            ...(live as DynamicsTools),
            override: null,
            keys: null,
            ring: null,
            probe: null,
            impulse: null,
          },
          atTime,
        )
        return dynamicsFrame
      }
      if (checkpoint !== undefined) dynamicsEngine.restore(checkpoint)
      else if (seek) dynamicsEngine.reset()
      if (dynamicsEnabled && !dynamicsSource.baked) {
        dynamicsFrame = dynamicsEngine.step(dynamicsSource, dynamicsSettingsSync(), live as DynamicsTools, atTime)
      } else {
        dynamicsEngine.clearGarments()
        dynamicsFrame = source
      }
      return dynamicsFrame
    }

    const clearDynamicsSync = (): void => {
      dynamicsEngine = undefined
      dynamicsBinding = undefined
      dynamicsFrame = undefined
      dynamicsOverride[0] = null
      dynamicsOverride[1] = null
    }

    // --- Foot Lift (driven by EngineClock) ---
    const bindFootLiftSync = (frame: EpicFrame, drag = false): void => {
      if (!backend || !currentRoot) return
      footLiftSource = frame
      footLiftFn = backend.createLegLift(currentRoot, frame)
      footLiftRelaxFn = backend.createToeRelax(currentRoot, frame)
      if (!drag || !footLiftSurface) {
        const base = frame.positions.slice()
        footLiftSurface = {base, delta: new Float32Array(base.length), scale: 1, pose: {}}
      }
    }

    const showFootLiftSync = (full = false): void => {
      const state = doc.stateSync()
      if (
        !backend ||
        !state ||
        !footLiftSource ||
        !footLiftLeg ||
        !footLiftFn ||
        !footLiftRelaxFn ||
        !footLiftSurface
      ) {
        return
      }
      const t = footLiftPhase * footLiftPhase * (3 - 2 * footLiftPhase)
      const pose = footLiftFn(footLiftSource, footLiftLeg, t)
      const relaxed = footLiftRelaxFn(pose, footLiftLeg, t, backend.restProfile(state.digits, footLiftLeg))
      const liftedFrame = {
        ...relaxed,
        airToes: true,
        airToeSide: footLiftLeg,
        airToeAmount: t,
      } as EpicFrame
      const {base, delta} = footLiftSurface
      for (let i = 0; i < base.length; i++) {
        delta[i] = (liftedFrame.positions[i] ?? 0) - (base[i] ?? 0)
      }
      wardrobe.previewSurface(footLiftSurface, liftedFrame)
      stage.present(liftedFrame, {...state.look, bodyEditing: true}, {fit: false, contactOnly: !full})
    }

    const cancelFootLiftSync = (redraw = true): void => {
      if (!footLiftLeg) return
      if (footLiftRaf) clock.cancelFrame(footLiftRaf)
      footLiftRaf = 0
      footLiftPhase = 0
      footLiftLast = null
      footLiftLeg = null
      footLiftTarget = null
      const previousSource = footLiftSource
      footLiftFn = null
      footLiftRelaxFn = null
      footLiftSource = null
      footLiftSurface = null
      const state = doc.stateSync()
      if (redraw && previousSource && state) {
        stage.present(previousSource, state.look)
      }
      publishStateSync()
    }

    const stepFootLift = (now: number): void => {
      footLiftRaf = 0
      if (suspended > 0) {
        footLiftLast = now
        footLiftRaf = clock.requestFrame(stepFootLift)
        return
      }
      try {
        const dt = footLiftLast != null ? Math.max(0, now - footLiftLast) : 0
        footLiftLast = now
        const reduced = Boolean(backend?.prefersReducedMotion?.())
        const delta = reduced ? 1 : dt / 580
        footLiftPhase =
          footLiftLeg === footLiftTarget ? Math.min(1, footLiftPhase + delta) : Math.max(0, footLiftPhase - delta)
        if (footLiftPhase === 0 && !footLiftTarget) {
          cancelFootLiftSync(true)
          return
        }
        if (footLiftPhase === 0 && footLiftTarget !== footLiftLeg) {
          footLiftLeg = footLiftTarget
        }
        showFootLiftSync(false)
        if (footLiftPhase < 1 || footLiftLeg !== footLiftTarget) {
          footLiftRaf = clock.requestFrame(stepFootLift)
        }
      } catch (error) {
        cancelFootLiftSync(true)
        sessionHooks?.onError?.(error)
      }
    }

    const footLiftCloseUpSync = (angle: FocusAngle, side: LegSide): void => {
      stage.setCropSync('feet')
      footCloseUp = {angle, side}
      stage.camera.focus('feet', {angle, animated: true, side})
    }

    const applyFootLiftSync = (side: LegSide | null, options?: FootLiftOptions): void => {
      if (side === null) {
        cancelFootLiftSync(true)
        return
      }
      if (isSessionBusy() || doc.pendingSync()) return
      if (!footLiftLeg) {
        if (enabled) stopSync(true, false)
        if (options?.focus !== false && stage.cropSync() !== 'feet') {
          stage.camera.focus('feet', {animated: !options?.immediate})
        }
        const source = (stage.rawSync()?.model ?? currentModel) as EpicFrame | undefined
        if (!source) return
        bindFootLiftSync(source)
        footLiftLeg = side
      }
      footLiftTarget = side
      if (footCloseUp && footCloseUp.side !== side) {
        footLiftCloseUpSync(footCloseUp.angle, side)
      }
      if (options?.immediate || backend?.prefersReducedMotion?.()) {
        if (footLiftRaf) {
          clock.cancelFrame(footLiftRaf)
          footLiftRaf = 0
        }
        footLiftLeg = side
        footLiftPhase = 1
        showFootLiftSync(false)
        publishStateSync()
        return
      }
      publishStateSync()
      if (!footLiftRaf) {
        footLiftLast = clock.now()
        footLiftRaf = clock.requestFrame(stepFootLift)
      }
    }

    const toggleFootLiftSync = (side: LegSide): void => {
      const next = footLiftTarget === side ? null : side
      if (next === null) {
        if (!footLiftLeg) return
        footLiftTarget = null
        if (backend?.prefersReducedMotion?.()) {
          cancelFootLiftSync(true)
          return
        }
        publishStateSync()
        if (!footLiftRaf) {
          footLiftLast = clock.now()
          footLiftRaf = clock.requestFrame(stepFootLift)
        }
        return
      }
      applyFootLiftSync(side)
    }

    const updateFootLiftSync = (frame: EpicFrame, drag = false): void => {
      bindFootLiftSync(frame, drag)
      showFootLiftSync(true)
    }

    const refreshFootLiftSync = (): void => {
      if (footLiftLeg) showFootLiftSync(false)
    }

    // --- Clip Playback & Preview Baker (driven by EngineClock) ---
    const bodyTrack = (): boolean => !selected.endsWith('Pose') && mode !== 'face'

    const detachBakeSync = (cancel = false): void => {
      bakeGeneration++
      bakeFitWatch?.abort()
      bakeFitWatch = null
      bakeConnection?.release(cancel)
      bakeConnection = null
      pendingBakeKey = null
      bakeHandoff = false
    }

    const clearPreviewSync = (cancel = false): void => {
      if (waitingRafHandle) {
        clock.cancelFrame(waitingRafHandle)
        waitingRafHandle = 0
      }
      detachBakeSync(cancel)
      takePlayer?.dispose()
      takePlayer = null
      livePlayer?.dispose?.()
      livePlayer = null
      currentBakeKey = null
      activeBakeStats = null
    }

    const presentMotionFrameSync = (frame: BodyFrame, fit = false): void => {
      const state = doc.stateSync()
      if (!state) return
      let fitStage = fit
      if (stage.isolatedHandsSync() && (dynamic || bodyTrack())) {
        stage.camera.stop()
        stage.setCropSync('full')
        fitStage = true
      }
      stage.present(frame, state.look, {fit: fitStage})
    }

    const failSync = (error: unknown): void => {
      stopSync(true, true)
      sessionHooks?.onError?.(error)
    }

    const drawSync = (fit = false): void => {
      if (!enabled || (!takePlayer && !livePlayer) || suspended > 0 || time === rendered) return
      if (takePlayer) {
        const frame = takePlayer.pose(time, !direction, direction)
        if (!frame) {
          if (!direction && !waitingRafHandle && takePlayer.index !== Math.round(time * takePlayer.fps)) {
            waitingRafHandle = clock.requestFrame(() => {
              waitingRafHandle = 0
              try {
                drawSync(fit)
              } catch (error) {
                failSync(error)
              }
            })
          }
          if (takePlayer.buffering) publishStateSync()
          return
        }
        presentMotionFrameSync(frame, fit)
        rendered = time
        publishStateSync()
        return
      }
      if (dynamic && livePlayer) {
        const frame = livePlayer.pose(time, rendered < 0 || !direction)
        if (!frame) {
          if (clothing && direction) wardrobe.animateGrip()
          return
        }
        presentMotionFrameSync(frame, fit)
        rendered = time
        publishStateSync()
        return
      }
      if (!livePlayer) return
      const sampled = livePlayer.pose(time, !direction)
      const shown =
        dynamicsActiveSync() || hasGarmentsSync()
          ? updateDynamicsSync(sampled, time, !direction || rendered < 0 || time < rendered, undefined)
          : sampled
      presentMotionFrameSync(direction ? ({...shown, hairPlayback: true} as BodyFrame) : shown, fit)
      rendered = time
      publishStateSync()
    }

    const tickPlayback = (now: number): void => {
      rafHandle = 0
      if (!direction || !enabled || loading) return
      if (
        suspended === 0 &&
        !isSessionBusy() &&
        !(typeof document !== 'undefined' && document.hidden) &&
        !bakeHandoff
      ) {
        const dt =
          lastFrameTime == null || takePlayer?.buffering
            ? 0
            : Math.min(0.25, Math.max(0, (now - lastFrameTime) * 0.001))
        const clipLength = ready?.length ?? 0
        if (clipLength > 0) {
          time += direction * dt * (dynamic ? 1 : speed)
          if (time > clipLength || time < 0) {
            if (dynamic || repeat) {
              time = ((time % clipLength) + clipLength) % clipLength
            } else {
              time = clamp(time, 0, clipLength)
              pauseSync()
            }
          }
        }
        try {
          drawSync(false)
        } catch (error) {
          failSync(error)
          return
        }
        lastFrameTime = now
      } else {
        lastFrameTime = null
      }
      if (direction) rafHandle = clock.requestFrame(tickPlayback)
    }

    const beginSync = (): void => {
      drawSync(false)
      publishStateSync()
      if (direction && !rafHandle) rafHandle = clock.requestFrame(tickPlayback)
    }

    const showTakeSync = (result: DecodedTakePlayer): void => {
      if (!enabled || !ready) {
        result.dispose()
        return
      }
      takePlayer?.dispose()
      takePlayer = result
      livePlayer = null
      loading = false
      rendered = -1
      lastFrameTime = null
      try {
        beginSync()
      } catch (error) {
        failSync(error)
      }
    }

    const createLivePlayerSync = (): void => {
      const resolved = backend
      const state = doc.stateSync()
      if (!resolved || !ready || !currentRoot || !currentModel || !state) return
      if (ready.baked && ready.bytes) {
        const cache = resolved.openBake(ready.bytes, currentModel, currentRoot)
        livePlayer = {
          pose: t => Object.assign({...cache.sample(t)}, {baked: true}) as BodyFrame,
        }
        rendered = -1
        return
      }
      livePlayer = resolved.animateIdentity(currentRoot, currentModel, state, ready, {
        ground: !dynamicsActiveSync() && !ready.external,
        bodyTrack: bodyTrack(),
        faceTrack: mode !== 'body' || selected.endsWith('Pose'),
      })
      rendered = -1
    }

    const requestPreviewBakeSync = (templateName: string, options: PreviewRequestOptions = {}): boolean => {
      const resolved = backend
      const state = doc.stateSync()
      const rawStage = stage.rawSync()
      if (
        !resolved ||
        !resolved.previewBakeSupported ||
        !resolved.createPreviewBaker ||
        !resolved.buildPreviewKey ||
        !resolved.buildPreviewInput ||
        !resolved.buildPreviewOutfit ||
        !resolved.previewIndex ||
        !resolved.openPreview ||
        !state ||
        !currentRoot ||
        !currentModel ||
        !rawStage
      ) {
        return false
      }

      const {rebuild = false, direction: reqDir = 1, bodyOnly = false, fullTake = false, take} = options
      const timeline = templateName === 'Sitting' || Boolean(take)
      const bakeCtx = {
        s: state,
        model: currentModel,
        runtime: {root: currentRoot},
        clothing: {previewSnapshot: () => wardrobe.previewSnapshotSync(currentModel)},
        stage: rawStage,
      }
      const {keys, override, ring, probe} = take ? dynamicsToolsSync() : {}
      const controls = take ? {keys, override, ring, probe} : undefined
      const settings = take ? dynamicsSettingsSync() : undefined
      const identityKey = () => JSON.stringify([doc.stateSync()?.head, doc.stateSync()?.attachments.face?.id])
      const keyForView = (): string =>
        resolved.buildPreviewKey!(
          {
            s: doc.stateSync() ?? state,
            model: currentModel!,
            runtime: {root: currentRoot!},
            clothing: {previewSnapshot: () => wardrobe.previewSnapshotSync(currentModel)},
            stage: stage.rawSync() ?? rawStage,
          },
          templateName,
        ) +
        (timeline
          ? JSON.stringify([
              settings,
              controls,
              take?.id,
              take?.clip.signature,
              take?.body,
              take?.face,
              take?.clip.planted,
              dynamicsEnabled,
              bodyOnly,
              fullTake,
              identityKey(),
            ])
          : '')

      const key = keyForView()
      const reuse =
        !rebuild &&
        key === currentBakeKey &&
        takePlayer !== null &&
        (!activeBakeStats?.backend || activeBakeStats.backend === resolved.garmentBackend?.()) &&
        (!resolved.solvedOptimizer?.(activeBakeStats) ||
          resolved.solvedOptimizer?.(activeBakeStats) === resolved.pulloverOptimizer?.())
      if (reuse && takePlayer) {
        takePlayer.updateOutfit?.(resolved.buildPreviewOutfit(state, wardrobe.previewSnapshotSync(currentModel)).items)
        loading = false
        publishStateSync()
        return true
      }
      if (!rebuild && key === pendingBakeKey) return true

      detachBakeSync(false)
      pendingBakeKey = key
      loading = true
      publishStateSync()

      previewBaker ??= resolved.createPreviewBaker()
      const token = bakeGeneration
      const baker = previewBaker

      const run = async (): Promise<void> => {
        if (token !== bakeGeneration) return
        const failBake = (error: unknown): void => {
          if (token !== bakeGeneration) return
          detachBakeSync(false)
          loading = false
          publishStateSync()
          failSync(error)
        }

        try {
          if (keyForView() !== key) {
            requestPreviewBakeSync(templateName, {...options, immediate: true})
            return
          }
          const latestState = doc.stateSync() ?? state
          const latestStage = stage.rawSync() ?? rawStage
          const {hair, groom} = latestState.look
          if (hair === 'studio' && groom && !groom.pending && groom.renderMode !== 'strands') {
            const studio = latestStage.figure.studio
            const preparing = studio?.prepareMotion?.(
              currentModel as Parameters<NonNullable<typeof studio>['prepareMotion']>[0],
              groom,
            )
            if (preparing) {
              const watch = new AbortController()
              bakeFitWatch = watch
              try {
                await preparing
              } catch (error) {
                if (token !== bakeGeneration) return
                if ((error as Error).name !== 'AbortError') throw error
                return
              } finally {
                watch.abort()
                if (bakeFitWatch === watch) bakeFitWatch = null
              }
              if (token !== bakeGeneration) return
              if (keyForView() !== key) {
                requestPreviewBakeSync(templateName, {...options, immediate: true})
                return
              }
            }
          }

          let info: (PreviewMessage & PreviewInfo) | undefined
          let frameIndex = 0
          const client = baker.acquire(
            key,
            () => {
              const input = resolved.buildPreviewInput!(bakeCtx, templateName)
              input.rebuild = rebuild
              if (!timeline && input.items.some(item => item.pattern)) {
                input.garmentBackend = resolved.garmentBackend?.() ?? null
              }
              if (
                !timeline &&
                resolved.usesPulloverGrid &&
                input.items.some(item => resolved.usesPulloverGrid!(item.type))
              ) {
                input.pulloverOptimizer = resolved.pulloverOptimizer?.() ?? null
              }
              if (timeline) {
                input.fullTake = fullTake
                input.startTime = time
                input.direction = reqDir || 1
                if (take && resolved.captureTake) {
                  if (settings !== undefined) input.state.dynamics = settings
                  if (controls !== undefined) input.state.controls = controls
                  input.take = resolved.captureTake(
                    {dynamics: {enabled: dynamicsEnabled}, runtime: {root: currentRoot!}, model: currentModel!},
                    take.clip,
                    take,
                  )
                } else {
                  input.state.sittingBodyOnly = bodyOnly
                }
              }
              return {input, face: identityKey()}
            },
            rebuild,
          )
          bakeConnection = client
          client.onerror = failBake
          client.onmessage = ({data}) => {
            if (bakeConnection !== client || token !== bakeGeneration) return
            try {
              if (data.uncached || data.progress != null) return
              if (data.ready) {
                info = data as PreviewMessage & PreviewInfo
                if (!info.restored) resolved.rememberBackend?.(info.stats?.backend)
                if (!info.restored) resolved.rememberOptimizer?.(resolved.solvedOptimizer?.(info.stats))
                if (!timeline && client.face !== identityKey()) {
                  client.postMessage({face: resolved.buildPreviewInput!(bakeCtx, templateName, true)})
                  client.face = identityKey()
                }
                frameIndex = resolved.previewIndex!(info, time)
                client.postMessage({index: frameIndex, direction: reqDir || 1})
                return
              }
              if (!info || data.index !== frameIndex) return
              if (keyForView() !== key) {
                requestPreviewBakeSync(templateName, {...options, immediate: true})
                return
              }
              const activeState = doc.stateSync() ?? state
              const {items} = resolved.buildPreviewOutfit!(activeState, wardrobe.previewSnapshotSync(currentModel))
              const activeStudio = (stage.rawSync() ?? rawStage).figure.studio
              const prepareOrder = activeStudio?.prepareOrder
                ? (decodedData: DecodedFrame, slots: PreviewInfo['contactSlots']) =>
                    activeStudio.prepareOrder!(
                      decodedData as Parameters<NonNullable<typeof activeStudio.prepareOrder>>[0],
                      slots,
                    )
                : undefined
              const decoded = resolved.openPreview!(
                currentRoot!,
                currentModel!,
                items,
                client,
                info,
                data as DecodedFrame,
                prepareOrder,
              )
              bakeConnection = null
              detachBakeSync(false)
              activeBakeStats = info.stats ? {...info.stats, cached: Boolean(info.restored || info.stats.cached)} : null
              currentBakeKey = key
              showTakeSync(decoded)
            } catch (error) {
              failBake(error)
            }
          }
        } catch (error) {
          failBake(error)
        }
      }

      void run()
      return true
    }

    const prepareTakeSync = (): boolean => {
      if (!ready || !backend) return false
      const seated = Boolean(ready.seated && bodyTrack())
      const take = seated
        ? undefined
        : {
            clip: ready,
            voice: false,
            id: selected,
            label: backend.labelOfClip(selected),
            body: bodyTrack(),
            face: mode !== 'body',
          }
      const started = requestPreviewBakeSync(seated ? 'Sitting' : 'Take', {
        immediate: true,
        bodyOnly: mode === 'body',
        direction,
        fullTake: true,
        ...(take !== undefined ? {take} : {}),
      })
      return started
    }

    const pauseSync = (): void => {
      const settle = Boolean(direction && takePlayer && enabled && !loading)
      direction = 0
      if (rafHandle) {
        clock.cancelFrame(rafHandle)
        rafHandle = 0
      }
      lastFrameTime = null
      if (waitingRafHandle) {
        clock.cancelFrame(waitingRafHandle)
        waitingRafHandle = 0
      }
      if (settle) {
        rendered = -1
        waitingRafHandle = clock.requestFrame(() => {
          waitingRafHandle = 0
          try {
            drawSync(false)
          } catch (error) {
            failSync(error)
          }
        })
      }
      publishStateSync()
    }

    const stopSync = (redraw = true, cancel = false): void => {
      pauseSync()
      ++taskGeneration
      clearPreviewSync(cancel)
      const changed = enabled
      const wasClothing = clothing
      if (dynamic) {
        ready = null
        dynamic = false
        clothing = false
      }
      enabled = false
      time = 0
      loading = false
      rendered = -1
      const state = doc.stateSync()
      if (changed && redraw && suspended === 0 && currentModel && state) {
        stage.present(updateDynamicsSync(currentModel, 0, true, undefined), state.look)
      }
      if (priorEyes !== 'off' && state?.engine === 'epic') {
        setEyeModeSync(priorEyes)
      }
      priorEyes = 'off'
      if (wasClothing && redraw) wardrobe.syncUi()
      publishStateSync()
    }

    const startSync = async (id = selected, dir = 1, seconds: number | null = null): Promise<void> => {
      const resolved = await ensureBackendPromise()
      const state = doc.stateSync()
      if (!hasClip(resolved, state, id) || !state || state.engine !== 'epic' || isSessionBusy()) return
      if (dynamic) stopSync(true, false)
      // A clip made from poses changes with its recipe and with the character it was made for.
      const same = selected === id && (!ready || ready.signature === resolved.madeSignature?.(state, id))
      pauseSync()
      if (waitingRafHandle) {
        clock.cancelFrame(waitingRafHandle)
        waitingRafHandle = 0
      }
      const token = ++taskGeneration
      if (!same) {
        clearPreviewSync(false)
        selected = id
        time = 0
        ready = null
        livePlayer = null
        takePlayer = null
      }
      if (!ready) {
        loading = true
        publishStateSync()
        try {
          const clip = await resolved.loadClip(id, state, currentRoot)
          if (taskGeneration !== token) return
          ready = clip
        } catch (error) {
          if (taskGeneration === token) failSync(error)
          return
        }
      }
      if (taskGeneration !== token) return
      loading = false
      if (!enabled) {
        priorEyes = eyeMode
        setEyeModeSync('off')
        enabled = true
      }
      try {
        const stillPose = id.endsWith('Pose')
        if (seconds != null) time = clamp(seconds, 0, ready.length)
        else if (dir === 1 && time >= ready.length) time = 0
        else if (dir === -1 && time <= 0) time = ready.length
        direction = stillPose ? 0 : dir
        if (!stillPose && (!takePlayer || pendingBakeKey)) {
          const baked = prepareTakeSync()
          if (baked && (loading || pendingBakeKey)) return
        }
        if (!takePlayer && !livePlayer) createLivePlayerSync()
        beginSync()
      } catch (error) {
        failSync(error)
      }
    }

    const seekSync = (seconds: number): void => {
      pauseSync()
      if (!enabled || (!takePlayer && !livePlayer) || !ready) {
        void startSync(selected, 0, seconds)
        return
      }
      if (waitingRafHandle) {
        clock.cancelFrame(waitingRafHandle)
        waitingRafHandle = 0
      }
      time = clamp(seconds, 0, ready.length)
      try {
        drawSync(false)
      } catch (error) {
        failSync(error)
      }
    }

    const stepSync = (delta: number): void => {
      const fps = takePlayer?.fps ?? ready?.fps ?? backend?.clips[selected]?.fps
      if (!fps) return
      seekSync((Math.round(time * fps) + delta) / fps)
    }

    const refreshSync = (fit = false): void => {
      if (dynamic) {
        if (enabled && suspended === 0 && takePlayer) {
          const state = doc.stateSync()
          const playerModel = takePlayer.model as (EpicFrame & {preview?: {group: {visible: boolean}}}) | undefined
          if (takePlayer.provisional) {
            rendered = -1
            drawSync(fit)
          } else if (
            state &&
            playerModel?.preview &&
            playerModel.preview.group.visible !== (state.look.clothing !== false)
          ) {
            stage.present(playerModel, state.look, {fit})
          }
        }
        return
      }
      if (!enabled || !ready) return
      if (takePlayer || pendingBakeKey) {
        prepareTakeSync()
        const state = doc.stateSync()
        if (!loading && suspended === 0 && takePlayer?.model && state) {
          stage.present(takePlayer.model, state.look, {fit})
        }
        return
      }
      createLivePlayerSync()
      drawSync(fit)
    }

    const redrawSync = (): void => {
      rendered = -1
      drawSync(false)
    }

    const stillPromise = async <T>(fn: () => T | Promise<T>): Promise<T> => {
      const forceStill = suspended === 0 && (enabled || dynamicsActiveSync() || footLiftLeg !== null)
      suspended++
      try {
        return await wardrobe.committed(fn, forceStill)
      } finally {
        suspended = Math.max(0, suspended - 1)
        if (suspended === 0 && enabled) {
          rendered = -1
          lastFrameTime = null
          drawSync(false)
        }
      }
    }

    const projectClipSync = (id: string | null | undefined): void => {
      if (!id && selected !== 'SunDance') return
      selected = id === 'SunDance' && backend?.clips.SunDance ? 'SunDance' : 'Idle'
      mode = selected === 'Idle' ? 'both' : 'body'
      ready = null
      livePlayer = null
      takePlayer = null
      time = 0
      publishStateSync()
    }

    const startRoutineSync = (_at = 0): void => {
      // Dynamic routines are UI-tab-driven; headless mode keeps playback explicit via play/seek/stop.
    }

    const beforeSetupSync = (prepared: Document.PreparedTransition): {readonly resumeTime: number | null} => {
      cancelFootLiftSync(false)
      const continuing = dynamic && !clothing && prepared.restore && prepared.state.engine === 'epic'
      const resumeTime = dynamic && !clothing && !continuing && !prepared.newProject ? time : null
      if (!continuing) stopSync(false, false)
      clearDynamicsSync()
      return {resumeTime}
    }

    const isStillSync = (): boolean => !enabled && !dynamic && !footLiftLeg && !dynamicsActiveSync()

    const presentSync = (
      frame: BodyFrame,
      state: EditorState,
      fit: boolean,
      presentStage: (shown: BodyFrame, fitStage: boolean) => void,
    ): void => {
      if (dynamic && enabled) {
        refreshSync(fit)
        return
      }
      const simulate = dynamicsActiveSync() || (state.look.clothing !== false && hasGarmentsSync())
      const shown = simulate && !enabled ? updateDynamicsSync(frame, 0, true, undefined) : frame
      presentStage(shown, fit)
      if (footLiftLeg) updateFootLiftSync(shown as EpicFrame, false)
      refreshSync(false)
    }

    // Scoped cleanup: cancel every EngineClock frame, dispose players/workers, reset eyes & foot lift.
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        cancelFootLiftSync(false)
        stopSync(false, true)
        if (eyeRaf) {
          clock.cancelFrame(eyeRaf)
          eyeRaf = 0
        }
        eyeMode = 'off'
        eyeStep = undefined
        eyePaused = 0
        clearDynamicsSync()
        previewBaker?.disposeAll()
        previewBaker = undefined
        idleLatch.openUnsafe()
      }).pipe(Effect.andThen(PubSub.shutdown(stateRef.pubsub))),
    )

    // --- Effect Public API ---
    const play = Effect.fn('Motion.play')(function* (clip: string, options: MotionPlayOptions = {}) {
      const resolved = yield* ensureBackend()
      const state = doc.stateSync()
      if (!state || state.engine !== 'epic') {
        return yield* Effect.fail(new MotionError({reason: 'unsupportedEngine', clip, cause: undefined}))
      }
      if (!hasClip(resolved, state, clip)) {
        return yield* Effect.fail(new MotionError({reason: 'unknownClip', clip, cause: undefined}))
      }
      const dir = options.direction ?? (options.play === false ? 0 : 1)
      const at = options.at ?? null
      if (at !== null && (!Number.isFinite(at) || at < 0)) {
        return yield* Effect.fail(new MotionError({reason: 'invalidInput', clip, cause: undefined}))
      }
      yield* Effect.tryPromise({
        try: () => startSync(clip, dir, at),
        catch: cause => new MotionError({reason: 'playbackFailed', clip, cause}),
      }).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            stopSync(false, true)
          }),
        ),
      )
      if (options.waitReady !== false) {
        yield* idleLatch.await.pipe(
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              stopSync(false, true)
            }),
          ),
        )
      }
      return computeState()
    })

    const seek = Effect.fn('Motion.seek')(function* (seconds: number) {
      if (!Number.isFinite(seconds) || seconds < 0) {
        return yield* Effect.fail(new MotionError({reason: 'invalidInput', cause: undefined}))
      }
      yield* ensureBackend()
      if (!enabled || (!takePlayer && !livePlayer) || !ready) {
        return yield* play(selected, {at: seconds, play: false})
      }
      yield* Effect.try({
        try: () => {
          seekSync(seconds)
        },
        catch: cause => new MotionError({reason: 'playbackFailed', clip: selected, cause}),
      })
      yield* idleLatch.await
      return computeState()
    })

    const pause: Effect.Effect<void> = Effect.sync(() => {
      pauseSync()
    }).pipe(Effect.withSpan('Motion.pause'))

    const stop = (options?: MotionStopOptions): Effect.Effect<void> =>
      Effect.sync(() => {
        stopSync(options?.redraw ?? true, options?.cancel ?? false)
      }).pipe(Effect.withSpan('Motion.stop'))

    const setEyeMode = (nextMode: EyeMode): Effect.Effect<void> =>
      Effect.sync(() => {
        setEyeModeSync(nextMode)
      }).pipe(Effect.withSpan('Motion.setEyeMode'))

    const setFootLift = Effect.fn('Motion.setFootLift')(function* (side: LegSide | null, options?: FootLiftOptions) {
      yield* ensureBackend()
      if (side !== null && !stage.rawSync()?.model && !currentModel) {
        return yield* Effect.fail(new MotionError({reason: 'notMounted', cause: undefined}))
      }
      applyFootLiftSync(side, options)
    })

    const toggleFootLift = Effect.fn('Motion.toggleFootLift')(function* (side: LegSide, options?: FootLiftOptions) {
      yield* ensureBackend()
      if (footLiftTarget === side) {
        if (options?.immediate || backend?.prefersReducedMotion?.()) {
          cancelFootLiftSync(true)
        } else {
          toggleFootLiftSync(side)
        }
        return
      }
      if (!stage.rawSync()?.model && !currentModel) {
        return yield* Effect.fail(new MotionError({reason: 'notMounted', cause: undefined}))
      }
      applyFootLiftSync(side, options)
    })

    const cancelFootLift = (redraw = true): Effect.Effect<void> =>
      Effect.sync(() => {
        cancelFootLiftSync(redraw)
      }).pipe(Effect.withSpan('Motion.cancelFootLift'))

    const afterSetup = (resumeTime: number | null): Effect.Effect<void> =>
      Effect.sync(() => {
        if (resumeTime != null) startRoutineSync(resumeTime)
      }).pipe(Effect.withSpan('Motion.afterSetup'))

    const prepare: Effect.Effect<void, MotionError> = ensureBackend().pipe(
      Effect.asVoid,
      Effect.withSpan('Motion.prepare'),
    )

    return Motion.of({
      prepare,
      play,
      seek,
      pause,
      stop,
      idle: idleLatch.await.pipe(Effect.withSpan('Motion.idle')),
      isIdleSync: () => idleLatch.isOpen(),
      state: SubscriptionRef.get(stateRef),
      stateChanges: SubscriptionRef.changes(stateRef),
      setEyeMode,
      seedEyes: fn => {
        eyeRandom = fn
      },
      holdEyesStill,
      holdEyesStillPromise,
      setFootLift,
      toggleFootLift,
      cancelFootLift,
      setDynamicsEnabled: next => {
        dynamicsEnabled = next
        publishStateSync()
      },
      setDynamicsLabActive: next => {
        dynamicsLabActive = next
        publishStateSync()
      },
      bindBodySync: root => {
        currentRoot = root
      },
      setModelSync: frame => {
        currentModel = frame
      },
      bindSession: hooks => {
        sessionHooks = hooks
      },
      beforeSetupSync,
      afterSetup,
      isStillSync,
      presentSync,
      startSync,
      pauseSync,
      stopSync,
      seekSync,
      stepSync,
      refreshSync,
      redrawSync,
      stillPromise,
      projectClipSync,
      startRoutineSync,
      hasClipSync: id => Boolean(backend && hasClip(backend, doc.stateSync(), id)),
      setEyeModeSync,
      eyeModeSync: () => eyeMode,
      toggleFootLiftSync,
      cancelFootLiftSync,
      updateFootLiftSync,
      refreshFootLiftSync,
      footLiftCloseUpSync,
      footLiftActiveSync: () => footLiftLeg !== null,
      footLiftSideSync: () => footLiftTarget,
      dynamicsActiveSync,
      hasGarmentsSync,
      updateDynamicsSync,
      clearDynamicsSync,
      dynamicsSettingsSync,
      dynamicsToolsSync,
      committedDynamicsToolsSync,
      dynamicsRecoveringSync: () => hasGarmentsSync() && Boolean(dynamicsEngine?.recovering()),
      dynamicsEnabledSync: () => dynamicsEnabled,
      dynamicsFrameSync: () => dynamicsFrame,
      stateSync: computeState,
      modelSync: () => {
        if (dynamic || takePlayer) return takePlayer?.model
        if (dynamicsActiveSync() || hasGarmentsSync()) return dynamicsFrame
        return livePlayer?.model
      },
      isSuspendedSync: () => suspended > 0,
      isLoadingSync: isLoadingNow,
      isBakingSync: () => Boolean(pendingBakeKey),
      isActiveSync: () => enabled,
      isPlayingSync: () => Boolean(direction) && !loading,
      isDynamicSync: () => dynamic,
      isClothingSync: () => clothing,
      timeSync: () => time,
      idSync: () => (dynamic ? template : selected),
      templateSync: () => template,
    })
  })

export const layer = Layer.effect(Motion, make())

export const layerWith = (backend: MotionBackend) => Layer.effect(Motion, make(backend))
