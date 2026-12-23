import assert from 'node:assert/strict'
import test from 'node:test'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as BodySolver from '../../src/host/BodySolver.ts'
import * as Document from '../../src/host/Document.ts'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as EngineRuntime from '../../src/host/EngineRuntime.ts'
import * as EngineSession from '../../src/host/EngineSession.ts'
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
    look: {skin: '#c89173'},
    ...overrides,
  }
}

function makeHarness(hookOverrides = {}, motionOverrides = {}) {
  const events = []
  let failPresent = false
  let failAttachOnce = false

  const root = {
    engine: 'epic',
    controls: [{id: 0, group: 'Global', label: 'Height', metric: true, min: 150, max: 200}],
    poses: {relaxed: 'Relaxed', contrapposto: 'Contrapposto', a: 'A'},
    head: {direct: true, async enableCreator() {}, measure: () => []},
    native: {
      ranges: () => [{min: 150, max: 200}],
    },
    evaluate(targets, pose) {
      return {
        raw: new Float32Array([11, 22, 33]),
        values: [targets[0] ?? 170],
        positions: new Float32Array([0, 0, 0]),
        joints: new Float32Array([0, 1, 0]),
        restJoints: new Float32Array([0, 1, 0]),
        pose,
      }
    },
  }

  const fakeHost = {}
  const fakeRawStage = {
    renderer: {capabilities: {maxTextureSize: 4096}, shadowMap: {needsUpdate: false}},
    onUpdate: new Set(),
    onPosed: new Set(),
    orbit: {getDistance: () => 5},
    baseDistance: 5,
    cropDepth: 0,
    cropGate: 0,
    floor: {floor: {visible: true}},
    floors: [{visible: true}],
    figure: {
      group: {add() {}, children: []},
      surface: {
        overrides: {
          async restore() {
            events.push(['restoreAssets'])
            if (failAttachOnce) {
              failAttachOnce = false
              throw Error('stage boom')
            }
          },
        },
        library: {ready: () => Promise.resolve()},
      },
      studio: null,
      wardrobe: null,
      animateEyes: () => false,
    },
    update(frame, look, fit, _contactOnly, draw) {
      if (failPresent) {
        failPresent = false
        throw Error('present boom')
      }
      if (look.bodyEditing) return events.push(['carry', frame.values[0], draw])
      events.push(['present', frame.pose, frame.values[0], fit])
    },
    render() {},
    previewSurface() {},
    setOptics() {},
    setProjection() {},
    clearComparison() {},
    frame() {},
    dispose() {},
  }

  const fakeView = {
    focus(crop, angle, animated, side) {
      events.push(['reframe', crop, angle, animated, side])
    },
    orient() {},
    restore(vp) {
      events.push(['vpAfter', vp.crop])
    },
    save(crop, side) {
      return {position: [0, 1, 3], target: [0, 1, 0], crop, side}
    },
    stop() {},
    dispose() {},
  }

  const stageBackend = {
    async createStage(_host, r) {
      events.push(['mountStage', r.engine])
      return fakeRawStage
    },
    createView() {
      return fakeView
    },
  }

  const stubAssets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.succeed({stub: true}),
      packageFile: () => Effect.succeed(new Uint8Array([1])),
      get: () => Effect.succeed(new Uint8Array([1, 2, 3])),
      put: () => Effect.succeed({id: 'att-1', name: 'a.bin'}),
    }),
  )

  const stubRuntime = Layer.succeed(
    EngineRuntime.EngineRuntime,
    EngineRuntime.EngineRuntime.of({
      load: key => Effect.succeed({root: {...root, engine: key}, library: null, athletic: null}),
      progress: Stream.empty,
    }),
  )

  const solverBackend = {
    athleticKey: 'builtin:athletic',
    calculate: (body, state) => body.evaluate(state.targets, state.pose),
    presetsFor: () => ['asian', 'neutral'],
    labelOf: id => (id === 'asian' ? 'Petite' : 'Neutral'),
    hasRegions: () => false,
    readIdentity: async () => {
      throw Error('unused')
    },
    prepareLook: async () => {},
    measurements: ({s, model}) => `${s.pose}:${model?.values?.[0]}`,
  }

  const docBackend = {
    isRigged: state => state.rig?.version === 1,
    identityKey: state => JSON.stringify({preset: state.preset, targets: state.targets}),
    lockMessage: 'Remove the rig in Pose → Rigging before changing the neutral shape.',
    resetPoint: state => {
      const copy = structuredClone(state)
      delete copy.viewpoint
      return {state: copy}
    },
  }

  const wardrobeBackend = {
    clothVersions: {'/api/clothing/bake': 'unavailable', '/api/clothing/nedo/garment': 'unavailable'},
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
    garmentPreview: () => () => {},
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
      clearTests: () => {
        events.push(['clearTests'])
        return () => events.push(['restoreTests'])
      },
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

  const motionBackend = {
    clips: {Idle: {label: 'Idle', length: 4.0, fps: 30, body: true, face: true}},
    labelOfClip: id => id,
    loadClip: async id => ({id, length: 4.0, fps: 30, body: true, face: true, sampler: () => () => ({raw: new Float32Array(263)})}),
    animateIdentity: (_b, model) => ({
      model,
      pose: () => model,
      dispose() {
        events.push(['stopMotion'])
      },
    }),
    openBake: () => ({sample: () => ({})}),
    createDynamics: () => ({
      step: s => s,
      garments: s => s,
      reset() {},
      clearGarments() {},
      recovering: () => false,
      retained: () => false,
      restore() {},
    }),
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
    createLegLift: () => f => f,
    createToeRelax: () => f => f,
    restProfile: () => ({}),
    previewBakeSupported: false,
    ...motionOverrides,
  }

  const hostHooks = {
    stageHost: () => fakeHost,
    setBusyLabel: label => events.push(['busy', label]),
    checkRig: async () => {},
    ...hookOverrides,
  }

  const baseLayer = Layer.mergeAll(IdGenerator.testLayer, EngineClock.layer, stubAssets, stubRuntime)
  const withStage = Stage.layerWith(stageBackend).pipe(Layer.provideMerge(baseLayer))
  const withCore = Layer.mergeAll(Document.layerWith(docBackend), BodySolver.layerWith(solverBackend)).pipe(
    Layer.provideMerge(withStage),
  )
  const withWardrobe = Wardrobe.layerWith(wardrobeBackend).pipe(Layer.provideMerge(withCore))
  const withMotion = Motion.layerWith(motionBackend).pipe(Layer.provideMerge(withWardrobe))
  const sessionLayer = EngineSession.layerWith(hostHooks).pipe(Layer.provideMerge(withMotion))

  return {
    layer: sessionLayer,
    events,
    setFailPresent: v => {
      failPresent = v
    },
    setFailStageOnce: v => {
      failAttachOnce = v
    },
  }
}

