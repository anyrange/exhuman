import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Document from '../../src/host/Document.ts'
import * as EngineSession from '../../src/host/EngineSession.ts'
import * as Exporter from '../../src/host/Exporter.ts'
import * as Groom from '../../src/host/Groom.ts'
import * as Motion from '../../src/host/Motion.ts'
import * as Stage from '../../src/host/Stage.ts'

function makeHarness({build, buildGame, mounted = true, bundle} = {}) {
  const events = []
  const state = {name: 'Hero Alpha', engine: 'epic', look: {}}
  const identity = {runtime: {root: {}}, library: null, body: {}, activeFile: null}
  const stub = (tag, service) => Layer.succeed(tag, service)
  const services = Layer.mergeAll(
    stub(Document.Document, {stateSync: () => state, originSync: () => ({id: 'saved-1'})}),
    stub(EngineSession.EngineSession, {
      idle: Effect.sync(() => events.push('idle')),
      identitySync: () => identity,
      modelSync: () => ({raw: new Float32Array(1)}),
      boundsSync: () => [],
      snapshotSync: includeView => ({...state, ...(includeView ? {viewpoint: {crop: 'full'}} : {})}),
      fitIdentitySync: () => ({}),
      drawSync: () => ({}),
    }),
    stub(Stage.Stage, {
      surfaceReady: Effect.sync(() => events.push('surface')),
      rawSync: () => (mounted ? {figure: {}} : undefined),
      isolatedHandsSync: () => false,
    }),
    stub(Groom.Groom, {settle: () => Effect.sync(() => events.push('settle'))}),
    stub(Motion.Motion, {
      isActiveSync: () => false,
      stopSync() {},
      stillPromise: async fn => fn(),
      holdEyesStillPromise: async fn => fn(),
    }),
  )
  const backend = {
    defaultResolution: () => 2048,
    build: async (host, format) => {
      events.push(['build', format, host.resolution])
      return build(host, format)
    },
    buildGame: async (host, options) => {
      events.push(['buildGame', options, host.resolution])
      return buildGame(host, options)
    },
    bundle: bundle ?? (async s => new TextEncoder().encode(JSON.stringify(s))),
  }
  return {events, layer: Exporter.layerWith(backend).pipe(Layer.provide(services))}
}

const run = (layer, effect) => Effect.runPromise(effect.pipe(Effect.provide(layer)))

test('Exporter waits for a final picture, then returns bytes with the notices of that export', async () => {
  const {events, layer} = makeHarness({
    build: host => {
      host.notify('Omitted Cape.')
      host.notify('Broken', true)
      return {name: 'hero-alpha.glb', type: 'model/gltf-binary', data: new Uint8Array([9, 1, 2, 3, 9]).subarray(1, 4)}
    },
  })
  await run(
    layer,
    Effect.gen(function* () {
      const exporter = yield* Exporter.Exporter
      const first = yield* exporter.file('glb', {resolution: 512})
      assert.deepEqual([...first.bytes], [1, 2, 3])
      assert.equal(first.bytes.byteOffset, 0)
      assert.equal(first.name, 'hero-alpha.glb')
      assert.deepEqual(first.notices, ['Omitted Cape.'])
      const second = yield* exporter.file('glb')
      assert.deepEqual(second.notices, ['Omitted Cape.'])
    }),
  )
  assert.deepEqual(events.slice(0, 4), ['idle', 'surface', 'settle', ['build', 'glb', 512]])
  assert.deepEqual(events.at(-1), ['build', 'glb', 2048])
})

test('Exporter turns text and blobs into bytes', async () => {
  assert.equal(new TextDecoder().decode(await Exporter.assetBytes('a,b\r\n')), 'a,b\r\n')
  assert.deepEqual([...(await Exporter.assetBytes(new Blob([new Uint8Array([4, 5])])))], [4, 5])
})

test('Exporter reports declined terms, bad input, failures and a missing stage as typed errors', async () => {
  const reasonOf = (options, format = 'glb', input) =>
    run(
      makeHarness(options).layer,
      Effect.gen(function* () {
        const exporter = yield* Exporter.Exporter
        return yield* Effect.flip(exporter.file(format, input))
      }),
    )
  assert.equal((await reasonOf({build: () => false})).reason, 'declined')
  assert.equal((await reasonOf({build: () => false}, 'glb', {resolution: 0.5})).reason, 'invalidInput')
  assert.equal((await reasonOf({build: () => false, mounted: false})).reason, 'notMounted')
  const boom = Error('atlas too large')
  const failed = await reasonOf({
    build: () => {
      throw boom
    },
  })
  assert.equal(failed.reason, 'buildFailed')
  assert.equal(failed.cause, boom)
})

test('Exporter runs one export at a time and frees the lock after a failure', async () => {
  const gate = Promise.withResolvers()
  const started = Promise.withResolvers()
  let running = 0
  let most = 0
  const {layer} = makeHarness({
    build: async (_host, format) => {
      most = Math.max(most, ++running)
      try {
        if (format === 'obj') {
          started.resolve()
          await gate.promise
        }
        return {name: format, type: 'x', data: format}
      } finally {
        running--
      }
    },
  })
  await run(
    layer,
    Effect.gen(function* () {
      const exporter = yield* Exporter.Exporter
      const failing = yield* Effect.forkChild(Effect.flip(exporter.file('obj')))
      const waiting = yield* Effect.forkChild(exporter.file('csv'))
      yield* Effect.promise(() => started.promise)
      yield* Effect.sleep(5)
      gate.reject(Error('stop'))
      assert.equal((yield* Fiber.join(failing)).reason, 'buildFailed')
      assert.equal((yield* Fiber.join(waiting)).name, 'csv')
    }),
  )
  assert.equal(most, 1)
})

test('Exporter packs the project with the current view', async () => {
  const {layer} = makeHarness({})
  const file = await run(
    layer,
    Effect.gen(function* () {
      return yield* (yield* Exporter.Exporter).project
    }),
  )
  assert.equal(file.name, 'Hero Alpha')
  assert.deepEqual(JSON.parse(new TextDecoder().decode(file.bytes)).viewpoint, {crop: 'full'})
})

test('Exporter gives every level of a game export and passes the options on', async () => {
  const {events, layer} = makeHarness({
    buildGame: host => {
      host.notify('Included Cape.')
      const level = (target, byte) => ({target, error: 1 - target, data: new Uint8Array([byte])})
      return {name: 'hero-game', triangles: 100, levels: [level(1, 7), level(0.5, 8)]}
    },
  })
  const game = await run(
    layer,
    Effect.gen(function* () {
      const exporter = yield* Exporter.Exporter
      return yield* exporter.game({resolution: 1024, lods: [1, 0.5], bones: 'godot'})
    }),
  )
  assert.deepEqual(events, ['idle', 'surface', 'settle', ['buildGame', {lods: [1, 0.5], bones: 'godot'}, 1024]])
  assert.deepEqual(game.notices, ['Included Cape.'])
  assert.deepEqual(
    game.levels.map(({target, error, bytes}) => [target, error, ...bytes]),
    [
      [1, 0, 7],
      [0.5, 0.5, 8],
    ],
  )
})
