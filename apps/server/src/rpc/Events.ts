import {DaemonEvent, type DaemonEventType, type SessionName} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as DaemonHost from './DaemonHost.ts'
import {jsonValue} from './wire.ts'

export interface EventFilter {
  readonly session?: SessionName | undefined
  readonly types?: ReadonlyArray<DaemonEventType> | undefined
}

export class Events extends Context.Service<
  Events,
  {
    /** The activity feed from now on. Starts with `hello`, like the HTTP event stream. */
    readonly subscribe: (filter: EventFilter) => Stream.Stream<DaemonEvent>
  }
>()('exh/rpc/Events') {}

const decodeEvent = Schema.decodeUnknownExit(DaemonEvent)

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost

  // Runs once per event and subscriber, so it has no span of its own.
  const read = (event: unknown) => {
    const exit = decodeEvent(jsonValue(event))
    if (Exit.isSuccess(exit)) return exit.value
    manager.log(`rpc event does not match the contract: ${JSON.stringify(event).slice(0, 300)} ${String(exit.cause)}`)
    return undefined
  }

  const subscribe = ({session, types}: EventFilter) =>
    Stream.callback<DaemonEvent>(
      queue =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const listener = (raw: unknown) => {
              const event = read(raw)
              if (event === undefined) return
              if (session !== undefined && event.session !== session) return
              if (types !== undefined && !types.includes(event.type)) return
              Queue.offerUnsafe(queue, event)
            }
            // An open feed is a viewer: the daemon does not idle out while someone watches.
            manager.viewers += 1
            manager.lastActivity = Date.now()
            manager.events.on('event', listener)
            Queue.offerUnsafe(queue, {type: 'hello', session: session ?? null, at: new Date().toISOString()})
            return listener
          }),
          listener =>
            Effect.sync(() => {
              manager.events.off('event', listener)
              manager.viewers -= 1
              manager.lastActivity = Date.now()
            }),
        ),
      {bufferSize: Number.POSITIVE_INFINITY},
    )

  return Events.of({subscribe})
})

export const layer = Layer.effect(Events, make)
