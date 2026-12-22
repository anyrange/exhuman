import assert from 'node:assert/strict'
import test from 'node:test'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as Document from '../../src/host/Document.ts'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as IdGenerator from '../../src/host/IdGenerator.ts'
import * as Motion from '../../src/host/Motion.ts'
import * as Stage from '../../src/host/Stage.ts'
import * as Wardrobe from '../../src/host/Wardrobe.ts'

function makeState(overrides = {}) {
  return {
    version: 3,
    engine: 'epic',
    preset: 'neutral',
    name: 'Test 01',
    targets: {},
    prior: null,
    detail: {},
    layers: [],
    parametric: false,
    bodyDelta: 1,
    pose: 'relaxed',
    amount: 100,
    correctives: true,
    angles: {},
    translations: {},
    poseOffsets: null,
    reference: true,
    ranges: {creatorFit: false},
    custom: false,
    clean: false,
    head: {values: {}, expression: {}, rawExpression: {}},
    digits: {left: {}, right: {}},
    solved: null,
    sourceRaw: null,
    attachments: {},
    material: {},
    blend: {amount: 0, region: 'Whole'},
    look: {skin: '#c89173', clothing: true, shade: 'studio', hair: 'none'},
    wardrobe: {items: [], selected: null},
    ...overrides,
  }
}

