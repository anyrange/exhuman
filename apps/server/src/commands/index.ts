// Every command the daemon implements itself or wraps; the rest run in the engine page alone.
import {bodyHandlers} from './body.ts'
import {clothingHandlers} from './clothing.ts'
import {daemonHandlers} from './daemon.ts'
import {hairHandlers} from './hair.ts'
import type {Handlers, RunEnv} from './handler.ts'
import {outputHandlers} from './output.ts'
import {poseHandlers} from './pose.ts'
import {sceneHandlers} from './scene.ts'
import {sessionHandlers} from './session.ts'
import {stateHandlers} from './state.ts'

const handlers: Handlers = {
  ...daemonHandlers,
  ...sessionHandlers,
  ...stateHandlers,
  ...bodyHandlers,
  ...hairHandlers,
  ...clothingHandlers,
  ...poseHandlers,
  ...sceneHandlers,
  ...outputHandlers,
}

/** The daemon's implementation of `name`. Its input must have been decoded by that command's contract. */
export const handlerFor = (name: string) =>
  Object.hasOwn(handlers, name)
    ? (handlers[name as keyof Handlers] as (env: RunEnv, input: unknown) => Promise<unknown>)
    : undefined
