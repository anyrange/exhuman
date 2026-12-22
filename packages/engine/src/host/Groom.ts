import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as SubscriptionRef from 'effect/SubscriptionRef'
import type {Collider} from '../types/strands.ts'
import type {ContactField, InstalledEpicGroom, ScalpField, StudioGroom, StyledGroom} from '../types/hair.ts'
import type {LockSessionStatus} from '../types/hair-locks.ts'
import type {Look} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
import * as Stage from './Stage.ts'

export const DEFAULT_SETTLE_SECONDS = 3.6

export type GroomErrorReason = 'prepareFailed' | 'settleFailed' | 'listFailed' | 'invalidGroom'

export class GroomError extends Schema.TaggedError<GroomError>()('GroomError', {
  reason: Schema.Literals(['prepareFailed', 'settleFailed', 'listFailed', 'invalidGroom']),
  cut: Schema.optional(Schema.String),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'prepareFailed':
        return this.cut ? `Cannot prepare hairstyle "${this.cut}".` : 'Cannot prepare hairstyle assets.'
      case 'settleFailed':
        return 'Failed to settle hairstyle simulation.'
      case 'listFailed':
        return 'Cannot list installed hairstyles.'
      case 'invalidGroom':
        return this.cut ? `Invalid hairstyle settings for "${this.cut}".` : 'Invalid hairstyle settings.'
    }
  }
}

export type GroomSettleMode = 'none' | 'strands' | 'hybrid' | 'wind'

export interface GroomSettleOptions {
  readonly seconds?: number | undefined
  readonly force?: boolean | undefined
  readonly pulse?: boolean | undefined
}

export interface GroomSettleResult {
  readonly settled: boolean
  readonly steps: number
  readonly lockBaked: boolean
  readonly mode: GroomSettleMode
}

export interface GroomStatus {
  readonly settling: boolean
  readonly lockPhase: LockSessionStatus['phase']
  readonly mode: GroomSettleMode
}

export interface GroomStrandSolver {
  readonly step: (time: number, shake?: number, inertia?: ArrayLike<number>) => void
  readonly p: Float32Array
  readonly delta: Float32Array
}

export interface GroomLockSolver {
  readonly step: (time: number, shake?: number, inertia?: ArrayLike<number>) => Float32Array
  readonly delta: Float32Array
  readonly fan: Uint8Array
  readonly positions: Float32Array
  readonly stats?: {readonly steps: number} | undefined
}

interface HybridViewHandle {
  readonly applyMotion: (motion: Float32Array | null, fan?: Uint8Array) => void
}

export interface GroomBackend {
  readonly prepareEpicGroom: (cut: string | undefined) => Promise<void>
  readonly installedGrooms: () => Promise<InstalledEpicGroom[]>
  readonly strandDt: number
  readonly lockDt: number
  readonly shakeForce: (time: number) => number
  readonly createStrandSolver: (
    styled: StyledGroom,
    settings: StudioGroom,
    colliders: unknown,
    scalp: ScalpField | null | undefined,
    contact: ContactField | null | undefined,
  ) => GroomStrandSolver
}

export class Groom extends Context.Service<
  Groom,
  {
    readonly prepare: (look: Look) => Effect.Effect<void, GroomError | AssetStore.AssetMissing>
    readonly settle: (options?: GroomSettleOptions) => Effect.Effect<GroomSettleResult, GroomError>
    readonly installed: Effect.Effect<ReadonlyArray<InstalledEpicGroom>, GroomError>
    readonly isSettling: Effect.Effect<boolean>
    readonly status: Effect.Effect<GroomStatus>
    readonly statusChanges: Stream.Stream<GroomStatus>
    readonly isSettlingSync: () => boolean
  }
>()('exh/engine/Groom') {}

function isStepSolver(value: unknown): value is GroomStrandSolver | GroomLockSolver {
  return (
    typeof value === 'object' &&
    value !== null &&
    'step' in value &&
    typeof (value as {step?: unknown}).step === 'function' &&
    'delta' in value &&
    (value as {delta?: unknown}).delta instanceof Float32Array
  )
}

function isLockSolver(value: GroomStrandSolver | GroomLockSolver): value is GroomLockSolver {
  return 'fan' in value && value.fan instanceof Uint8Array
}

function asHybridView(value: unknown): HybridViewHandle | null {
  if (
    typeof value === 'object' &&
    value !== null &&
    'applyMotion' in value &&
    typeof (value as {applyMotion?: unknown}).applyMotion === 'function'
  ) {
    return value as HybridViewHandle
  }
  return null
}

