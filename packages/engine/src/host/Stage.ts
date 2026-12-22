import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Latch from 'effect/Latch'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as SubscriptionRef from 'effect/SubscriptionRef'
import type {WebGLRenderer} from 'three'
import type {EngineKey, EngineRoot} from '../types/engine.ts'
import type {BodyFrame} from '../types/frame.ts'
import type {StageWithImports, StudioWithAsset} from '../types/app.ts'
import type {
  CameraTools,
  CropId,
  FocusAngle,
  PresentedLook,
  RenderOptions,
  Side,
  Stage as RawStage,
  StudioFloor,
  SurfacePreview,
  ViewId,
} from '../types/stage.ts'
import type {AttachmentRef, CameraOptics, EditorState, Viewpoint} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
import * as EngineClock from './EngineClock.ts'

export type StageErrorReason = 'notMounted' | 'mountFailed' | 'attachFailed' | 'surfaceFailed'

export class StageError extends Schema.TaggedError<StageError>()('StageError', {
  reason: Schema.Literals(['notMounted', 'mountFailed', 'attachFailed', 'surfaceFailed']),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'notMounted':
        return 'Character stage has not been mounted.'
      case 'mountFailed':
        return 'Failed to initialize the character stage.'
      case 'attachFailed':
        return 'Failed to restore stage character assets.'
      case 'surfaceFailed':
        return 'Failed while waiting for surface textures to load.'
    }
  }
}

export interface StageStatus {
  readonly mounted: boolean
  readonly engine: EngineKey | null
  readonly crop: CropId
  readonly side: Side
  readonly eyeSelection: Side
  readonly comparing: boolean
}

export interface StageMountOptions {
  readonly panOnDrag?: boolean | undefined
}

export interface StagePresentOptions {
  readonly fit?: boolean | undefined
  readonly contactOnly?: boolean | undefined
  /** `false` updates the scene without drawing it, for a caller that draws it next. */
  readonly draw?: boolean | undefined
}

export interface StageFocusOptions {
  readonly animated?: boolean | undefined
  readonly side?: Side | undefined
  readonly angle?: FocusAngle | undefined
}

export interface StageCameraApi {
  readonly focus: (crop: CropId, options?: StageFocusOptions) => void
  readonly orient: (view: ViewId, animated?: boolean) => void
  readonly restore: (viewpoint: unknown) => void
  readonly save: () => Viewpoint | undefined
  readonly stop: () => void
  readonly frame: () => void
  readonly applyViewpointBeforeDraw: (viewpoint: Viewpoint) => void
  readonly applyViewpointAfterDraw: (viewpoint: Viewpoint | undefined, refit: boolean) => void
  readonly reframeAfterPose: (reframePair: boolean) => void
}

export interface StageBackend {
  readonly createStage: (host: HTMLElement, root: EngineRoot, options?: StageMountOptions) => Promise<RawStage>
  readonly createView: (stage: RawStage, host: HTMLElement) => CameraTools
}

export class Stage extends Context.Service<
  Stage,
  {
    readonly mount: (
      host: HTMLElement,
      root: EngineRoot,
      options?: StageMountOptions,
    ) => Effect.Effect<RawStage, StageError>
    readonly dispose: Effect.Effect<void>
    readonly ready: Effect.Effect<void, StageError>
    readonly surfaceReady: Effect.Effect<void, StageError>
    readonly waitForFrame: Effect.Effect<void>
    readonly waitForLayout: Effect.Effect<void>
    readonly status: Effect.Effect<StageStatus>
    readonly statusChanges: Stream.Stream<StageStatus>
    readonly attach: (
      state: EditorState,
    ) => Effect.Effect<void, StageError | AssetStore.AssetMissing | AssetStore.AttachmentError>
    // Synchronous hot-path presentation and rendering (zero Effect wrapper overhead per frame).
    readonly present: (frame: BodyFrame, look: PresentedLook, options?: StagePresentOptions) => void
    readonly render: (options?: RenderOptions) => void
    readonly previewSurface: (surface: SurfacePreview) => void
    readonly setOptics: (optics: CameraOptics | undefined) => void
    readonly setProjection: (ortho: boolean) => void
    readonly clearComparison: () => void
    readonly camera: StageCameraApi
    // Synchronous state and raw-handle accessors for the M3-M4 compatibility bridge.
    readonly isMountedSync: () => boolean
    readonly rawSync: () => RawStage | undefined
    readonly setRawSync: (stage: RawStage | undefined) => void
    readonly viewSync: () => CameraTools | undefined
    readonly setViewSync: (view: CameraTools | undefined) => void
    readonly rendererSync: () => WebGLRenderer | undefined
    readonly floorsSync: () => StudioFloor['floor'][]
    readonly cropSync: () => CropId
    readonly setCropSync: (crop: CropId) => void
    readonly sideSync: () => Side
    readonly setSideSync: (side: Side) => void
    readonly eyeSelectionSync: () => Side
    readonly setEyeSelectionSync: (side: Side) => void
    readonly isolatedHandsSync: () => boolean
    readonly comparingSync: () => boolean
    readonly setComparingSync: (comparing: boolean) => void
    readonly compareKeySync: () => string | null
    readonly setCompareKeySync: (key: string | null) => void
    readonly lastShakeKickSync: () => readonly [number, number, number] | undefined
    readonly clearShakeKickSync: () => void
  }
