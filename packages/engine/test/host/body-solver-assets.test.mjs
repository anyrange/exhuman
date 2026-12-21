// @needs-assets
import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as BodySolver from '../../src/host/BodySolver.ts'
import * as EngineRuntime from '../../src/host/EngineRuntime.ts'
import {stateFor} from '../../src/app/runtime.ts'

const liveLayer = BodySolver.layer.pipe(
  Layer.provideMerge(EngineRuntime.layer),
  Layer.provideMerge(AssetStore.layer),
)

test('BodySolver opens real Epic identity, solves synchronously, computes ranges and measurements CSV', async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const runtime = yield* EngineRuntime.EngineRuntime
      const solver = yield* BodySolver.BodySolver
      const loaded = yield* runtime.load('epic')
      yield* Effect.promise(() => loaded.root.enableReference())
      const state = stateFor('neutral', 'epic', loaded.library)

      const identity = yield* solver.open(state)
      assert.equal(identity.engine, 'epic')
      assert.equal(identity.runtime, loaded)

      const frame = solver.solve(identity, state)
      assert.ok(frame.positions.length > 0)
      assert.ok(frame.joints.length > 0)

      const bounds = solver.ranges(identity, state, frame)
      assert.ok(bounds.length > 0)

      const csv = solver.measurements(identity, state, frame, bounds)
      assert.match(csv, /^"Group","Measurement","Unit"/)
      assert.match(csv, /"Height","cm"/)
    }).pipe(Effect.provide(liveLayer)),
  )
})
