import assert from 'node:assert/strict'
import test from 'node:test'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as EngineRuntime from '../../src/host/EngineRuntime.ts'

test('AssetStore caches tables and package files, clones returned bytes, and evicts failures for retry', async () => {
  let tableCalls = 0
  let fileCalls = 0
  let failTables = true
  let failFile = true
  const attachments = new Map()

  const layer = AssetStore.layerWith({
    async loadTables() {
      tableCalls++
      if (failTables) throw Error('secret-path:/private/tables')
      return {body: {version: 1}}
    },
    async readPackageFile(key) {
      fileCalls++
      if (failFile) throw Error('secret-path:' + key)
      return new Uint8Array([10, 20, 30, 40])
    },
    async getAttachment(id) {
      if (!attachments.has(id)) throw Error('missing-id:' + id)
      return attachments.get(id)
    },
    async putAttachment(bytes, name, meta = {}) {
      const id = 'id-' + (attachments.size + 1)
      attachments.set(id, new Uint8Array(bytes))
      return {id, name, ...meta}
    },
  })

  await Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* AssetStore.AssetStore

      // Failed tables load fails with AssetMissing and does not leak raw cause text.
      const firstTables = yield* Effect.exit(store.tables)
      assert.equal(Exit.isFailure(firstTables), true)
      const firstErr = yield* Effect.flip(store.tables)
      assert.equal(firstErr._tag, 'AssetMissing')
      assert.equal(firstErr.key, 'tables')
      assert.ok(!firstErr.message.includes('secret-path'))
      assert.equal(tableCalls, 2)

      // Attachments gate on tables first.
      const gatedErr = yield* Effect.flip(store.get('id-1'))
      assert.equal(gatedErr._tag, 'AssetMissing')
      assert.equal(tableCalls, 3)

      // Once tables succeed, concurrent and subsequent reads hit the cache.
      failTables = false
      const [t1, t2] = yield* Effect.all([store.tables, store.tables], {concurrency: 'unbounded'})
      const t3 = yield* store.tables
      assert.deepEqual(t1, {body: {version: 1}})
      assert.equal(t1, t2)
      assert.equal(t2, t3)
      assert.equal(tableCalls, 4)

      // Package file failure evicts immediately so a retry succeeds.
      const fileErr = yield* Effect.flip(store.packageFile('epic/form-v1.bin'))
      assert.equal(fileErr._tag, 'AssetMissing')
      assert.equal(fileErr.key, 'epic/form-v1.bin')
      assert.ok(!fileErr.message.includes('secret-path'))
      assert.equal(fileCalls, 1)

      failFile = false
      const [b1, b2] = yield* Effect.all(
        [store.packageFile('epic/form-v1.bin'), store.packageFile('epic/form-v1.bin')],
        {concurrency: 'unbounded'},
      )
      assert.equal(fileCalls, 2)
      assert.deepEqual([...b1], [10, 20, 30, 40])
      assert.deepEqual([...b2], [10, 20, 30, 40])
      // Mutating one caller's copy must not corrupt the cache.
      b1[0] = 99
      const b3 = yield* store.packageFile('epic/form-v1.bin')
      assert.deepEqual([...b3], [10, 20, 30, 40])
      assert.equal(fileCalls, 2)

      // Put and get attachments preserve metadata and return independent copies.
      const ref = yield* store.put(new Uint8Array([1, 2, 3]), 'body.dna', {format: 'dna'})
      assert.deepEqual(ref, {id: 'id-1', name: 'body.dna', format: 'dna'})
      const loaded = yield* store.get('id-1')
      assert.deepEqual([...loaded], [1, 2, 3])
      loaded[0] = 77
      assert.deepEqual([...(yield* store.get('id-1'))], [1, 2, 3])

      const missingAtt = yield* Effect.flip(store.get('no-such-id'))
      assert.equal(missingAtt._tag, 'AttachmentError')
      assert.equal(missingAtt.operation, 'get')
      assert.ok(!missingAtt.message.includes('missing-id'))
    }).pipe(Effect.provide(layer)),
  )
})

