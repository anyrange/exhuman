// @needs-assets
import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as EngineRuntime from '../../src/host/EngineRuntime.ts'

test('AssetStore and EngineRuntime load the real character model and solve synchronously', async () => {
  const layer = EngineRuntime.layer.pipe(Layer.provideMerge(AssetStore.layer))

  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const assets = yield* AssetStore.AssetStore
      const runtime = yield* EngineRuntime.EngineRuntime

      const tables = yield* assets.tables
      assert.equal(typeof tables, 'object')
      assert.ok(Object.keys(tables).length > 0)

      // Concurrent load calls share one in-flight load and return the same runtime bundle.
      const [first, second] = yield* Effect.all([runtime.load('epic'), runtime.load('epic')], {
        concurrency: 'unbounded',
      })
      assert.equal(first, second)
      assert.equal(first.root.engine, 'epic')
      assert.equal(first.root.vertexCount, 54412)
      assert.ok(first.library)
      return first
    }).pipe(Effect.provide(layer)),
  )

  const [{stateFor}, {calculate}] = await Promise.all([
    import('../../src/app/runtime.ts'),
    import('../../src/app/models.ts'),
  ])
  await result.root.enableReference()
  const state = stateFor('asian', 'epic', result.library)
  const frame = calculate(result.root, state)
  assert.equal(frame.positions.length, 54412 * 3)
  assert.ok(Number.isFinite(frame.stature) && frame.stature > 100)
})
