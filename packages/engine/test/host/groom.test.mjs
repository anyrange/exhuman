import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as Groom from '../../src/host/Groom.ts'
import * as Stage from '../../src/host/Stage.ts'

function makeHarness({rawStage, groomBackend = {}, failTables = false} = {}) {
  const stageBackend = {
    async createStage() {
      return rawStage
    },
    createView() {
      return {
        focus() {},
        orient() {},
        restore() {},
        save: () => ({position: [0, 1, 3], target: [0, 1, 0], crop: 'full', side: 'both'}),
        stop() {},
        dispose() {},
      }
    },
  }

  const assets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: failTables
        ? Effect.fail(new AssetStore.AssetMissing({key: 'tables', cause: Error('no tables')}))
        : Effect.succeed({stub: true}),
      packageFile: key => Effect.fail(new AssetStore.AssetMissing({key, cause: Error('missing')})),
      get: () => Effect.succeed(new Uint8Array()),
      put: () => Effect.succeed({id: 'a', name: 'a'}),
    }),
  )

  const defaultGroomBackend = {
    async prepareEpicGroom() {},
    async installedGrooms() {
      return [{cut: 'Hair_S_Casual', name: 'Short Casual', color: '#3b2c25', hold: 85, width: 95, id: 'epic:Hair_S_Casual', thumb: '/t.jpg'}]
    },
    strandDt: 1 / 120,
    lockDt: 1 / 60,
    shakeForce: t => (t < 1.65 ? 10 : 0),
    createStrandSolver() {
      const delta = new Float32Array(12)
      const p = new Float32Array(9)
      return {
        delta,
        p,
        step(time) {
          delta[0] = time
          p[0] = time * 2
        },
      }
    },
    ...groomBackend,
  }

  const base = Layer.mergeAll(assets, EngineClock.layer)
  const withStage = Stage.layerWith(stageBackend).pipe(Layer.provideMerge(base))
  return Groom.layerWith(defaultGroomBackend).pipe(Layer.provideMerge(withStage))
}

test('Groom.settle steps active StrandSolver synchronously without rAF, stops simulation, and reapplies settled motion', async () => {
  const calls = []
  const motionData = new Float32Array(12)
  const delta = new Float32Array(12)
  const p = new Float32Array(9)
  let stepCount = 0
  const solver = {
    delta,
    p,
    step(time, shake) {
      stepCount++
      delta[0] = time
      delta[1] = shake
      p[0] = stepCount
    },
  }
  let physics = solver
  const studio = {
    root: {visible: true},
    mode: 'Strands',
    lockStatus: {phase: 'idle'},
    locks: null,
    hybrid: null,
    get simulation() {
      return physics
    },
    get settling() {
      return physics !== null
    },
    view: {
      motion: {image: {data: motionData}, needsUpdate: false},
      guides: {visible: true},
      paint(points) {
        calls.push(['paint', points[0]])
      },
    },
    stop() {
      calls.push(['stop'])
      physics = null
      motionData.fill(0)
    },
    render(shadows) {
      calls.push(['render', shadows])
    },
  }

  const rawStage = {
    look: {groom: {cut: 'Hair_S_Casual', wind: 0}},
    figure: {studio},
    dispose() {},
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const groom = yield* Groom.Groom
      yield* stage.mount({}, {engine: 'epic'})

      assert.equal(groom.isSettlingSync(), true)
      const result = yield* groom.settle({seconds: 0.5})
      assert.equal(result.settled, true)
      assert.equal(result.mode, 'strands')
      assert.equal(result.lockBaked, false)
      assert.equal(result.steps, 60)
      assert.equal(stepCount, 60)
      assert.equal(groom.isSettlingSync(), false)
      // Settled motion was reapplied AFTER stop() reset motionData to 0.
      assert.ok(motionData[0] > 0.49)
      assert.equal(studio.view.motion.needsUpdate, true)
      assert.deepEqual(calls, [['stop'], ['paint', 60], ['render', false]])
    }).pipe(Effect.provide(makeHarness({rawStage}))),
  )
})

