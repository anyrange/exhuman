// Every command the daemon implements itself or wraps; the rest run in the engine page alone.
import {agentHandlers} from './agent.ts'
import {bodyHandlers} from './body.ts'
import {characterHandlers} from './character.ts'
import {clothingHandlers} from './clothing.ts'
import {daemonHandlers} from './daemon.ts'
import {hairHandlers} from './hair.ts'
import type {Caller, Handled, SessionCaller} from './handler.ts'
import {diffHandlers} from './diff.ts'
import {matchHandlers} from '../match/index.ts'
import {outputHandlers} from './output.ts'
import {poseHandlers} from './pose.ts'
import {runHandlers} from './run.ts'
import {sceneHandlers} from './scene.ts'
import {historyHandlers, sessionHandlers} from './session.ts'
import {stateHandlers} from './state.ts'

const withoutSession = {...daemonHandlers, ...sessionHandlers, ...agentHandlers}
const withSession = {
  ...historyHandlers,
  ...stateHandlers,
  ...bodyHandlers,
  ...hairHandlers,
  ...clothingHandlers,
  ...poseHandlers,
  ...sceneHandlers,
  ...outputHandlers,
  ...characterHandlers,
  ...runHandlers,
  ...diffHandlers,
  ...matchHandlers,
}

const find = (table: object, name: string): unknown =>
  Object.hasOwn(table, name) ? (table as Record<string, unknown>)[name] : undefined

/** The implementation of a daemon command. Its input must have been decoded by that command's contract. */
export const daemonHandler = (name: string) =>
  find(withoutSession, name) as ((caller: Caller, input: unknown) => Handled) | undefined

/** The daemon's part of a session command, when it has one. */
export const sessionHandler = (name: string) =>
  find(withSession, name) as ((caller: SessionCaller, input: unknown) => Handled) | undefined
