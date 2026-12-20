import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

// Synchronous so a project can acquire its history scope before the first checkpoint.
export class IdGenerator extends Context.Service<
  IdGenerator,
  {
    readonly next: () => string
  }
>()('exh/engine/IdGenerator') {}

const make = Effect.sync(() => IdGenerator.of({next: () => crypto.randomUUID()}))
export const layer = Layer.effect(IdGenerator, make)

export const testLayer = Layer.effect(
  IdGenerator,
  Effect.sync(() => {
    let n = 0
    return IdGenerator.of({next: () => 'test-' + ++n})
  }),
)
