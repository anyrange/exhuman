import assert from 'node:assert/strict'
import test from 'node:test'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as Stage from '../../src/host/Stage.ts'

function makeFakeStage(overrides = {}) {
  const calls = []
  let disposed = false
  let surfaceReadyPromise = Promise.resolve()
  const floorMesh = {visible: true}
  const studio = {
    assetId: undefined,
    attach(id, bytes) {
      calls.push(['studio.attach', id, bytes ? bytes.length : null])
      this.assetId = id
    },
  }
  const wardrobe = {
    async importGLB(bytes, opts) {
      calls.push(['wardrobe.importGLB', opts.slot, opts.fit, bytes.length])
      if (overrides.failSlot === opts.slot) throw Error('bad glb')
    },
    removeImport(slot) {
      calls.push(['wardrobe.removeImport', slot])
    },
  }
  const rawStage = {
    renderer: {
      capabilities: {maxTextureSize: 4096},
    },
    orbit: {
      getDistance: () => overrides.orbitDistance ?? 5,
    },
    baseDistance: overrides.baseDistance ?? 5,
    cropDepth: overrides.cropDepth ?? 0,
    cropGate: overrides.cropGate ?? 0,
    floor: {floor: floorMesh},
    floors: [floorMesh],
    figure: {
      surface: {
        overrides: {
          async restore(attachments, readAsset, maxSize) {
            calls.push(['overrides.restore', Object.keys(attachments), maxSize])
            if (overrides.readOverrideId) await readAsset(overrides.readOverrideId)
            if (overrides.failOverrides) throw Error('override boom')
          },
        },
        library: {
          ready: () => surfaceReadyPromise,
        },
      },
      studio,
      wardrobe,
    },
    update(frame, look, fit, contactOnly) {
      calls.push(['stage.update', frame.tag, look.light, fit, contactOnly])
    },
    render(opts) {
      calls.push(['stage.render', opts ?? null])
    },
    previewSurface(surface) {
      calls.push(['stage.previewSurface', surface.positions.length])
    },
    setOptics(optics) {
      calls.push(['stage.setOptics', optics])
    },
    setProjection(ortho) {
      calls.push(['stage.setProjection', ortho])
    },
    clearComparison() {
      calls.push(['stage.clearComparison'])
    },
    frame() {
      calls.push(['stage.frame'])
    },
    dispose() {
      disposed = true
      calls.push(['stage.dispose'])
    },
  }
  const view = {
    focus(crop, angle, animated, side) {
      calls.push(['view.focus', crop, angle, animated, side])
    },
    orient(id, animated) {
      calls.push(['view.orient', id, animated])
    },
    restore(vp) {
      calls.push(['view.restore', vp])
    },
    save(crop, side) {
      calls.push(['view.save', crop, side])
      return {position: [0, 1, 3], target: [0, 1, 0], crop, side}
    },
    stop() {
      calls.push(['view.stop'])
    },
    dispose() {
      calls.push(['view.dispose'])
    },
  }
  return {
    rawStage,
    view,
    calls,
    isDisposed: () => disposed,
    setSurfaceReadyPromise(promise) {
      surfaceReadyPromise = promise
    },
  }
}

function makeLayer(backend, assetMap = {}) {
  const assets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.succeed({}),
      packageFile: key => Effect.fail(new AssetStore.AssetMissing({key, cause: Error('missing')})),
      get: id =>
        Object.hasOwn(assetMap, id)
          ? Effect.succeed(assetMap[id])
          : Effect.fail(new AssetStore.AttachmentError({operation: 'get', cause: Error(`missing ${id}`)})),
      put: () => Effect.succeed({id: 'put-1', name: 'x.bin'}),
    }),
  )
  return Stage.layerWith(backend).pipe(Layer.provideMerge(Layer.mergeAll(assets, EngineClock.layer)))
}

