import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

// Plain callbacks for synchronous frame code. Surface recovery advances once
// per figure update, independently of frame scheduling or reads of now().
export class EngineClock extends Context.Service<
  EngineClock,
  {
    readonly now: () => number
    readonly requestFrame: (draw: FrameRequestCallback) => number
    readonly cancelFrame: (handle: number) => void
    readonly surfaceSeconds: () => number
  }
>()('exh/engine/EngineClock') {}

const make = Effect.gen(function* () {
  let frame = 0
  let second = 0
  const pending = new Set<number>()
  let lastFrame: number | undefined
  const now = () => frame * (1000 / 60)
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const id of pending) cancelAnimationFrame(id)
      pending.clear()
    }),
  )
  return EngineClock.of({
    now,
    surfaceSeconds: () => ++second,
    requestFrame(draw) {
      const id = requestAnimationFrame(timestamp => {
        pending.delete(id)
        if (timestamp !== lastFrame) {
          frame++
          lastFrame = timestamp
        }
        draw(now())
      })
      pending.add(id)
      return id
    },
    cancelFrame(id) {
      if (pending.delete(id)) cancelAnimationFrame(id)
    },
  })
})

export const layer = Layer.effect(EngineClock, make)