test('Groom.settle drives pending Hybrid lock bake via ensureLocks and settles active LockSolver synchronously', async () => {
  const calls = []
  let locks = null
  let lockPhase = 'idle'
  let lockPending = true
  let hybridMotion = null
  let hybridFan = null
  let physics = null

  const lockSolver = {
    delta: new Float32Array([0.1, 0.2, 0.3, 0]),
    fan: new Uint8Array([7, 8]),
    positions: new Float32Array(3),
    stats: {steps: 10},
    step(time) {
      this.stats.steps++
      this.delta[0] = time
      this.fan[0] = this.stats.steps
      return this.delta
    },
  }

  const studio = {
    root: {visible: true},
    mode: 'Hybrid',
    get lockStatus() {
      return {phase: lockPhase}
    },
    get locks() {
      return locks
    },
    hybrid: {
      applyMotion(delta, fan) {
        calls.push(['applyMotion', delta ? delta[0] : null, fan ? fan[0] : null])
        hybridMotion = delta
        hybridFan = fan
      },
    },
    get simulation() {
      return physics
    },
    get settling() {
      return lockPending || physics !== null
    },
    async ensureLocks() {
      calls.push(['ensureLocks'])
      lockPending = false
      locks = {key: 'baked'}
      lockPhase = 'ready'
      // Simulate lockSession ready() restarting a hybrid shake.
      physics = lockSolver
      return locks
    },
    stop() {
      calls.push(['stop'])
      physics = null
      hybridMotion = null
      hybridFan = null
    },
    render(shadows) {
      calls.push(['render', shadows])
    },
  }

  const rawStage = {
    look: {groom: {cut: 'waves', wind: 0}},
    figure: {studio},
    dispose() {},
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const groom = yield* Groom.Groom
      yield* stage.mount({}, {engine: 'epic'})

      const result = yield* groom.settle({seconds: 1.0})
      assert.equal(result.settled, true)
      assert.equal(result.lockBaked, true)
      assert.equal(result.mode, 'hybrid')
      // Started at 10 steps (10/60s); 50 more steps reach 1.0s.
      assert.equal(result.steps, 50)
      assert.equal(groom.isSettlingSync(), false)
      assert.ok(hybridMotion && hybridMotion[0] > 0.98)
      assert.equal(hybridFan?.[0], 60)
      assert.deepEqual(calls.map(c => c[0]), ['ensureLocks', 'stop', 'applyMotion', 'render'])
    }).pipe(Effect.provide(makeHarness({rawStage}))),
  )
})

test('Groom.settle handles worker simulation fallback, wind non-settling, invalid seconds, and error rollback', async () => {
  const calls = []
  const motionData = new Float32Array(12)
  let workerActive = true
  const studio = {
    root: {visible: true},
    mode: 'Strands',
    lockStatus: {phase: 'idle'},
    locks: null,
    hybrid: null,
    styled: {out: new Float32Array(9), holds: new Float32Array(1)},
    colliders: [],
    scalp: null,
    contact: null,
    get simulation() {
      return workerActive ? {postMessage() {}} : null
    },
    get settling() {
      return workerActive
    },
    view: {
      motion: {image: {data: motionData}, needsUpdate: false},
      guides: {visible: false},
    },
    stop() {
      calls.push('stop')
      workerActive = false
    },
    render() {
      calls.push('render')
    },
  }
  const rawStage = {
    look: {groom: {cut: 'waves', wind: 0}},
    figure: {studio},
    dispose() {},
  }

  // Worker simulation settles via synchronous strand solver fallback.
  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const groom = yield* Groom.Groom
      yield* stage.mount({}, {engine: 'epic'})

      const res = yield* groom.settle({seconds: 0.25})
      assert.equal(res.settled, true)
      assert.equal(res.steps, 30)
      assert.equal(workerActive, false)
      assert.ok(motionData[0] > 0.24)
      assert.deepEqual(calls, ['stop', 'render'])

      // Negative seconds rejected cleanly with invalidGroom.
      const bad = yield* Effect.flip(groom.settle({seconds: -1}))
      assert.equal(bad._tag, 'GroomError')
      assert.equal(bad.reason, 'invalidGroom')

      // Wind never hangs or cancels wind simulation.
      rawStage.look.groom.wind = 40
      const windy = yield* groom.settle()
      assert.equal(windy.mode, 'wind')
      assert.equal(windy.settled, false)
    }).pipe(Effect.provide(makeHarness({rawStage}))),
  )

  // Solver failure rolls back by calling studio.stop() so settling does not remain stuck true.
  let stuck = true
  let stoppedOnErr = false
  const brokenStage = {
    look: {groom: {cut: 'waves', wind: 0}},
    figure: {
      studio: {
        root: {visible: true},
        mode: 'Strands',
        lockStatus: {phase: 'idle'},
        locks: null,
        hybrid: null,
        get simulation() {
          return stuck
            ? {
                delta: new Float32Array(4),
                p: new Float32Array(3),
                step() {
                  throw Error('solver exploded')
                },
              }
            : null
        },
        get settling() {
          return stuck
        },
        stop() {
          stoppedOnErr = true
          stuck = false
        },
      },
    },
    dispose() {},
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const groom = yield* Groom.Groom
      yield* stage.mount({}, {engine: 'epic'})

      const err = yield* Effect.flip(groom.settle({seconds: 0.5}))
      assert.equal(err._tag, 'GroomError')
      assert.equal(err.reason, 'settleFailed')
      assert.ok(!err.message.includes('solver exploded'), 'GroomError must not leak raw cause text')
      assert.equal(stoppedOnErr, true)
      assert.equal(groom.isSettlingSync(), false)
    }).pipe(Effect.provide(makeHarness({rawStage: brokenStage}))),
  )
})

