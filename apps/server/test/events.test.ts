// Events.Subscribe and the stream limits, on the event hub without a daemon.
import type {DaemonEvent} from '@exhuman/contracts'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import {describe, expect, it} from 'vite-plus/test'
import * as Events from '../src/rpc/Events.ts'
import * as Activity from '../src/services/Activity.ts'
import * as DaemonLog from '../src/services/DaemonLog.ts'
import * as EventHub from '../src/services/EventHub.ts'

const daemon = () => {
  const run = <A, E>(
    use: (events: Events.Events['Service'], hub: EventHub.EventHub['Service']) => Effect.Effect<A, E, Scope.Scope>,
  ) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const hub = yield* EventHub.EventHub
        const value = yield* Effect.scoped(use(yield* Events.Events, hub))
        return {value, left: hub.listenerCount()}
      }).pipe(
        Effect.provide(
          Events.layer.pipe(
            Layer.provide(Activity.layer),
            Layer.provideMerge(EventHub.layer),
            Layer.provide(DaemonLog.layer(() => {})),
          ),
        ),
      ),
    )
  return {run}
}

const change = (revision: number) => ({
  type: 'state.changed',
  session: 'hero',
  revision,
  at: new Date(revision * 1000).toISOString(),
  command: 'state.set',
  client: 'test',
  changed: ['look'],
})

describe('Events.Subscribe', () => {
  it('drops the oldest events of a reader that falls behind, and says so', async () => {
    const {run} = daemon()
    const total = Events.EVENT_BUFFER + 76
    const {value: seen} = await run((events, hub) =>
      Effect.gen(function* () {
        const greeted = yield* Deferred.make<void>()
        const resume = yield* Deferred.make<void>()
        const reader = yield* events.subscribe({}, 1).pipe(
          // Stop reading after the greeting until every event was sent.
          Stream.tap(event =>
            event.type === 'hello'
              ? Deferred.succeed(greeted, undefined).pipe(Effect.andThen(Deferred.await(resume)))
              : Effect.void,
          ),
          Stream.take(78),
          Stream.runCollect,
          Effect.forkChild,
        )
        yield* Deferred.await(greeted)
        for (let revision = 1; revision <= total; revision++) hub.publish(change(revision))
        yield* Deferred.succeed(resume, undefined)
        return yield* Fiber.join(reader)
      }),
    )
    const [hello, marker, ...rest] = seen as ReadonlyArray<DaemonEvent>
    expect(hello?.type).toBe('hello')
    expect(marker).toMatchObject({type: 'events.dropped', dropped: Events.EVENT_BUFFER})
    expect(rest.map(event => ('revision' in event ? event.revision : undefined))).toEqual(
      Array.from({length: 76}, (_, index) => Events.EVENT_BUFFER + 1 + index),
    )
  })

  it('stops listening when the streams end', async () => {
    const {run} = daemon()
    const {value: counts, left} = await run((service, hub) =>
      Effect.gen(function* () {
        const greeted = yield* Effect.forEach(Array.from({length: 12}), (_, index) =>
          Effect.gen(function* () {
            const hello = yield* Deferred.make<void>()
            yield* service.subscribe({}, index).pipe(
              Stream.runForEach(() => Effect.asVoid(Deferred.succeed(hello, undefined))),
              Effect.forkScoped,
            )
            return hello
          }),
        )
        yield* Effect.forEach(greeted, Deferred.await)
        return hub.listenerCount()
      }),
    )
    expect(counts).toBe(12)
    expect(left).toBe(0)
  })

  it('refuses more streams on one connection than the limit, and counts each connection apart', async () => {
    const {run} = daemon()
    const {value: answers} = await run(service =>
      Effect.gen(function* () {
        const limit = Events.STREAMS_PER_CONNECTION
        const opened = yield* Effect.forEach(Array.from({length: limit}), () =>
          Effect.gen(function* () {
            const hello = yield* Deferred.make<void>()
            const fiber = yield* service.subscribe({}, 7).pipe(
              Stream.runForEach(() => Effect.asVoid(Deferred.succeed(hello, undefined))),
              Effect.forkScoped,
            )
            yield* Deferred.await(hello)
            return fiber
          }),
        )
        const refused = yield* service.subscribe({}, 7).pipe(Stream.take(1), Stream.runCollect, Effect.flip)
        const other = yield* service.subscribe({}, 8).pipe(Stream.take(1), Stream.runCollect)
        yield* Effect.forEach(opened.slice(0, 1), Fiber.interrupt)
        const again = yield* service.subscribe({}, 7).pipe(Stream.take(1), Stream.runCollect)
        return {refused, other: other[0]?.type, again: again[0]?.type}
      }),
    )
    expect(answers.refused).toMatchObject({_tag: 'TooManyStreams', rpc: 'Events.Subscribe'})
    expect(answers.other).toBe('hello')
    expect(answers.again).toBe('hello')
  })
})
