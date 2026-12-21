import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as IdGenerator from '../../src/host/IdGenerator.ts'

test('each page owns its own ids and surface timeline', async () => {
  const page = Effect.gen(function* () {
    const clock = yield* EngineClock.EngineClock
    const ids = yield* IdGenerator.IdGenerator
    assert.equal(clock.surfaceSeconds(), 1)
    assert.equal(clock.now(), 0)
    assert.equal(clock.surfaceSeconds(), 2)
    assert.deepEqual([ids.next(), ids.next()], ['test-1', 'test-2'])
  }).pipe(Effect.provide(EngineClock.layer), Effect.provide(IdGenerator.testLayer))
  await Promise.all([Effect.runPromise(page), Effect.runPromise(page)])
  const ids = await Effect.runPromise(Effect.provide(IdGenerator.IdGenerator, IdGenerator.layer))
  assert.notEqual(ids.next(), ids.next())
})

test('frame consumers share one fixed step and page disposal cancels pending work', async t => {
  const calls = []
  const frames = []
  globalThis.requestAnimationFrame = fn => frames.push(fn)
  globalThis.cancelAnimationFrame = id => calls.push(['cancel', id])
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  await Effect.runPromise(Effect.gen(function* () {
    const clock = yield* EngineClock.EngineClock
    const draw = time => calls.push([time, clock.now()])
    clock.requestFrame(draw)
    clock.cancelFrame(clock.requestFrame(draw))
    clock.requestFrame(draw)
    assert.equal(frames.length, 3)
    frames[0](123456)
    frames[2](123456)
    assert.equal(clock.surfaceSeconds(), 1)
    clock.requestFrame(draw)
  }).pipe(Effect.provide(EngineClock.layer)))
  const step = 1000 / 60
  assert.deepEqual(calls, [['cancel', 2], [step, step], [step, step], ['cancel', 4]])
})
