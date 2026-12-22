import {describe, expect, it} from '@effect/vitest'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import {make, type Dependencies} from '../src/services/LiveSession.ts'

// The queue touches no service, so nothing stands in for them.
const session = () =>
  make({} as Dependencies, {meta: {name: 'queue', preset: 'neutral', createdAt: new Date(0).toISOString()}})

describe('session queue', () => {
  it.effect('is idle as soon as an awaited job settles', () =>
    Effect.gen(function* () {
      const s = session()
      yield* s.enqueue(Effect.succeed(1))
      expect(s.info()).toMatchObject({busy: false, queued: 0})
    }),
  )

  it.effect('is idle after a job that fails', () =>
    Effect.gen(function* () {
      const s = session()
      expect(yield* Effect.flip(s.enqueue(Effect.fail('boom')))).toBe('boom')
      expect(s.info().busy).toBe(false)
    }),
  )

  it.effect('counts the jobs still waiting', () =>
    Effect.gen(function* () {
      const s = session()
      const gate = yield* Deferred.make<void>()
      const first = yield* Effect.forkChild(s.enqueue(Deferred.await(gate)), {startImmediately: true})
      const second = yield* Effect.forkChild(s.enqueue(Effect.succeed(2)), {startImmediately: true})
      expect(s.info()).toMatchObject({busy: true, queued: 2})
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(first)
      yield* Fiber.join(second)
      expect(s.info()).toMatchObject({busy: false, queued: 0})
    }),
  )

  it.effect('gives up the place of a job whose caller left', () =>
    Effect.gen(function* () {
      const s = session()
      const gate = yield* Deferred.make<void>()
      const first = yield* Effect.forkChild(s.enqueue(Deferred.await(gate)), {startImmediately: true})
      const second = yield* Effect.forkChild(s.enqueue(Effect.die('must not run')), {startImmediately: true})
      yield* Fiber.interrupt(second)
      expect(s.info().queued).toBe(1)
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(first)
      expect(s.info().queued).toBe(0)
    }),
  )
})