test('EngineSession uses Latch readiness signals and Semaphore serialization without sleeps', async () => {
  const gate = await Effect.runPromise(Deferred.make())
  const taskStarted = await Effect.runPromise(Deferred.make())
  const harness = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const session = yield* EngineSession.EngineSession
      const order = []

      // Waiters on ready/idle suspend until initialize opens readyLatch.
      const readyWaiter = yield* Effect.forkChild(
        session.ready.pipe(Effect.tap(() => Effect.sync(() => order.push('ready-opened')))),
      )
      yield* Effect.yieldNow
      assert.deepEqual(order, [])

      yield* session.initialize(makeState({preset: 'neutral'}))
      yield* Fiber.join(readyWaiter)
      assert.deepEqual(order, ['ready-opened'])
      assert.equal((yield* session.status).ready, true)
      assert.equal((yield* session.status).busy, false)

      // While a task holds the session semaphore, idleLatch is closed and concurrent edits serialize behind it.
      const taskFiber = yield* Effect.forkChild(
        session.task(
          'Working…',
          Effect.gen(function* () {
            order.push('task-start')
            yield* Deferred.succeed(taskStarted, undefined)
            yield* Deferred.await(gate)
            order.push('task-end')
            return 'done'
          }),
        ),
      )

      yield* Deferred.await(taskStarted)
      assert.equal((yield* session.status).busy, true)
      assert.equal((yield* session.status).label, 'Working…')

      // Synchronous editSync skips while exclusive work is active (matching ctx.edit busy guard).
      const skipped = yield* session.editSync(s => {
        s.pose = 'should-not-apply'
      })
      assert.equal(skipped, undefined)
      assert.equal((yield* session.currentState).pose, 'relaxed')

      // Effect idle waiter and Effect edit wait on real Latch/Semaphore signals.
      const idleWaiter = yield* Effect.forkChild(
        session.idle.pipe(Effect.tap(() => Effect.sync(() => order.push('idle-resumed')))),
      )
      const queuedEdit = yield* Effect.forkChild(
        session.edit(s => {
          order.push('queued-edit')
          s.pose = 'contrapposto'
        }),
      )

      yield* Effect.yieldNow
      yield* Deferred.succeed(gate, undefined)

      assert.equal(yield* Fiber.join(taskFiber), 'done')
      yield* Fiber.join(idleWaiter)
      const editRes = yield* Fiber.join(queuedEdit)
      assert.equal(editRes.changed, true)
      assert.equal((yield* session.currentState).pose, 'contrapposto')
      assert.equal(order.indexOf('task-start') < order.indexOf('task-end'), true)
      assert.equal(order.indexOf('task-end') < order.indexOf('queued-edit'), true)
      assert.equal(order.indexOf('task-end') < order.indexOf('idle-resumed'), true)
      assert.equal((yield* session.status).busy, false)
    }).pipe(Effect.provide(harness.layer)),
  )
})

