import * as Cache from 'effect/Cache'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import type {EngineRuntime as LoadedRuntime} from '../types/engine.ts'
import * as AssetStore from './AssetStore.ts'

export class EngineLoadError extends Schema.TaggedError<EngineLoadError>()('EngineLoadError', {
  cause: Schema.Defect(),
}) {
  override get message() {
    return 'Cannot load the character model.'
  }
}

export class EngineRuntime extends Context.Service<
  EngineRuntime,
  {
    readonly load: Effect.Effect<LoadedRuntime, AssetStore.AssetMissing | EngineLoadError>
    readonly progress: Stream.Stream<number>
  }
>()('exh/engine/EngineRuntime') {}

const make = Effect.gen(function* () {
  const assets = yield* AssetStore.AssetStore
  const progress = yield* Effect.acquireRelease(PubSub.sliding<number>(1), PubSub.shutdown)
  const report = (fraction: number) => {
    PubSub.publishUnsafe(progress, fraction)
  }

  const loadModel = Effect.gen(function* () {
    yield* assets.tables
    const files = yield* Effect.all(
      {
        bytes: assets.packageFile('epic/form-v1.bin'),
        skin: assets.packageFile('posing/skin-v1.bin'),
      },
      {concurrency: 'unbounded'},
    )
    return yield* Effect.tryPromise({
      try: async signal => {
        signal.throwIfAborted()
        const [{loadEpic}, {loadPoseSkin}, {loadEpicPresets}, {loadAthleticBody}] = await Promise.all([
          import('../epic/index.ts'),
          import('../posing/skin.ts'),
          import('../presets/epic.ts'),
          import('../epic/definition.ts'),
        ])
        signal.throwIfAborted()
        const poseSkin = await loadPoseSkin({bytes: files.skin, signal})
        const root = await loadEpic({
          native: false,
          bytes: files.bytes,
          poseSkin,
          onProgress: f => report(f * 0.59),
        })
        signal.throwIfAborted()
        if (typeof window !== 'undefined') {
          await Promise.all([
            root.enableReference(),
            !location.pathname.endsWith('/lab.html') && root.enableHead({onProgress: f => report(0.59 + f * 0.39)}),
          ])
        }
        report(1)
        const [library, athletic] = await Promise.all([loadEpicPresets(root, {signal}), loadAthleticBody(root)])
        return {root, library, athletic}
      },
      catch: cause => new EngineLoadError({cause}),
    })
  })

  // One load that every caller shares; a failure is forgotten at once, so the next call tries again.
  const models = yield* Cache.makeWith((_: 'model') => loadModel, {
    capacity: 1,
    timeToLive: exit => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero),
  })
  const load = Cache.get(models, 'model').pipe(Effect.withSpan('EngineRuntime.load'))

  return EngineRuntime.of({load, progress: Stream.fromPubSub(progress)})
})

export const layer = Layer.effect(EngineRuntime, make)