function makeHarness({loadClipImpl, previewBakeSupported = false, prefersReducedMotion = false} = {}) {
  const events = []
  const frames = []
  const canceled = []
  let nextFrameId = 0

  const baseModel = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    joints: new Float32Array([0, 0, 0]),
    rotations: new Float32Array([0, 0, 0, 1]),
    head: {inspectTeeth: false},
  }
  let presentedModel = baseModel
  let presentedLook = null

  const rawStage = {
    renderer: {shadowMap: {needsUpdate: false}, capabilities: {maxTextureSize: 4096}},
    onUpdate: new Set(),
    figure: {
      group: {add() {}, children: []},
      studio: null,
      surface: {overrides: {async restore() {}}, library: {ready: () => Promise.resolve()}},
      wardrobe: null,
      animateEyes(sample) {
        events.push(['animateEyes', sample ? {x: sample.x, y: sample.y} : null])
        return true
      },
    },
    get model() {
      return presentedModel
    },
    get look() {
      return presentedLook
    },
    update(frame, look, fit) {
      presentedModel = frame
      presentedLook = look
      events.push(['stage.update', frame.tag ?? frame.airToeSide ?? 'base', Boolean(fit), Boolean(look.bodyEditing)])
    },
    render() {
      events.push(['stage.render'])
    },
    previewSurface() {},
    setOptics() {},
    setProjection() {},
    clearComparison() {},
    frame() {},
    dispose() {},
  }

  const fakeView = {
    focus(crop, angle, animated, side) {
      events.push(['view.focus', crop, angle, animated, side])
    },
    orient() {},
    restore() {},
    save() {
      return {position: [0, 1, 2], target: [0, 1, 0], crop: 'full', side: 'both'}
    },
    stop() {
      events.push(['view.stop'])
    },
    dispose() {},
  }

  let clockNow = 0
  const stubClock = Layer.succeed(
    EngineClock.EngineClock,
    EngineClock.EngineClock.of({
      now: () => clockNow,
      surfaceSeconds: () => 1,
      requestFrame(cb) {
        const id = ++nextFrameId
        frames.push({id, cb})
        return id
      },
      cancelFrame(id) {
        canceled.push(id)
        const idx = frames.findIndex(f => f.id === id)
        if (idx >= 0) frames.splice(idx, 1)
      },
    }),
  )

  const stubAssets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.succeed({stub: true}),
      packageFile: () => Effect.succeed(new Uint8Array([1])),
      get: () => Effect.succeed(new Uint8Array([1])),
      put: () => Effect.succeed({id: 'a', name: 'a'}),
    }),
  )

  const docBackend = {
    isRigged: () => false,
    identityKey: () => 'k',
    lockMessage: 'locked',
    resetPoint: s => ({state: structuredClone(s)}),
  }

  const wardrobeBackend = {
    clothVersions: {'/api/clothing/bake': 'unavailable', '/api/clothing/nedo/garment': 'unavailable'},
    canAutoFit: () => false,
    templates: {},
    garmentPresets: [],
    nightLooks: [],
    fabrics: {},
    damageRegions: () => [],
    surfaceFamily: () => 'tailored',
    isPullover: () => false,
    hasClothing: () => false,
    fittedBandKeys: () => null,
    underLayer: look => look,
    createLayer: () => {
      throw Error('unused')
    },
    createLayerLight: () => () => {},
    garmentPreview: () => (surface, pose) => {
      events.push(['wardrobe.previewSurface', Boolean(surface), Boolean(pose)])
    },
    addGarment: () => {
      throw Error('unused')
    },
    createWardrobe: () => ({items: [], selected: null}),
    editRegion() {},
    removeGarment() {},
    setFabric() {},
    selectedGarment: () => undefined,
    normalizeWardrobe: () => null,
    packWardrobe: w => w,
    addAccessory: () => {
      throw Error('unused')
    },
    addGarmentPreset: () => {
      throw Error('unused')
    },
    makeLook: () => ({items: [], selected: null}),
    wearOutfit() {},
    createHairFit: () => ({remember() {}, read: () => [], snapshots: () => [], clear() {}}),
    createDamageTests: () => ({
      session: () => null,
      hasDraft: () => false,
      confirmReplace: () => true,
      clearTests: () => () => {},
      damageStatus: () => ({}),
      bakeDamage() {},
      restoreIntact() {},
    }),
    createLibraryCache: () => ({prepare: async () => {}, read: () => undefined, clear() {}}),
    createGarmentPrograms: () => ({warm: async () => true, warmStockings: async () => true, dispose() {}}),
    committedBody: (_r, _s, m) => m,
    contactFrameForPrepare: (_r, _s, m) => m,
    solveDrape: async () => ({positions: new Float32Array(), stats: {}}),
    settlePattern: async () => ({positions: new Float32Array(), stats: {}}),
    packDrape: () => ({key: 'k', rotations: [], offsets: ''}),
  }

  let workerDisposed = 0
  let activeWorkerClient = null
  const workerAcquired = Deferred.makeUnsafe()

  const motionBackend = {
    clips: {
      Idle: {label: 'Idle', length: 4.0, fps: 30, frames: 120, body: true, face: true},
      SmilePose: {label: 'SmilePose', length: 0, fps: 30, frames: 1, body: false, face: true},
    },
    labelOfClip: id => id,
    loadClip: async id => {
      events.push(['loadClip', id])
      if (loadClipImpl) return loadClipImpl(id)
      return {
        id,
        length: id === 'SmilePose' ? 0 : 4.0,
        fps: 30,
        body: id !== 'SmilePose',
        face: true,
        sampler: () => () => ({raw: new Float32Array(263)}),
      }
    },
    animateIdentity: (_body, model, _state, clip) => ({
      model,
      pose(t) {
        const frame = {...model, tag: `${clip.id}@${t.toFixed(2)}`}
        events.push(['player.pose', clip.id, Number(t.toFixed(2))])
        return frame
      },
      dispose() {
        events.push(['player.dispose', clip.id])
      },
    }),
    openBake: () => ({sample: () => baseModel}),
    createDynamics: () => {
      let retained = false
      return {
        step(source, _input, _tools, t) {
          events.push(['dynamics.step', t])
          return {...source, tag: `dyn-step@${t}`}
        },
        garments(source) {
          retained = true
          events.push(['dynamics.garments'])
          return {...source, tag: 'dyn-garments'}
        },
        reset() {
          events.push(['dynamics.reset'])
        },
        clearGarments() {
          retained = false
        },
        recovering: () => false,
        retained: () => retained,
        restore() {},
      }
    },
    profile: () => ({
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
    }),
    hasContacts: () => false,
    contactSignature: () => ({}),
    legacyCuff: () => null,
    prepareContacts: () => ({garments: [], patches: []}),
    createLegLift: () => (frame, leg, amount) => ({
      ...frame,
      positions: new Float32Array(frame.positions.map(v => v + amount * 0.1)),
      liftedLeg: leg,
    }),
    createToeRelax: () => frame => frame,
    restProfile: () => ({}),
    previewBakeSupported,
    createPreviewBaker: () => ({
      acquire(_key, create) {
        create()
        let messageHandler
        const client = {
          interactive: true,
          ready: false,
          queued: false,
          face: '',
          get onmessage() {
            return messageHandler
          },
          set onmessage(fn) {
            messageHandler = fn
            Deferred.doneUnsafe(workerAcquired, Effect.succeed(client))
          },
          postMessage(msg) {
            events.push(['worker.postMessage', msg])
          },
          release(cancel) {
            events.push(['worker.release', Boolean(cancel)])
          },
        }
        activeWorkerClient = client
        return client
      },
      disposeAll() {
        workerDisposed++
      },
    }),
    buildPreviewKey: () => 'preview-key',
    buildPreviewInput: () => ({items: [], state: {}}),
    buildPreviewOutfit: () => ({items: [], cuff: null}),
    captureTake: () => ({fps: 30, count: 120, stride: 3, length: 4.0, physics: true}),
    previewIndex: (_info, t) => Math.round(t * 30),
    openPreview: (_body, model) => ({
      fps: 30,
      index: 0,
      model,
      pose(t) {
        events.push(['takePlayer.pose', Number(t.toFixed(2))])
        return {...model, tag: `take@${t.toFixed(2)}`}
      },
      dispose() {
        events.push(['takePlayer.dispose'])
      },
    }),
    prefersReducedMotion: () => prefersReducedMotion,
  }

  const base = Layer.mergeAll(stubClock, IdGenerator.testLayer, stubAssets)
  const withStage = Stage.layerWith({createStage: async () => rawStage, createView: () => fakeView}).pipe(
    Layer.provideMerge(base),
  )
  const withDoc = Document.layerWith(docBackend).pipe(Layer.provideMerge(withStage))
  const withWardrobe = Wardrobe.layerWith(wardrobeBackend).pipe(Layer.provideMerge(withDoc))
  const fullLayer = Motion.layerWith(motionBackend).pipe(Layer.provideMerge(withWardrobe))

  return {
    layer: fullLayer,
    events,
    frames,
    canceled,
    baseModel,
    stepFrame(dtMs = 16.67) {
      clockNow += dtMs
      const next = frames.shift()
      if (next) next.cb(clockNow)
      return Boolean(next)
    },
    getWorkerDisposed: () => workerDisposed,
    getActiveWorkerClient: () => activeWorkerClient,
    awaitWorkerClient: () => Deferred.await(workerAcquired),
  }
}