test('EngineSession owns edit, Stage/Wardrobe/Motion wiring, rollback, replace, restore, undo, redo, pose, and measurements', async () => {
  const harness = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const session = yield* EngineSession.EngineSession
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const motion = yield* Motion.Motion

      yield* session.initialize(
        makeState({
          preset: 'neutral',
          pose: 'relaxed',
          viewpoint: {position: [0, 1, 2], target: [0, 1, 0], crop: 'head', side: 'both'},
        }),
      )
      assert.equal(stage.isMountedSync(), true)
      assert.equal(stage.cropSync(), 'head')
      assert.equal(harness.events.some(e => e[0] === 'mountStage' && e[1] === 'epic'), true)
      assert.equal(harness.events.some(e => e[0] === 'vpAfter' && e[1] === 'head'), true)

      // Edit solves, presents, updates measurements, and records undo history.
      yield* session.edit(
        s => {
          s.targets[0] = 182
        },
        {measure: true},
      )
      assert.equal(yield* session.measurements, 'relaxed:182')
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // Visual + state rollback when present throws during edit.
      harness.setFailPresent(true)
      const editErr = yield* Effect.flip(
        session.edit(s => {
          s.pose = 'broken'
        }),
      )
      assert.equal(editErr._tag, 'EditRejected')
      assert.equal(editErr.reason, 'applyFailed')
      assert.equal((yield* session.currentState).pose, 'relaxed')
      assert.deepEqual(harness.events.at(-1), ['present', 'relaxed', 182, false])

      // Start playback, then setPose stops Motion, clears poseOffsets, updates pose, and reframes via Stage.camera.
      yield* motion.play('Idle', {at: 1.0, play: false})
      assert.equal(motion.isActiveSync(), true)
      yield* session.setPose('contrapposto')
      assert.equal(motion.isActiveSync(), false)
      assert.equal((yield* session.currentState).pose, 'contrapposto')
      assert.equal(harness.events.some(e => e[0] === 'stopMotion'), true)
      assert.equal(harness.events.some(e => e[0] === 'reframe' && e[1] === 'head'), true)

      // Snapshot captures solved raw vector and Stage viewpoint.
      const beforeReplace = yield* session.snapshot({includeView: true})
      assert.deepEqual(beforeReplace.solved, [11, 22, 33])
      assert.equal(beforeReplace.viewpoint?.crop, 'head')

      // Replace fails & rolls back state, Wardrobe tests, and stage when Stage.attach throws.
      harness.setFailStageOnce(true)
      const replaceErr = yield* Effect.flip(session.replace(makeState({preset: 'asian', pose: 'a'})))
      assert.equal(replaceErr._tag, 'EditRejected')
      assert.equal(replaceErr.reason, 'replaceFailed')
      assert.equal((yield* session.currentState).preset, 'neutral')
      assert.equal(harness.events.some(e => e[0] === 'restoreTests'), true)

      // Successful replace transitions preset and pushes undo.
      yield* session.replace(makeState({preset: 'asian', pose: 'a'}))
      assert.equal((yield* session.currentState).preset, 'asian')
      assert.equal((yield* session.currentState).pose, 'a')

      // Undo returns to previous state ('neutral', 'contrapposto'), redo returns to 'asian'/'a'.
      const u1 = yield* session.undo
      assert.equal(Option.isSome(u1), true)
      assert.equal((yield* session.currentState).preset, 'neutral')
      assert.equal((yield* session.currentState).pose, 'contrapposto')

      const r1 = yield* session.redo
      assert.equal(Option.isSome(r1), true)
      assert.equal((yield* session.currentState).preset, 'asian')
      assert.equal((yield* session.currentState).pose, 'a')

      // Exact restore restores earlier snapshot without mutating undo/redo depth.
      const depthBeforeRestore = yield* doc.historyDepth
      yield* session.restore(beforeReplace)
      assert.equal((yield* session.currentState).preset, 'neutral')
      assert.equal((yield* session.currentState).pose, 'contrapposto')
      assert.deepEqual(yield* doc.historyDepth, depthBeforeRestore)
    }).pipe(Effect.provide(harness.layer)),
  )
})