test('Groom.prepare and Groom.installed delegate through AssetStore and backend with typed errors', async () => {
  const prepared = []
  const rawStage = {look: {}, figure: {studio: null}, dispose() {}}
  const layer = makeHarness({
    rawStage,
    groomBackend: {
      async prepareEpicGroom(cut) {
        prepared.push(cut)
      },
    },
  })

  await Effect.runPromise(
    Effect.gen(function* () {
      const groom = yield* Groom.Groom
      yield* groom.prepare({groom: {cut: 'Hair_S_Casual'}})
      assert.deepEqual(prepared, ['Hair_S_Casual'])
      const list = yield* groom.installed
      assert.equal(list.length, 1)
      assert.equal(list[0].cut, 'Hair_S_Casual')
    }).pipe(Effect.provide(layer)),
  )

  // Missing tables propagates AssetStore.AssetMissing.
  await Effect.runPromise(
    Effect.gen(function* () {
      const groom = yield* Groom.Groom
      const err = yield* Effect.flip(groom.prepare({groom: {cut: 'Hair_S_Casual'}}))
      assert.equal(err._tag, 'AssetMissing')
    }).pipe(Effect.provide(makeHarness({rawStage, failTables: true}))),
  )
})

test('Stage.present records head-rotation kick and Groom.settle replays it deterministically for t < 0.09s', async () => {
  const recordedKicks = []
  const motionData = new Float32Array(12)
  let physics = null
  const quat = {
    x: 0,
    y: 0,
    z: 0,
    w: 1,
    clone() {
      const snap = {x: this.x, y: this.y, z: this.z, w: this.w}
      return {
        ...snap,
        angleTo(other) {
          const dot = Math.min(1, Math.max(-1, snap.x * other.x + snap.y * other.y + snap.z * other.z + snap.w * other.w))
          return 2 * Math.acos(Math.abs(dot))
        },
      }
    },
  }
  const studio = {
    root: {visible: true},
    mode: 'Strands',
    lockStatus: {phase: 'idle'},
    locks: null,
    hybrid: null,
    styled: {out: new Float32Array(9), holds: new Float32Array(1)},
    colliders: [],
    scalp: null,
    contact: null,
    get simulation() {
      return physics
    },
    get settling() {
      return physics !== null
    },
    view: {motion: {image: {data: motionData}, needsUpdate: false}, guides: {visible: false}},
    stop() {
      physics = null
    },
    render() {},
  }
  const rawStage = {
    look: {groom: {cut: 'Hair_S_Casual', wind: 0}},
    figure: {portrait: {group: {quaternion: quat}}, studio},
    update() {
      // Simulate head yaw rotation starting a strand shake.
      quat.y = 0.1
      quat.w = Math.sqrt(1 - 0.01)
      physics = {delta: new Float32Array(12), p: new Float32Array(9), step() {}}
    },
    dispose() {},
  }

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const groom = yield* Groom.Groom
      yield* stage.mount({}, {engine: 'epic'})

      stage.present({tag: 'posed'}, {light: 'nocturne'})
      const kick = stage.lastShakeKickSync()
      assert.ok(kick && Math.abs(kick[0] + 20) < 1e-6, `expected yaw kick -20, got ${JSON.stringify(kick)}`)

      const result = yield* groom.settle({seconds: 0.2})
      assert.equal(result.settled, true)
      assert.equal(result.steps, 24)
      assert.equal(stage.lastShakeKickSync(), undefined)
      // Steps with clock < 0.09 (i = 0..10 at 1/120s) receive the kick; later steps receive undefined.
      assert.equal(recordedKicks.filter(k => k !== undefined).length, 11)
      assert.equal(recordedKicks.filter(k => k === undefined).length, 13)
    }).pipe(
      Effect.provide(
        makeHarness({
          rawStage,
          groomBackend: {
            createStrandSolver() {
              const delta = new Float32Array(12)
              const p = new Float32Array(9)
              return {
                delta,
                p,
                step(_time, _shake, inertia) {
                  recordedKicks.push(inertia)
                },
              }
            },
          },
        }),
      ),
    ),
  )
})
