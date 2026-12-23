// What a command implemented in the daemon is given, and the shape of the handler tables beside this file.
import type {CommandInputDecoded, KnownCommandName} from '@exhuman/contracts'
import type * as Effect from 'effect/Effect'
import type * as Agents from '../agents/Agents.ts'
import type * as Activity from '../services/Activity.ts'
import type * as EngineHost from '../services/EngineHost.ts'
import type * as Files from '../services/Files.ts'
import type {LiveSession, SessionError} from '../services/LiveSession.ts'
import type * as Sessions from '../services/Sessions.ts'
import type * as Setup from '../services/Setup.ts'
import type * as Shutdown from '../services/Shutdown.ts'

export interface Caller {
  /** The session the caller selected (--session / EXH_SESSION), if any. */
  readonly sessionName?: string | undefined
  /** The caller's working directory, for resolving relative output paths. */
  readonly cwd?: string | undefined
  /** Which kind of client sent the command (cli, mcp, web, api). */
  readonly client: string
}

/** The services a handler may use. */
export type Services =
  | Activity.Activity
  | Agents.Agents
  | EngineHost.EngineHost
  | Files.Files
  | Sessions.Sessions
  | Setup.Setup
  | Shutdown.Shutdown

export type Handled = Effect.Effect<unknown, SessionError, Services>

export interface SessionCaller extends Caller {
  readonly session: LiveSession
  /** Whether this call opened the session (only `run` does). */
  readonly opened?: boolean | undefined
  /** Run this command's engine handler (packages/engine/src/commands) in the session's page. */
  readonly engine: (input: unknown) => Effect.Effect<any, SessionError>
  /** Call another command in the same session, inside the same journal step. */
  readonly call: (name: string, input: unknown) => Handled
}

/** Command name → implementation, with the input its contract decodes to: commands without a session. */
export type DaemonHandlers = {
  readonly [N in KnownCommandName]?: (caller: Caller, input: CommandInputDecoded<N>) => Handled
}

/** The same for commands that work on one session. */
export type SessionHandlers = {
  readonly [N in KnownCommandName]?: (caller: SessionCaller, input: CommandInputDecoded<N>) => Handled
}