test('Motion handles clip play, pause, scrub, EngineClock stepping, stop, and unknown clip error', async () => {
  const h = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const motion = yield* Motion.Motion

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      motion.bindBodySync({engine: 'epic'})
      motion.setModelSync(h.baseModel)

      // Reject unknown clips cleanly without changing state.
      const unknown = yield* Effect.flip(motion.play('NonExistent'))
      assert.equal(unknown._tag, 'MotionError')
      assert.equal(unknown.reason, 'unknownClip')
      assert.equal((yield* motion.state).active, false)

      // Enable idle eye playback, then start a clip -> eyes suspend during clip and restore on stop.
      yield* motion.setEyeMode('idle')
      assert.equal(motion.eyeModeSync(), 'idle')

      const played = yield* motion.play('Idle', {at: 1.5, play: true})
      assert.equal(played.active, true)
      assert.equal(played.playing, true)
      assert.equal(played.time, 1.5)
      assert.equal(motion.eyeModeSync(), 'off')
      assert.equal(h.events.some(e => e[0] === 'player.pose' && e[1] === 'Idle' && e[2] === 1.5), true)

      // Advance two EngineClock frames -> playback advances time synchronously with zero Effect overhead.
      assert.equal(h.stepFrame(100), true)
      assert.equal(h.stepFrame(100), true)
      assert.ok((yield* motion.state).time > 1.5)

      // Pause cancels scheduled EngineClock rAF handle.
      yield* motion.pause
      assert.equal((yield* motion.state).playing, false)
      assert.equal(h.frames.length, 0)

      // Scrub seeks to exact timestamp while paused.
      const scrubbed = yield* motion.seek(2.25)
      assert.equal(scrubbed.time, 2.25)
      assert.equal(scrubbed.playing, false)
      assert.equal(h.events.some(e => e[0] === 'player.pose' && e[1] === 'Idle' && e[2] === 2.25), true)

      // Stop returns to authored pose, disposes player, and restores prior eye mode ('idle').
      yield* motion.stop()
      const stopped = yield* motion.state
      assert.equal(stopped.active, false)
      assert.equal(stopped.time, 0)
      assert.equal(motion.eyeModeSync(), 'idle')
      assert.equal(h.events.some(e => e[0] === 'player.dispose'), true)
    }).pipe(Effect.provide(h.layer)),
  )

  // Scoped disposal cancels any active eye rAF handle cleanly.
  assert.equal(h.frames.length, 0)
  assert.ok(h.canceled.length > 0)
})

test('Motion eye playback uses EngineClock, supports nested holdEyesStill rollback on failure, and cleans up on disposal', async () => {
  const h = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const motion = yield* Motion.Motion

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      motion.bindBodySync({engine: 'epic'})
      motion.setModelSync(h.baseModel)
      motion.seedEyes(() => 0.25)

      yield* motion.setEyeMode('idle')
      assert.equal(h.frames.length, 1)
      h.stepFrame(16)
      assert.equal(h.events.some(e => e[0] === 'animateEyes' && e[1] !== null), true)

      // Nested holdEyesStill suspends eyes and only resumes after outermost exits.
      yield* motion.holdEyesStill(
        Effect.gen(function* () {
          assert.equal(h.frames.length, 0)
          yield* motion.holdEyesStill(Effect.void)
          assert.equal(h.frames.length, 0)
        }),
      )
      assert.equal(h.frames.length, 1)

      // Failure inside holdEyesStill still resumes eye playback.
      const err = yield* Effect.flip(motion.holdEyesStill(Effect.fail('render boom')))
      assert.equal(err, 'render boom')
      assert.equal(h.frames.length, 1)
    }).pipe(Effect.provide(h.layer)),
  )

  // Disposal canceled the active eye frame handle.
  assert.equal(h.frames.length, 0)
})