test('AssetStore default browser catalog check rejects unavailable or incomplete packs before importing tables', async t => {
  const originalFetch = globalThis.fetch
  const hadWindow = 'window' in globalThis
  const originalWindow = globalThis.window
  let status = 500
  let body = {present: []}
  let requests = 0

  globalThis.window = globalThis
  globalThis.fetch = async url => {
    requests++
    assert.equal(url, '/api/humanoit/packages/character')
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() {
        return body
      },
    }
  }
  t.after(() => {
    globalThis.fetch = originalFetch
    if (hadWindow) globalThis.window = originalWindow
    else delete globalThis.window
  })

  await Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* AssetStore.AssetStore
      const httpErr = yield* Effect.flip(store.tables)
      assert.equal(httpErr._tag, 'AssetMissing')
      assert.equal(httpErr.key, 'tables')
      assert.equal(requests, 1)

      status = 200
      body = {present: ['Runtime/epic/form-v1.bin']}
      const incompleteErr = yield* Effect.flip(store.tables)
      assert.equal(incompleteErr._tag, 'AssetMissing')
      assert.equal(incompleteErr.key, 'tables')
      assert.equal(requests, 2)
    }).pipe(Effect.provide(AssetStore.layer)),
  )
})

test('EngineRuntime shares one in-flight load per key, propagates AssetMissing, and evicts load errors for retry', async () => {
  let tableCalls = 0
  let packageCalls = []
  let tablesAvailable = false
  const gate = await Effect.runPromise(Deferred.make())

  const stubAssets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.suspend(() => {
        tableCalls++
        if (!tablesAvailable) {
          return Effect.fail(new AssetStore.AssetMissing({key: 'tables', cause: Error('not ready')}))
        }
        return Effect.succeed({stub: true})
      }),
      packageFile(key) {
        return Effect.gen(function* () {
          packageCalls.push(key)
          yield* Deferred.await(gate)
          return new Uint8Array([1, 2, 3, 4])
        })
      },
      get: () => Effect.fail(new AssetStore.AssetMissing({key: 'unused', cause: Error('unused')})),
      put: () => Effect.fail(new AssetStore.AssetMissing({key: 'unused', cause: Error('unused')})),
    }),
  )

  const runtimeLayer = EngineRuntime.layer.pipe(Layer.provide(stubAssets))

  await Effect.runPromise(
    Effect.gen(function* () {
      const runtime = yield* EngineRuntime.EngineRuntime

      // Missing tables propagates as AssetMissing and is not cached.
      const missing = yield* Effect.flip(runtime.load('epic'))
      assert.equal(missing._tag, 'AssetMissing')
      assert.equal(tableCalls, 1)
      assert.deepEqual(packageCalls, [])

      // Concurrent loads share one in-flight lookup, fail with EngineLoadError on invalid archive bytes, and evict.
      tablesAvailable = true
      const f1 = yield* Effect.forkChild(Effect.flip(runtime.load('epic')))
      const f2 = yield* Effect.forkChild(Effect.flip(runtime.load('epic')))
      yield* Effect.yieldNow
      yield* Deferred.succeed(gate, undefined)
      const [e1, e2] = yield* Effect.all([Fiber.join(f1), Fiber.join(f2)])
      assert.equal(e1._tag, 'EngineLoadError')
      assert.equal(e2._tag, 'EngineLoadError')
      assert.equal(e1.engine, 'epic')
      assert.equal(tableCalls, 2)
      assert.deepEqual(packageCalls.slice().sort(), ['epic/form-v1.bin', 'posing/skin-v1.bin'])

      // After failure eviction, a subsequent call attempts a fresh load.
      const e3 = yield* Effect.flip(runtime.load('epic'))
      assert.equal(e3._tag, 'EngineLoadError')
      assert.equal(tableCalls, 3)
      assert.equal(packageCalls.length, 4)

      // Progress stream is usable and shuts down when the layer scope closes.
      const progressFiber = yield* Effect.forkChild(Stream.runCollect(Stream.take(runtime.progress, 0)))
      assert.deepEqual([...(yield* Fiber.join(progressFiber))], [])
    }).pipe(Effect.provide(runtimeLayer)),
  )
})
