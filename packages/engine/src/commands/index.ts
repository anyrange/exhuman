// The commands that run in the engine page (`Command.Run` of the engine RPC). Each one drives the
// engine through `EngineApi` and answers plain data.
import type {EngineApi} from '../host/page-api.ts'
import {bodyHandlers} from './body.ts'
import {clothingHandlers} from './clothing.ts'
import {faceHandlers} from './face.ts'
import {hairHandlers} from './hair.ts'
import {matchHandlers} from '../match/index.ts'
import {poseHandlers} from './pose.ts'
import {qaHandlers} from './qa.ts'
import {sceneHandlers} from './scene.ts'
import {stateHandlers} from './state.ts'
import {varyHandlers} from './vary.ts'

const handlers = new Map(
  Object.entries({
    ...stateHandlers,
    ...bodyHandlers,
    ...faceHandlers,
    ...hairHandlers,
    ...clothingHandlers,
    ...poseHandlers,
    ...sceneHandlers,
    ...qaHandlers,
    ...matchHandlers,
    ...varyHandlers,
  }) as [string, (h: EngineApi, input: unknown) => unknown][],
)

export const engineCommands: ReadonlySet<string> = new Set(handlers.keys())

export async function runCommand(h: EngineApi, command: string, input: unknown): Promise<unknown> {
  const handler = handlers.get(command)
  if (!handler) throw Error('Unknown engine command "' + command + '".')
  await h.idle()
  return handler(h, input)
}
