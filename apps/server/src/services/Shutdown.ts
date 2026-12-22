import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

export class Shutdown extends Context.Service<
  Shutdown,
  {
    /** Ask the daemon to stop. The first reason wins; asking again does nothing. */
    readonly request: (reason: string) => Effect.Effect<void>
    /** Waits until somebody asks, and gives the reason. */
    readonly requested: Effect.Effect<string>
  }
>()('exh/Shutdown') {}

const make = Effect.gen(function* () {
  const asked = yield* Deferred.make<string>()
  return Shutdown.of({
    request: reason => Effect.asVoid(Deferred.succeed(asked, reason)),
    requested: Deferred.await(asked),
  })
})

export const layer = Layer.effect(Shutdown, make)