test('Stage manages mount lifecycle, explicit readiness Latch, surfaceReady, and scoped disposal teardown', async () => {
  const first = makeFakeStage()
  const second = makeFakeStage()
  let count = 0
  const backend = {
    async createStage() {
      return ++count === 1 ? first.rawStage : second.rawStage
    },
    createView(stage) {
      return stage === first.rawStage ? first.view : second.view
    },
  }

  let releaseSurface
  first.setSurfaceReadyPromise(
    new Promise(resolve => {
      releaseSurface = resolve
    }),
  )

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const events = []

      assert.equal(stage.isMountedSync(), false)
      assert.equal((yield* stage.status).mounted, false)

      // ready waits on mountedLatch AND surfaceReady without polling or sleeps.
      const readyFiber = yield* Effect.forkChild(stage.ready.pipe(Effect.tap(() => Effect.sync(() => events.push('ready')))))
      yield* Effect.yieldNow
      assert.deepEqual(events, [])

      yield* stage.mount({}, {engine: 'epic'})
      yield* Effect.yieldNow
      // Still waiting for surface.library.ready().
      assert.deepEqual(events, [])
      assert.equal(stage.isMountedSync(), true)
      assert.equal((yield* stage.status).engine, 'epic')

      releaseSurface()
      yield* Fiber.join(readyFiber)
      assert.deepEqual(events, ['ready'])

      // Remounting for another engine disposes the previous view and stage cleanly.
      yield* stage.mount({}, {engine: 'momentum'})
      assert.equal(first.isDisposed(), true)
      assert.deepEqual(first.calls.slice(-2), [['view.dispose'], ['stage.dispose']])
      assert.equal((yield* stage.status).engine, 'momentum')
    }).pipe(Effect.provide(makeLayer(backend))),
  )

  // Scope exit disposes the currently mounted stage and view.
  assert.equal(second.isDisposed(), true)
  assert.deepEqual(second.calls.slice(-2), [['view.dispose'], ['stage.dispose']])
})

test('Stage rolls back partial mount when createView fails without leaking the created WebGL stage', async () => {
  const created = makeFakeStage()
  const backend = {
    async createStage() {
      return created.rawStage
    },
    createView() {
      throw Error('cameraTools failed')
    },
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const err = yield* Effect.flip(stage.mount({}, {engine: 'epic'}))
      assert.equal(err._tag, 'StageError')
      assert.equal(err.reason, 'mountFailed')
      assert.ok(!err.message.includes('cameraTools failed'), 'StageError message must not leak raw cause text')
      assert.equal(created.isDisposed(), true)
      assert.equal(stage.isMountedSync(), false)
    }).pipe(Effect.provide(makeLayer(backend))),
  )
})

test('Stage owns camera framing, crop/side/eyeSelection, isolatedHands, viewpoint apply, and pose reframing', async () => {
  const fake = makeFakeStage({cropDepth: 0.4, orbitDistance: 4.8, baseDistance: 5})
  const backend = {
    async createStage() {
      return fake.rawStage
    },
    createView() {
      return fake.view
    },
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      yield* stage.mount({}, {engine: 'epic'})

      stage.setSideSync('right')
      stage.setEyeSelectionSync('left')

      // Eyes crop uses eyeSelection; head/full use 'front'; feet/hands use 'threeQuarter'.
      stage.camera.focus('eyes', {animated: false})
      assert.deepEqual(fake.calls.at(-1), ['view.focus', 'eyes', 'front', false, 'left'])
      assert.deepEqual(stage.camera.save(), {position: [0, 1, 3], target: [0, 1, 0], crop: 'eyes', side: 'left'})

      stage.camera.focus('feet', {animated: false})
      assert.deepEqual(fake.calls.at(-1), ['view.focus', 'feet', 'threeQuarter', false, 'right'])

      // isolatedHands is true only when crop === 'handPair' and cropDepth > 0.
      assert.equal(stage.isolatedHandsSync(), false)
      stage.camera.focus('handPair', {animated: false})
      assert.equal(stage.isolatedHandsSync(), true)

      // Comparing mode + focus('full') stops tween and frames instead of calling view.focus.
      stage.setComparingSync(true)
      stage.camera.focus('full', {animated: false})
      assert.deepEqual(fake.calls.slice(-2), [['view.stop'], ['stage.frame']])

      // clearComparison delegates to raw stage and resets comparing flag.
      stage.clearComparison()
      assert.equal(stage.comparingSync(), false)
      assert.deepEqual(fake.calls.at(-1), ['stage.clearComparison'])

      // Pose reframing: full crop at >= 0.9 * baseDistance reframes full.
      stage.camera.reframeAfterPose(false)
      assert.deepEqual(fake.calls.at(-1), ['view.focus', 'full', 'front', true, 'right'])

      // Viewpoint before/after draw updates crop/side and restores camera.
      const vp = {position: [1, 2, 3], target: [0, 1, 0], crop: 'eyes', side: 'right'}
      stage.camera.applyViewpointBeforeDraw(vp)
      assert.equal(stage.cropSync(), 'eyes')
      assert.equal(stage.eyeSelectionSync(), 'right')
      stage.camera.applyViewpointAfterDraw(vp, false)
      assert.deepEqual(fake.calls.at(-1), ['view.restore', vp])

      // Present and optics stay plain synchronous calls.
      stage.present({tag: 'f1'}, {light: 'daylight'}, {fit: true})
      assert.deepEqual(fake.calls.at(-1), ['stage.update', 'f1', 'daylight', true, false])
      stage.setOptics({focal: 85})
      stage.setProjection(true)
      assert.deepEqual(fake.calls.slice(-2), [
        ['stage.setOptics', {focal: 85}],
        ['stage.setProjection', true],
      ])
    }).pipe(Effect.provide(makeLayer(backend))),
  )
})

