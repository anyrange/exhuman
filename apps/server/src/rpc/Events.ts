import {TooManyStreams, type DaemonEvent, type DaemonEventType, type SessionName} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Queue from 'effect/Queue'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import * as Activity from '../services/Activity.ts'
import * as EventHub from '../services/EventHub.ts'

export interface EventFilter {
  readonly session?: SessionName | undefined
  readonly types?: ReadonlyArray<DaemonEventType> | undefined
}

/** Events a subscriber may fall behind by before its oldest are dropped. */
export const EVENT_BUFFER = 1024
/** Event and viewport streams one connection may have open at once. */
export const STREAMS_PER_CONNECTION = 16

export class Events extends Context.Service<
  Events,
  {
    /**
     * The activity feed from now on. Starts with `hello`, like the HTTP event stream. A subscriber
     * that falls behind loses its oldest events and gets `events.dropped` in their place.
     */
    readonly subscribe: (filter: EventFilter, connection: number) => Stream.Stream<DaemonEvent, TooManyStreams>
    /** Count one more stream of `rpc` on `connection` while the scope lasts, or refuse it. */
    readonly claim: (connection: number, rpc: string) => Effect.Effect<void, TooManyStreams, Scope.Scope>
  }
>()('exh/rpc/Events') {}

const make = Effect.gen(function* () {
  const activity = yield* Activity.Activity
  const hub = yield* EventHub.EventHub

  const open = new Map<number, number>()
  const claim = (connection: number, rpc: string) =>
    Effect.acquireRelease(
      Effect.suspend(() => {
        const count = open.get(connection) ?? 0
        if (count >= STREAMS_PER_CONNECTION)
          return Effect.fail(
            new TooManyStreams({
              rpc,
              limit: STREAMS_PER_CONNECTION,
              hint: 'Close streams this connection no longer reads before opening more.',
            }),
          )
        open.set(connection, count + 1)
        return Effect.void
      }),
      () =>
        Effect.sync(() => {
          const count = (open.get(connection) ?? 1) - 1
          if (count > 0) open.set(connection, count)
          else open.delete(connection)
        }),
    )

  const subscribe = ({session, types}: EventFilter, connection: number) =>
    Stream.callback<DaemonEvent, TooManyStreams>(queue =>
      Effect.gen(function* () {
        yield* claim(connection, 'Events.Subscribe')
        let dropped = 0
        const deliver = (event: DaemonEvent) => {
          if (Queue.sizeUnsafe(queue) >= EVENT_BUFFER) {
            // Drop the oldest, all of them: the marker tells the client to read everything again,
            // and the newest events, which say where things stand now, still arrive.
            while (Queue.takeUnsafe(queue) !== undefined) dropped += 1
            Queue.offerUnsafe(queue, {type: 'events.dropped', session: session ?? null, at: event.at, dropped})
          }
          Queue.offerUnsafe(queue, event)
        }
        yield* hub.listen(event => {
          if (session !== undefined && event.session !== session) return
          if (types !== undefined && !types.includes(event.type)) return
          deliver(event)
        })
        // The daemon does not idle out while someone watches.
        yield* activity.watching
        Queue.offerUnsafe(queue, {type: 'hello', session: session ?? null, at: new Date().toISOString()})
      }),
    )

  return Events.of({subscribe, claim})
})

export const layer = Layer.effect(Events, make)