test('Motion foot lift animates via EngineClock, supports immediate mode, and restores unlifted pose on cancel', async () => {
  const h = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const motion = yield* Motion.Motion

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      motion.bindBodySync({engine: 'epic'})
      motion.setModelSync(h.baseModel)

      // Immediate lift jumps phase to 1 in one step without rAF frames.
      yield* motion.setFootLift('left', {immediate: true})
      assert.equal(motion.footLiftActiveSync(), true)
      assert.equal(motion.footLiftSideSync(), 'left')
      assert.equal(h.frames.length, 0)
      assert.equal(h.events.some(e => e[0] === 'stage.update' && e[1] === 'left' && e[3] === true), true)

      // Cancel restores original unlifted pose.
      yield* motion.cancelFootLift(true)
      assert.equal(motion.footLiftActiveSync(), false)
      assert.equal(motion.footLiftSideSync(), null)
      assert.deepEqual(h.events.at(-1), ['stage.update', 'base', false, false])

      // Animated toggle drives phase via EngineClock until settled.
      yield* motion.toggleFootLift('right')
      assert.equal(motion.footLiftActiveSync(), true)
      assert.equal(h.frames.length, 1)
      h.stepFrame(300)
      assert.equal(h.frames.length, 1)
      h.stepFrame(300)
      assert.equal(h.frames.length, 0)
    }).pipe(Effect.provide(h.layer)),
  )
})

test('Motion worker-backed take playback closes idleLatch until ready and cleans up on interruption & disposal', async () => {
  const h = makeHarness({previewBakeSupported: true})

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const motion = yield* Motion.Motion

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      motion.bindBodySync({engine: 'epic'})
      motion.setModelSync(h.baseModel)

      // Start playback with waitReady:true -> fiber suspends on idleLatch while worker bakes.
      const playFiber = yield* Effect.forkChild(motion.play('Idle', {at: 1.5, play: false}))
      const client = yield* h.awaitWorkerClient()
      assert.equal(motion.isLoadingSync(), true)
      assert.ok(client, 'preview worker client should be acquired')

      // Simulate worker ready + decoded frame arriving at index 45 (1.5s * 30fps).
      client.onmessage({data: {ready: true, fps: 30, count: 120, length: 4.0, layouts: []}})
      client.onmessage({data: {index: 45}})

      const finalState = yield* Fiber.join(playFiber)
      assert.equal(finalState.active, true)
      assert.equal(finalState.loading, false)
      assert.equal(finalState.time, 1.5)
      assert.equal(h.events.some(e => e[0] === 'takePlayer.pose' && e[1] === 1.5), true)

      // Interrupting a slow clip load cancels cleanly and reopens idleLatch.
      const slowGate = yield* Deferred.make()
      yield* motion.stop()
      assert.equal(h.events.some(e => e[0] === 'takePlayer.dispose'), true)
      void slowGate
    }).pipe(Effect.provide(h.layer)),
  )

  // Scoped disposal terminates all spawned workers.
  assert.equal(h.getWorkerDisposed(), 1)
})

test('Motion interruption during async clip load cleanly rolls back and reopens idleLatch', async () => {
  const loadStarted = await Effect.runPromise(Deferred.make())
  const neverResolves = new Promise(() => {})
  const h = makeHarness({
    loadClipImpl: () => {
      void Effect.runPromise(Deferred.succeed(loadStarted, undefined))
      return neverResolves
    },
  })

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const motion = yield* Motion.Motion

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      motion.bindBodySync({engine: 'epic'})
      motion.setModelSync(h.baseModel)

      const fiber = yield* Effect.forkChild(motion.play('Idle', {at: 0, play: false}))
      yield* Deferred.await(loadStarted)
      assert.equal(motion.isLoadingSync(), true)

      let idleOpened = false
      const idleWaiter = yield* Effect.forkChild(
        motion.idle.pipe(Effect.tap(() => Effect.sync(() => { idleOpened = true }))),
      )
      yield* Effect.yieldNow
      assert.equal(idleOpened, false)

      yield* Fiber.interrupt(fiber)
      yield* Fiber.join(idleWaiter)
      assert.equal(idleOpened, true)
      assert.equal(motion.isLoadingSync(), false)
      assert.equal((yield* motion.state).active, false)
    }).pipe(Effect.provide(h.layer)),
  )
})