test('Stage.attach restores overrides, studio groom, and GLB imports via AssetStore with partial-failure rollback safety', async () => {
  const fake = makeFakeStage({failSlot: 'bottom'})
  const backend = {
    async createStage() {
      return fake.rawStage
    },
    createView() {
      return fake.view
    },
  }
  const assets = {
    'groom-1': new Uint8Array([1, 2, 3, 4]),
    'outer-1': new Uint8Array([5, 6, 7]),
    'bottom-bad': new Uint8Array([8, 9]),
    'bottom-ok': new Uint8Array([10, 11, 12]),
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      yield* stage.mount({}, {engine: 'epic'})

      // Initial attach fails on 'bottom'; 'outer' succeeded and is tracked, while 'bottom' is NOT marked active.
      const err = yield* Effect.flip(
        stage.attach({
          attachments: {
            groom: {id: 'groom-1', name: 'wig.hai'},
            outer: {id: 'outer-1', name: 'coat.glb', fit: 'anchor'},
            bottom: {id: 'bottom-bad', name: 'bad.glb', fit: 'auto'},
          },
        }),
      )
      assert.equal(err._tag, 'StageError')
      assert.equal(err.reason, 'attachFailed')
      assert.equal(fake.rawStage.figure.studio.assetId, 'groom-1')
      assert.equal(fake.rawStage.imports.outer.id, 'outer-1')
      assert.equal(fake.rawStage.imports.bottom, undefined)

      // Rolling back to a state without 'outer' and 'groom' cleanly removes them without touching 'bottom'.
      fake.calls.length = 0
      yield* stage.attach({attachments: {}})
      assert.equal(fake.rawStage.figure.studio.assetId, undefined)
      assert.equal(fake.rawStage.imports.outer, null)
      assert.deepEqual(fake.calls, [
        ['overrides.restore', [], 4096],
        ['studio.attach', undefined, null],
        ['wardrobe.removeImport', 'outer'],
      ])
    }).pipe(Effect.provide(makeLayer(backend, assets))),
  )
})

test('Stage.waitForLayout uses EngineClock frames and cancels cleanly on fiber interruption', async t => {
  const scheduled = []
  const canceled = []
  globalThis.requestAnimationFrame = fn => {
    scheduled.push(fn)
    return scheduled.length
  }
  globalThis.cancelAnimationFrame = id => canceled.push(id)
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })

  const fake = makeFakeStage()
  const backend = {
    async createStage() {
      return fake.rawStage
    },
    createView() {
      return fake.view
    },
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const done = yield* Deferred.make()
      const waiter = yield* Effect.forkChild(
        stage.waitForLayout.pipe(Effect.andThen(Deferred.succeed(done, true))),
      )
      yield* Effect.yieldNow
      assert.equal(scheduled.length, 1)
      scheduled[0](16)
      yield* Effect.yieldNow
      assert.equal(scheduled.length, 2)
      scheduled[1](32)
      assert.equal(yield* Deferred.await(done), true)
      yield* Fiber.join(waiter)

      // Interrupting mid-wait cancels the pending frame handle.
      const interrupted = yield* Effect.forkChild(stage.waitForLayout)
      yield* Effect.yieldNow
      assert.equal(scheduled.length, 3)
      yield* Fiber.interrupt(interrupted)
      assert.ok(canceled.includes(3))
    }).pipe(Effect.provide(makeLayer(backend))),
  )
})