>()('exh/engine/Stage') {}

const importSlots = ['outer', 'bottom', 'head'] as const

function matchingAttachment(a: AttachmentRef | null | undefined, b: AttachmentRef | null | undefined): boolean {
  return a?.id === b?.id && a?.fit === b?.fit
}

function defaultAngleForCrop(crop: CropId): FocusAngle {
  if (['head', 'eyes', 'mouth', 'full', 'far', 'handPair'].includes(crop)) return 'front'
  if (crop === 'feet' || crop === 'hands') return 'threeQuarter'
  return null
}

async function loadDefaultBackend(): Promise<StageBackend> {
  const [stageMod, viewMod] = await Promise.all([import('../studio/stage.ts'), import('../studio/view.ts')])
  return {
    createStage: (host, root, options) => stageMod.createStage(host, root, {panOnDrag: options?.panOnDrag ?? true}),
    createView: (stage, host) => viewMod.cameraTools(stage as Parameters<typeof viewMod.cameraTools>[0], host),
  }
}

const make = (providedBackend?: StageBackend) =>
  Effect.gen(function* () {
    const assets = yield* AssetStore.AssetStore
    const clock = yield* EngineClock.EngineClock

    let backend: StageBackend | undefined = providedBackend
    let currentStage: RawStage | undefined
    let currentView: CameraTools | undefined
    let currentEngine: EngineKey | null = null
    let crop: CropId = 'full'
    let side: Side = 'both'
    let eyeSelection: Side = 'both'
    let comparing = false
    let compareKey: string | null = null
    let lastShakeKick: readonly [number, number, number] | undefined

    const mountedLatch = yield* Latch.make(false)
    const statusRef = yield* SubscriptionRef.make<StageStatus>({
      mounted: false,
      engine: null,
      crop,
      side,
      eyeSelection,
      comparing,
    })

    const currentStatus = (): StageStatus => ({
      mounted: currentStage !== undefined,
      engine: currentEngine,
      crop,
      side,
      eyeSelection,
      comparing,
    })

    const syncStatus = Effect.suspend(() => SubscriptionRef.set(statusRef, currentStatus()))

    const disposeCurrentSync = () => {
      const view = currentView
      const stage = currentStage
      currentView = undefined
      currentStage = undefined
      currentEngine = null
      comparing = false
      compareKey = null
      lastShakeKick = undefined
      mountedLatch.closeUnsafe()
      try {
        view?.dispose()
      } finally {
        stage?.dispose()
      }
    }

    yield* Effect.addFinalizer(() =>
      Effect.sync(disposeCurrentSync).pipe(Effect.andThen(PubSub.shutdown(statusRef.pubsub))),
    )

    const ensureBackend = Effect.fn('Stage.ensureBackend')(function* () {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new StageError({reason: 'mountFailed', cause}),
      })
      backend = loaded
      return loaded
    })

    const mount = Effect.fn('Stage.mount')(function* (
      host: HTMLElement,
      root: EngineRoot,
      options?: StageMountOptions,
    ) {
      const resolved = yield* ensureBackend()
      disposeCurrentSync()
      const createdStage = yield* Effect.tryPromise({
        try: () => resolved.createStage(host, root, options),
        catch: cause => new StageError({reason: 'mountFailed', cause}),
      })
      const createdView = yield* Effect.try({
        try: () => resolved.createView(createdStage, host),
        catch: cause => new StageError({reason: 'mountFailed', cause}),
      }).pipe(
        Effect.onError(() =>
          Effect.sync(() => {
            createdStage.dispose()
          }),
        ),
      )
      currentStage = createdStage
      currentView = createdView
      currentEngine = root.engine === 'momentum' ? 'momentum' : 'epic'
      comparing = false
      compareKey = null
      yield* mountedLatch.open
      yield* syncStatus
      return createdStage
    })

    const dispose: Effect.Effect<void> = Effect.sync(disposeCurrentSync).pipe(
      Effect.andThen(syncStatus),
      Effect.withSpan('Stage.dispose'),
    )

    const surfaceReady: Effect.Effect<void, StageError> = Effect.suspend(() => {
      const library = currentStage?.figure?.surface?.library
      if (!library?.ready) return Effect.void
      return Effect.tryPromise({
        try: () => Promise.resolve(library.ready()),
        catch: cause => new StageError({reason: 'surfaceFailed', cause}),
      })
    }).pipe(Effect.withSpan('Stage.surfaceReady'))

    const ready: Effect.Effect<void, StageError> = Effect.gen(function* () {
      yield* mountedLatch.await
      yield* surfaceReady
    }).pipe(Effect.withSpan('Stage.ready'))

    const waitForFrame: Effect.Effect<void> = Effect.callback<void>(resume => {
      const id = clock.requestFrame(() => {
        resume(Effect.void)
      })
      return Effect.sync(() => {
        clock.cancelFrame(id)
      })
    }).pipe(Effect.withSpan('Stage.waitForFrame'))

    const waitForLayout: Effect.Effect<void> = Effect.gen(function* () {
      yield* waitForFrame
      yield* waitForFrame
    }).pipe(Effect.withSpan('Stage.waitForLayout'))

    const attach = Effect.fn('Stage.attach')(function* (state: EditorState) {
      const stage = currentStage
      if (!stage) return
      const readAsset = (id: string) => Effect.runPromise(assets.get(id))
      yield* Effect.tryPromise({
        try: () =>
          stage.figure.surface.overrides.restore(
            state.attachments,
            readAsset,
            stage.renderer.capabilities.maxTextureSize,
          ),
        catch: cause => new StageError({reason: 'attachFailed', cause}),
      })
      const hair = stage.figure.studio as StudioWithAsset | null | undefined
      const groomItem = state.attachments.groom
      if (hair && hair.assetId !== groomItem?.id) {
        const bytes = groomItem ? yield* assets.get(groomItem.id) : null
        yield* Effect.try({
          try: () => {
            hair.attach(groomItem?.id, bytes)
          },
          catch: cause => new StageError({reason: 'attachFailed', cause}),
        })
      }
      const wardrobe = stage.figure.wardrobe
      if (!wardrobe) return
      const active = ((stage as StageWithImports).imports ??= {})
      for (const slot of importSlots) {
        const file = state.attachments[slot]
        if (matchingAttachment(active[slot], file)) continue
        if (file) {
          const bytes = yield* assets.get(file.id)
          yield* Effect.tryPromise({
            try: () =>
              wardrobe.importGLB(bytes, {
                slot,
                fit: (file.fit as 'anchor' | 'auto' | undefined) || 'auto',
              }),
            catch: cause => new StageError({reason: 'attachFailed', cause}),
          })
        } else {
          yield* Effect.try({
            try: () => {
              wardrobe.removeImport(slot)
            },
            catch: cause => new StageError({reason: 'attachFailed', cause}),
          })
        }
        active[slot] = file ? structuredClone(file) : null
      }
    })

    const present = (frame: BodyFrame, look: PresentedLook, options?: StagePresentOptions): void => {
      const stage = currentStage
      if (!stage) return
      const studio = stage.figure?.studio
      const portraitGroup = studio?.root?.visible ? stage.figure.portrait?.group : undefined
      const prevQuat = portraitGroup ? portraitGroup.quaternion.clone() : undefined
      const prevSim = studio?.simulation
      stage.update(frame, look, Boolean(options?.fit), Boolean(options?.contactOnly), options?.draw ?? true)
      if (studio) {
        const nextSim = studio.simulation
        if (!nextSim) {
          lastShakeKick = undefined
        } else if (nextSim !== prevSim && portraitGroup && prevQuat) {
          const nextQuat = portraitGroup.quaternion
          const change = prevQuat.angleTo(nextQuat)
          lastShakeKick =
            change > 0.004 && change < 1.4
              ? [(prevQuat.y - nextQuat.y) * 200, 0, (prevQuat.x - nextQuat.x) * 160]
              : undefined
        }
      }
    }

    const render = (options?: RenderOptions): void => {
      currentStage?.render(options)
    }

    const previewSurface = (surface: SurfacePreview): void => {
      currentStage?.previewSurface(surface)
    }

    const setOptics = (optics: CameraOptics | undefined): void => {
      currentStage?.setOptics(optics ?? {})
    }

    const setProjection = (ortho: boolean): void => {
      currentStage?.setProjection(ortho)
    }

    const clearComparison = (): void => {
      if (comparing && currentStage) {
        currentStage.clearComparison()
      }
      comparing = false
      compareKey = null
    }

    const focus = (id: CropId, options?: StageFocusOptions): void => {
      crop = id
      const animated = options?.animated ?? true
      const resolvedSide = id === 'eyes' ? (options?.side ?? (eyeSelection || 'both')) : side
      if (id === 'full' && comparing && currentStage && currentView) {
        currentView.stop()
        currentStage.frame()
        return
      }
      if (!currentView) return
      const angle = options?.angle !== undefined ? options.angle : defaultAngleForCrop(id)
      currentView.focus(id, angle, animated, resolvedSide)
    }

    const orient = (view: ViewId, animated = true): void => {
      currentView?.orient(view, animated)
    }

    const restore = (viewpoint: unknown): void => {
      currentView?.restore(viewpoint)
    }

    const save = (): Viewpoint | undefined =>
      currentView ? currentView.save(crop, crop === 'eyes' ? eyeSelection || 'both' : side) : undefined

    const stop = (): void => {
      currentView?.stop()
    }

    const frame = (): void => {
      currentStage?.frame()
    }

    const applyViewpointBeforeDraw = (viewpoint: Viewpoint): void => {
      crop = viewpoint.crop
      if (crop === 'eyes') eyeSelection = viewpoint.side
      else side = viewpoint.side
    }

    const applyViewpointAfterDraw = (viewpoint: Viewpoint | undefined, refit: boolean): void => {
      if (viewpoint) {
        currentView?.restore(viewpoint)
      } else if (refit) {
        crop = 'full'
      }
    }

    const reframeAfterPose = (reframePair: boolean): void => {
      if (reframePair || ['head', 'feet', 'hands'].includes(crop)) {
        focus(crop)
      } else if (
        crop === 'full' &&
        currentStage &&
        currentStage.orbit.getDistance() >= 0.9 * currentStage.baseDistance
      ) {
        focus('full')
      }
    }

    const camera: StageCameraApi = {
      focus,
      orient,
      restore,
      save,
      stop,
      frame,
      applyViewpointBeforeDraw,
      applyViewpointAfterDraw,
      reframeAfterPose,
    }

    const floorsSync = (): StudioFloor['floor'][] => {
      if (!currentStage) return []
      return currentStage.floors || [currentStage.floor.floor]
    }

    return Stage.of({
      mount,
      dispose,
      ready,
      surfaceReady,
      waitForFrame,
      waitForLayout,
      status: SubscriptionRef.get(statusRef),
      statusChanges: SubscriptionRef.changes(statusRef),
      attach,
      present,
      render,
      previewSurface,
      setOptics,
      setProjection,
      clearComparison,
      camera,
      isMountedSync: () => currentStage !== undefined,
      rawSync: () => currentStage,
      setRawSync: stage => {
        currentStage = stage
        if (stage) mountedLatch.openUnsafe()
        else mountedLatch.closeUnsafe()
      },
      viewSync: () => currentView,
      setViewSync: view => {
        currentView = view
      },
      rendererSync: () => currentStage?.renderer,
      floorsSync,
      cropSync: () => crop,
      setCropSync: next => {
        crop = next
      },
      sideSync: () => side,
      setSideSync: next => {
        side = next
      },
      eyeSelectionSync: () => eyeSelection,
      setEyeSelectionSync: next => {
        eyeSelection = next
      },
      isolatedHandsSync: () => crop === 'handPair' && (currentStage?.cropDepth ?? 0) > 0,
      comparingSync: () => comparing,
      setComparingSync: next => {
        comparing = next
      },
      compareKeySync: () => compareKey,
      setCompareKeySync: next => {
        compareKey = next
      },
      lastShakeKickSync: () => lastShakeKick,
      clearShakeKickSync: () => {
        lastShakeKick = undefined
      },
    })
  })

export const layer = Layer.effect(Stage, make())

export const layerWith = (backend: StageBackend) => Layer.effect(Stage, make(backend))