test('EngineSession.idle resumes only when session, wardrobe and motion are idle at the same moment', async () => {
  const clipGate = Promise.withResolvers()
  const harness = makeHarness({}, {
    loadClip: async id => {
      await clipGate.promise
      return {id, length: 4.0, fps: 30, body: true, face: true, sampler: () => () => ({raw: new Float32Array(263)})}
    },
  })

  await Effect.runPromise(
    Effect.gen(function* () {
      const session = yield* EngineSession.EngineSession
      const motion = yield* Motion.Motion
      yield* session.initialize(makeState())
      assert.equal(session.busyReasonSync(), undefined)

      const playing = yield* Effect.forkChild(motion.play('Idle', {play: false}))
      while (motion.isIdleSync()) yield* Effect.yieldNow
      assert.equal(session.busyReasonSync(), 'Animation clip loading.')
      const timedOut = yield* session.idle.pipe(Effect.timeoutOption(20))
      assert.equal(Option.isNone(timedOut), true)

      let resumed = false
      const waiter = yield* Effect.forkChild(session.idle.pipe(Effect.tap(() => Effect.sync(() => (resumed = true)))))
      yield* Effect.yieldNow

      // Session work starts while the waiter is already past the session check and waiting for the clip.
      session.setBusySync(true)
      clipGate.resolve()
      yield* Fiber.join(playing)
      yield* Effect.sleep(5)
      assert.equal(motion.isIdleSync(), true)
      assert.equal(session.busyReasonSync(), 'Editor task running.')
      assert.equal(resumed, false)

      session.setBusySync(false)
      yield* Fiber.join(waiter)
      assert.equal(resumed, true)
    }).pipe(Effect.provide(harness.layer)),
  )
})

test('live edits solve every step and leave the clothes and hair to finishLive', async () => {
  const steps = [171, 174, 178]
  const drag = live => {
    const harness = makeHarness()
    return Effect.gen(function* () {
      const session = yield* EngineSession.EngineSession
      yield* session.initialize(makeState())
      harness.events.length = 0
      for (const height of steps)
        yield* session.edit(s => void (s.targets[0] = height), {measure: true, ...(live ? {live} : {})})
      const during = harness.events.filter(e => e[0] === 'present' || e[0] === 'carry')
      const deferred = session.isLiveSync()
      const state = yield* session.snapshot()
      harness.events.length = 0
      yield* session.finishLive
      yield* session.finishLive
      const finish = harness.events.filter(e => e[0] === 'present' || e[0] === 'carry')
      return {during, deferred, state, finish, after: session.isLiveSync()}
    }).pipe(Effect.provide(harness.layer), Effect.scoped, Effect.runPromise)
  }
  const [live, plain] = await Promise.all([drag(true), drag(false)])
  assert.deepEqual(live.state, plain.state)
  assert.deepEqual(
    live.during,
    steps.map(height => ['carry', height, false]),
  )
  assert.equal(live.deferred, true)
  assert.deepEqual(live.finish, [plain.during.at(-1)], 'one exact draw, the same as the last one without live')
  assert.equal(live.after, false)
  assert.equal(plain.deferred, false)
  assert.deepEqual(plain.finish, [])
})

test('an ordinary edit after live ones leaves nothing to finish', async () => {
  const harness = makeHarness()
  await Effect.gen(function* () {
    const session = yield* EngineSession.EngineSession
    yield* session.initialize(makeState())
    yield* session.edit(s => void (s.targets[0] = 175), {measure: true, live: true})
    assert.equal(session.isLiveSync(), true)
    yield* session.edit(s => void (s.name = 'Test 02'))
    assert.equal(session.isLiveSync(), false)
  }).pipe(Effect.provide(harness.layer), Effect.scoped, Effect.runPromise)
})
