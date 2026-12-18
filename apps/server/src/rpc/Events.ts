import {DaemonEvent, TooManyStreams, type DaemonEventType, type SessionName} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import * as DaemonHost from './DaemonHost.ts'
import {jsonValue} from './wire.ts'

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
    /** Call `listener` with every daemon event, decoded, while the scope lasts. */
    readonly watch: (listener: (event: DaemonEvent) => void) => Effect.Effect<void, never, Scope.Scope>
    /** Count one more stream of `rpc` on `connection` while the scope lasts, or refuse it. */
    readonly claim: (connection: number, rpc: string) => Effect.Effect<void, TooManyStreams, Scope.Scope>
  }
>()('exh/rpc/Events') {}

const decodeEvent = Schema.decodeUnknownExit(DaemonEvent)

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost

  const read = (event: unknown) => {
    const exit = decodeEvent(jsonValue(event))
    if (Exit.isSuccess(exit)) return exit.value
    manager.log(`rpc event does not match the contract: ${JSON.stringify(event).slice(0, 300)} ${String(exit.cause)}`)
    return undefined
  }

  // One listener on the daemon for every subscriber, so each event is decoded once and the
  // emitter's listener count does not grow with the number of open streams.
  const listeners = new Set<(event: DaemonEvent) => void>()
  const forward = (raw: unknown) => {
    const event = read(raw)
    if (event !== undefined) for (const listener of listeners) listener(event)
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => manager.events.on('event', forward)),
    () => Effect.sync(() => manager.events.off('event', forward)),
  )

  const watch = (listener: (event: DaemonEvent) => void) =>
    Effect.acquireRelease(
      Effect.sync(() => listeners.add(listener)),
      () => Effect.sync(() => listeners.delete(listener)),
    ).pipe(Effect.asVoid)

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
        yield* watch(event => {
          if (session !== undefined && event.session !== session) return
          if (types !== undefined && !types.includes(event.type)) return
          deliver(event)
        })
        // An open feed is a viewer: the daemon does not idle out while someone watches.
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            manager.viewers += 1
            manager.lastActivity = Date.now()
          }),
          () =>
            Effect.sync(() => {
              manager.viewers -= 1
              manager.lastActivity = Date.now()
            }),
        )
        Queue.offerUnsafe(queue, {type: 'hello', session: session ?? null, at: new Date().toISOString()})
      }),
    )

  return Events.of({subscribe, watch, claim})
})

export const layer = Layer.effect(Events, make)
