import {DaemonEvent} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import type * as Scope from 'effect/Scope'
import {jsonValue} from '../wire.ts'
import * as DaemonLog from './DaemonLog.ts'

/** What happens in the daemon, as the contract's events, for everyone who listens. */
export class EventHub extends Context.Service<
  EventHub,
  {
    readonly publish: (event: {readonly type: string; readonly [key: string]: unknown}) => void
    /** Call `listener` with every event while the scope lasts. */
    readonly listen: (listener: (event: DaemonEvent) => void) => Effect.Effect<void, never, Scope.Scope>
    readonly listenerCount: () => number
  }
>()('exh/EventHub') {}

const decode = Schema.decodeUnknownExit(DaemonEvent)

const make = Effect.gen(function* () {
  const log = yield* DaemonLog.DaemonLog
  const listeners = new Set<(event: DaemonEvent) => void>()

  // Each event is decoded once, however many streams are open, and not at all when nobody listens.
  const publish = (raw: {readonly type: string}) => {
    if (listeners.size === 0) return
    const event = decode(jsonValue(raw))
    if (Exit.isFailure(event)) {
      log.line(`event does not match the contract: ${JSON.stringify(raw).slice(0, 300)} ${String(event.cause)}`)
      return
    }
    for (const listener of listeners) listener(event.value)
  }

  const listen = (listener: (event: DaemonEvent) => void) =>
    Effect.acquireRelease(
      Effect.sync(() => listeners.add(listener)),
      () => Effect.sync(() => listeners.delete(listener)),
    ).pipe(Effect.asVoid)

  return EventHub.of({publish, listen, listenerCount: () => listeners.size})
})

export const layer = Layer.effect(EventHub, make)
