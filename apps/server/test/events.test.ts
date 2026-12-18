// Events.Subscribe and the stream limits, on a daemon event emitter without a daemon.
import {EventEmitter} from 'node:events'
import type {DaemonEvent} from '@exhuman/contracts'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import {describe, expect, it} from 'vite-plus/test'
import type {Manager} from '../src/daemon/manager.ts'
import * as DaemonHost from '../src/rpc/DaemonHost.ts'
import * as Events from '../src/rpc/Events.ts'

const daemon = () => {
  const events = new EventEmitter()
  const logs: Array<string> = []
  // Events reads only these four members of the Manager.
  const manager = {events, viewers: 0, lastActivity: 0, log: (line: string) => logs.push(line)}
  const run = <A, E>(use: (events: Events.Events['Service']) => Effect.Effect<A, E, Scope.Scope>) =>
    Effect.runPromise(
      Effect.scoped(Events.Events.use(use)).pipe(
        Effect.provide(Events.layer.pipe(Layer.provide(DaemonHost.layer(manager as unknown as Manager)))),
      ),
    )
  const emit = (revision: number) =>
    events.emit('event', {
      type: 'state.changed',
      session: 'hero',
      revision,
      at: new Date(revision * 1000).toISOString(),
      command: 'state.set',
      client: 'test',
      changed: ['look'],
    })
  return {events, manager, run, emit}
}

describe('Events.Subscribe', () => {
  it('drops the oldest events of a reader that falls behind, and says so', async () => {
    const {run, emit} = daemon()
    const total = Events.EVENT_BUFFER + 76
    const seen = await run(events =>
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
        for (let revision = 1; revision <= total; revision++) emit(revision)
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

  it('keeps one listener on the daemon however many streams are open', async () => {
    const {run, events} = daemon()
    const counts = await run(service =>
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
        return events.listenerCount('event')
      }),
    )
    expect(counts).toBe(1)
    expect(events.listenerCount('event')).toBe(0)
  })

  it('refuses more streams on one connection than the limit, and counts each connection apart', async () => {
    const {run} = daemon()
    const answers = await run(service =>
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
