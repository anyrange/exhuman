// All commands, in display order. Each group lives in one file under commands/.
import type {AnyCommand} from './spec.ts'
import {sessionCommands} from './commands/session.ts'
import {stateCommands} from './commands/state.ts'
import {bodyCommands} from './commands/body.ts'
import {faceCommands} from './commands/face.ts'
import {hairCommands} from './commands/hair.ts'
import {clothingCommands} from './commands/clothing.ts'
import {poseCommands} from './commands/pose.ts'
import {sceneCommands} from './commands/scene.ts'
import {outputCommands} from './commands/output.ts'
import {metaCommands} from './commands/meta.ts'

export const commands: AnyCommand[] = [
  ...metaCommands,
  ...sessionCommands,
  ...stateCommands,
  ...bodyCommands,
  ...faceCommands,
  ...hairCommands,
  ...clothingCommands,
  ...poseCommands,
  ...sceneCommands,
  ...outputCommands,
] as AnyCommand[]

export const commandMap = new Map(commands.map(c => [c.name, c]))
if (commandMap.size !== commands.length) throw new Error('Duplicate command names in the registry')
