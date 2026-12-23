// What the daemon and the worker that holds the sandbox say to each other. The worker answers the
// start, and then every result, with exactly one reply.
import type {ScriptFunction} from './api.ts'

export interface Place {
  readonly line: number
  readonly column: number
}

export interface ScriptStart {
  readonly source: string
  /** The name in error messages, such as `character.js`. */
  readonly name: string
  readonly args: unknown
  readonly functions: ReadonlyArray<ScriptFunction>
  /** How long the script itself may run, without the commands it waits for. */
  readonly timeMs: number
  readonly memoryBytes: number
  readonly maxCalls: number
}

export interface ScriptCall {
  readonly id: number
  readonly command: string
  readonly args: ReadonlyArray<unknown>
  readonly at: Place | null
}

export type ScriptReply =
  | {
      /** `waiting`: for a result, or, when no call is open, for something that never comes. */
      readonly state: 'waiting' | 'finished'
      readonly calls: ReadonlyArray<ScriptCall>
      readonly log: ReadonlyArray<string>
    }
  | {
      readonly state: 'failed'
      readonly reason: 'error' | 'time' | 'memory'
      readonly message: string
      readonly at: Place | null
    }

export interface ScriptResult {
  readonly id: number
  readonly value: unknown
}
