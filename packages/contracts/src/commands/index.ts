import type {AnyCommand} from '../command.ts'
import {agentCommands} from './agent.ts'
import {animationCommands} from './animation.ts'
import {bodyCommands} from './body.ts'
import {characterCommands} from './character.ts'
import {clothingCommands} from './clothing.ts'
import {diffCommands} from './diff.ts'
import {faceCommands} from './face.ts'
import {hairCommands} from './hair.ts'
import {matchCommands} from './match.ts'
import {metaCommands} from './meta.ts'
import {outputCommands} from './output.ts'
import {poseCommands} from './pose.ts'
import {qaCommands} from './qa.ts'
import {sceneCommands} from './scene.ts'
import {sessionCommands} from './session.ts'
import {stateCommands} from './state.ts'

export const commands = [
  ...metaCommands,
  ...sessionCommands,
  ...characterCommands,
  ...stateCommands,
  ...bodyCommands,
  ...faceCommands,
  ...hairCommands,
  ...clothingCommands,
  ...poseCommands,
  ...animationCommands,
  ...sceneCommands,
  ...outputCommands,
  ...diffCommands,
  ...qaCommands,
  ...matchCommands,
  ...agentCommands,
] as const

export type Commands = (typeof commands)[number]
export type KnownCommandName = Commands['name']
export type CommandOf<N extends KnownCommandName> = Extract<Commands, {readonly name: N}>
export type CommandInput<N extends KnownCommandName> = CommandOf<N>['input']['Encoded']
export type CommandInputDecoded<N extends KnownCommandName> = CommandOf<N>['input']['Type']
export type CommandOutput<N extends KnownCommandName> = CommandOf<N>['output']['Type']
export type CommandOutputEncoded<N extends KnownCommandName> = CommandOf<N>['output']['Encoded']

export const allCommands: ReadonlyArray<AnyCommand> = commands

export const commandsByName: ReadonlyMap<string, AnyCommand> = new Map(
  allCommands.map(command => [command.name, command]),
)
if (commandsByName.size !== allCommands.length) {
  throw new globalThis.Error('Duplicate command names in the registry')
}

export const findCommand = (name: string): AnyCommand | undefined => commandsByName.get(name)

export * from './agent.ts'
export * from './animation.ts'
export * from './beard.ts'
export * from './body.ts'
export * from './character.ts'
export * from './clothing.ts'
export * from './face.ts'
export * from './hair.ts'
export * from './match.ts'
export * from './meta.ts'
export * from './output.ts'
export * from './pose.ts'
export * from './diff.ts'
export * from './qa.ts'
export * from './scene.ts'
export * from './session.ts'
export * from './state.ts'
