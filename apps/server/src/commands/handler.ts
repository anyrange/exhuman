// What a command implemented in the daemon is given, and the shape of the handler tables beside this file.
import type {CommandInputDecoded, KnownCommandName} from '@exhuman/contracts'

export interface RunEnv {
  /** The live Session (daemon/session.ts); undefined for daemon-scope commands. */
  session: any
  /** The session name the caller selected (--session / EXH_SESSION), if any. */
  sessionName?: string | undefined
  /** The caller's working directory, for resolving relative output paths. */
  cwd?: string | undefined
  /** Which kind of client sent the command (cli, mcp, web, api). */
  client?: string | undefined
  /** Run this command's engine handler (packages/engine/src/commands) in the session's page. */
  engine(input: unknown): Promise<any>
  /** Call another command in the same session, inside the same journal step. */
  call(name: string, input: unknown): Promise<unknown>
  /** Daemon-side services (sessions, files). */
  services: any
}

/** Command name → its implementation, with the input its contract decodes to. */
export type Handlers = {
  [N in KnownCommandName]?: (env: RunEnv, input: CommandInputDecoded<N>) => Promise<unknown>
}
