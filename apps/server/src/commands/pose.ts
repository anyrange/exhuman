// Animation clips: the page plays them, the daemon announces it.
import type {Handlers} from './handler.ts'

export const poseHandlers: Handlers = {
  // Playback is view state, so no journal step announces it.
  async 'animation.play'(env, input) {
    const result = await env.engine(input)
    const {clip: id, time, playing} = result
    env.session.emit('playback.changed', {clip: {id, time, playing}})
    return result
  },
  async 'animation.stop'(env, input) {
    const result = await env.engine(input)
    env.session.emit('playback.changed', {clip: null})
    return result
  },
}
