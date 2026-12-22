// Animation clips: the page plays them, the daemon announces it. Playback is view state, so no journal
// step does.
import * as Effect from 'effect/Effect'
import type {SessionHandlers} from './handler.ts'

export const poseHandlers: SessionHandlers = {
  'animation.play': ({engine, session}, input) =>
    Effect.gen(function* () {
      const result = yield* engine(input)
      const {clip: id, time, playing} = result
      session.emit('playback.changed', {clip: {id, time, playing}})
      return result
    }),
  'animation.stop': ({engine, session}, input) =>
    Effect.gen(function* () {
      const result = yield* engine(input)
      session.emit('playback.changed', {clip: null})
      return result
    }),
}
