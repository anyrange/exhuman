import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import type * as Scope from 'effect/Scope'

/** When the daemon was last used and who is watching it, which decides when it may stop by itself. */
export class Activity extends Context.Service<
  Activity,
  {
    readonly touch: () => void
    readonly idleMs: () => number
    readonly uptimeMs: () => number
    /** Open event and viewport streams. The daemon does not idle out while there is one. */
    readonly viewers: () => number
    /** Count one more viewer while the scope lasts. */
    readonly watching: Effect.Effect<void, never, Scope.Scope>
  }
>()('exh/Activity') {}

const make = Effect.sync(() => {
  const started = Date.now()
  let last = started
  let viewers = 0
  const change = (by: number) =>
    Effect.sync(() => {
      viewers += by
      last = Date.now()
    })
  return Activity.of({
    touch: () => {
      last = Date.now()
    },
    idleMs: () => Date.now() - last,
    uptimeMs: () => Date.now() - started,
    viewers: () => viewers,
    watching: Effect.acquireRelease(change(1), () => change(-1)),
  })
})

export const layer = Layer.effect(Activity, make)