async function loadDefaultBackend(): Promise<GroomBackend> {
  const [epicGroomsMod, dynamicsMod, locksMotionMod] = await Promise.all([
    import('../hair-studio/epic-grooms.ts'),
    import('../hair-studio/dynamics.ts'),
    import('../hair-studio/locks/motion.ts'),
  ])
  return {
    prepareEpicGroom: cut => epicGroomsMod.prepareEpicGroom(cut),
    installedGrooms: () => epicGroomsMod.installedGrooms(),
    strandDt: dynamicsMod.dt,
    lockDt: locksMotionMod.lockDt,
    shakeForce: dynamicsMod.shakeForce,
    createStrandSolver: (styled, settings, colliders, scalp, contact) =>
      dynamicsMod.simulate(styled, settings, (colliders as Collider[]) ?? [], scalp, contact),
  }
}

const make = (providedBackend?: GroomBackend) =>
  Effect.gen(function* () {
    const stage = yield* Stage.Stage
    const assets = yield* AssetStore.AssetStore

    let backend: GroomBackend | undefined = providedBackend

    const statusRef = yield* SubscriptionRef.make<GroomStatus>({
      settling: false,
      lockPhase: 'idle',
      mode: 'none',
    })
    yield* Effect.addFinalizer(() => PubSub.shutdown(statusRef.pubsub))

    const setStatus = (next: GroomStatus) => SubscriptionRef.set(statusRef, next)

    const ensureBackend = Effect.fn('Groom.ensureBackend')(function* (reason: GroomErrorReason, cut?: string) {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new GroomError({reason, ...(cut !== undefined ? {cut} : {}), cause}),
      })
      backend = loaded
      return loaded
    })

    const isSettlingSync = (): boolean => Boolean(stage.rawSync()?.figure?.studio?.settling)

    const prepare = Effect.fn('Groom.prepare')(function* (look: Look) {
      const cut = look.groom?.cut
      if (!cut) return
      yield* assets.tables
      const resolved = yield* ensureBackend('prepareFailed', cut)
      yield* Effect.tryPromise({
        try: () => resolved.prepareEpicGroom(cut),
        catch: cause => new GroomError({reason: 'prepareFailed', cut, cause}),
      })
    })

    const installed: Effect.Effect<ReadonlyArray<InstalledEpicGroom>, GroomError> = Effect.gen(function* () {
      const resolved = yield* ensureBackend('listFailed')
      return yield* Effect.tryPromise({
        try: () => resolved.installedGrooms(),
        catch: cause => new GroomError({reason: 'listFailed', cause}),
      })
    }).pipe(Effect.withSpan('Groom.installed'))

    const settle = Effect.fn('Groom.settle')(function* (options?: GroomSettleOptions) {
      const targetSeconds = options?.seconds ?? DEFAULT_SETTLE_SECONDS
      if (!Number.isFinite(targetSeconds) || targetSeconds < 0) {
        return yield* Effect.fail(new GroomError({reason: 'invalidGroom', cause: undefined}))
      }

      const rawStage = stage.rawSync()
      const studio = rawStage?.figure?.studio
      if (!studio || !studio.root.visible) {
        const lockPhase = studio?.lockStatus?.phase ?? 'idle'
        yield* setStatus({settling: false, lockPhase, mode: 'none'})
        return {settled: true, steps: 0, lockBaked: false, mode: 'none'} satisfies GroomSettleResult
      }

      const wantsLocks = studio.mode === 'Hybrid' || studio.mode === 'Locks'
      let lockBaked = false

      // Drive any scheduled or in-flight lock bake directly via its Promise, bypassing the 125 ms
      // schedule timer and eliminating polling sleeps.
      if (wantsLocks && studio.settling && !studio.locks) {
        yield* setStatus({
          settling: true,
          lockPhase: studio.lockStatus?.phase ?? 'building',
          mode: 'hybrid',
        })
        yield* Effect.tryPromise({
          try: () => Promise.resolve(studio.ensureLocks()),
          catch: cause => new GroomError({reason: 'settleFailed', cause}),
        }).pipe(
          Effect.onError(() =>
            setStatus({
              settling: isSettlingSync(),
              lockPhase: studio.lockStatus?.phase ?? 'error',
              mode: 'hybrid',
            }),
          ),
        )
        lockBaked = true
      }

      const groom = rawStage.look?.groom as StudioGroom | undefined
      if (groom?.wind) {
        yield* setStatus({
          settling: false,
          lockPhase: studio.lockStatus?.phase ?? 'idle',
          mode: 'wind',
        })
        return {settled: false, steps: 0, lockBaked, mode: 'wind'} satisfies GroomSettleResult
      }

      const activeSim = studio.simulation
      const hybrid = asHybridView(studio.hybrid)
      const currentMode: GroomSettleMode = wantsLocks && hybrid ? 'hybrid' : 'strands'

      if (!studio.settling && !options?.force) {
        yield* setStatus({
          settling: false,
          lockPhase: studio.lockStatus?.phase ?? 'idle',
          mode: currentMode,
        })
        return {settled: true, steps: 0, lockBaked, mode: currentMode} satisfies GroomSettleResult
      }

      const resolved = yield* ensureBackend('settleFailed', groom?.cut)
      const usePulse = Boolean(options?.pulse)
      const kick = stage.lastShakeKickSync()

      const stepped = yield* Effect.try({
        try: (): {readonly steps: number; readonly mode: GroomSettleMode} => {
          if (isStepSolver(activeSim)) {
            if (hybrid && isLockSolver(activeSim)) {
              const interval = resolved.lockDt
              const startStep = activeSim.stats?.steps ?? 0
              const totalSteps = Math.max(0, Math.ceil(targetSeconds / interval - 1e-9) - startStep)
              for (let i = 0; i < totalSteps; i++) {
                const clock = (startStep + i) * interval
                activeSim.step(clock, usePulse ? resolved.shakeForce(clock) : 0, clock < 0.09 ? kick : undefined)
              }
              const finalDelta = activeSim.delta.slice()
              const finalFan = activeSim.fan.slice()
              studio.stop()
              stage.clearShakeKickSync()
              hybrid.applyMotion(finalDelta, finalFan)
              studio.render?.(true)
              return {steps: totalSteps, mode: 'hybrid'}
            }

            // When a head-rotation kick started a strand shake and rest geometry is present,
            // step a fresh deterministic StrandSolver from t=0 so the result is independent
            // of how many rAF ticks elapsed before settle() was called.
            const solver =
              kick && studio.styled && groom
                ? resolved.createStrandSolver(
                    studio.styled,
                    groom,
                    studio.colliders ?? [],
                    studio.scalp,
                    studio.contact,
                  )
                : activeSim
            const interval = resolved.strandDt
            const totalSteps = Math.max(0, Math.ceil(targetSeconds / interval - 1e-9))
            for (let i = 0; i < totalSteps; i++) {
              const clock = i * interval
              solver.step(clock, usePulse ? resolved.shakeForce(clock) : 0, clock < 0.09 ? kick : undefined)
            }
            const finalDelta = solver.delta.slice()
            const finalP = 'p' in solver ? solver.p.slice() : undefined
            studio.stop()
            stage.clearShakeKickSync()
            if (studio.view) {
              ;(studio.view.motion.image.data as Float32Array).set(finalDelta)
              studio.view.motion.needsUpdate = true
              if (studio.view.guides.visible && finalP) studio.view.paint(finalP)
            }
            studio.render?.(false)
            return {steps: totalSteps, mode: 'strands'}
          }

          // Background strand worker or explicit forced settle: step a deterministic synchronous
          // strand solver, stop the worker/rAF loop, and apply the settled motion buffers.
          if (studio.styled && groom) {
            const solver = resolved.createStrandSolver(
              studio.styled,
              groom,
              studio.colliders ?? [],
              studio.scalp,
              studio.contact,
            )
            const interval = resolved.strandDt
            const totalSteps = Math.max(0, Math.ceil(targetSeconds / interval - 1e-9))
            for (let i = 0; i < totalSteps; i++) {
              const clock = i * interval
              solver.step(clock, usePulse ? resolved.shakeForce(clock) : 0, clock < 0.09 ? kick : undefined)
            }
            const finalDelta = solver.delta.slice()
            const finalP = solver.p.slice()
            studio.stop()
            stage.clearShakeKickSync()
            if (studio.view) {
              ;(studio.view.motion.image.data as Float32Array).set(finalDelta)
              studio.view.motion.needsUpdate = true
              if (studio.view.guides.visible) studio.view.paint(finalP)
            }
            studio.render?.(false)
            return {steps: totalSteps, mode: 'strands'}
          }

          studio.stop()
          stage.clearShakeKickSync()
          studio.render?.(false)
          return {steps: 0, mode: currentMode}
        },
        catch: cause => new GroomError({reason: 'settleFailed', ...(groom?.cut ? {cut: groom.cut} : {}), cause}),
      }).pipe(
        Effect.onError(() =>
          Effect.sync(() => {
            try {
              studio.stop()
            } catch {
              // Preserve the original settle error if cleanup stop also throws.
            }
          }).pipe(
            Effect.andThen(
              setStatus({
                settling: isSettlingSync(),
                lockPhase: studio.lockStatus?.phase ?? 'idle',
                mode: currentMode,
              }),
            ),
          ),
        ),
      )

      yield* setStatus({
        settling: isSettlingSync(),
        lockPhase: studio.lockStatus?.phase ?? 'idle',
        mode: stepped.mode,
      })

      return {
        settled: !isSettlingSync(),
        steps: stepped.steps,
        lockBaked,
        mode: stepped.mode,
      } satisfies GroomSettleResult
    })

    return Groom.of({
      prepare,
      settle,
      installed,
      isSettling: Effect.sync(isSettlingSync),
      status: SubscriptionRef.get(statusRef),
      statusChanges: SubscriptionRef.changes(statusRef),
      isSettlingSync,
    })
  })

export const layer = Layer.effect(Groom, make())

export const layerWith = (backend: GroomBackend) => Layer.effect(Groom, make(backend))
