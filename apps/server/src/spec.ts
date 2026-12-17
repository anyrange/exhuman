// The single source of truth for every exhuman command. The CLI parser and
// --help, `exh describe`, the MCP tool catalog and the daemon's HTTP validation
// are all derived from these definitions. Adding a command = adding one entry.
import {z} from 'zod'

export type Scope =
  | 'local' // runs inside the CLI process (setup, guide, describe, doctor)
  | 'daemon' // runs in the daemon without a session (session.list, daemon.status)
  | 'session' // runs against one named session

// Helpers available to a command running in the daemon. Defined in daemon/session.ts.
export interface RunEnv {
  /** The live Session (daemon/session.ts); undefined for daemon-scope commands. */
  session: any
  /** The session name the caller selected (--session / EXH_SESSION), if any. */
  sessionName?: string | undefined
  /** The caller's working directory, for resolving relative output paths. */
  cwd?: string | undefined
  /** Which kind of client sent the command (cli, mcp, web, api). */
  client?: string | undefined
  /** Run a function inside the session's editor page. `fn` is serialized, so it
   *  must be self-contained: it receives (h, input) where h is window.exhuman. */
  page<T = unknown>(fn: (h: any, input: any) => T | Promise<T>, input?: unknown): Promise<T>
  /** Call another command in the same session, inside the same journal step. */
  call(name: string, input: unknown): Promise<unknown>
  /** Daemon-side services (sessions, files). */
  services: any
}

export interface Example {
  /** CLI form, without the leading `exh`. */
  cli: string
  /** Equivalent JSON input (MCP / HTTP). */
  input?: Record<string, unknown>
  note?: string
}

export interface CommandDef<
  I extends z.ZodType = z.ZodType,
  O extends z.ZodType = z.ZodType,
  N extends string = string,
> {
  /** Kept as a literal type so clients (the web UI) can derive typed inputs per command. */
  name: N
  group: string
  summary: string
  description?: string
  input: I
  output: O
  scope: Scope
  /** Read-only commands never touch the journal and can run while others wait. */
  readOnly: boolean
  /** Record a journal step (undo/redo). Defaults to !readOnly. History commands manage it themselves. */
  journal?: boolean
  /** May run inside `exh run` batches. Defaults to true for session commands. */
  batchable?: boolean
  /** Input keys that may be given positionally on the CLI, in order. */
  positional?: string[]
  /** An input key of record type that collects bare `key=value` CLI arguments. */
  assignments?: string
  /** Exposed as its own MCP tool; others are reachable through `run` / `describe`. */
  mcp?: boolean
  examples?: Example[]
  /** Licence or usage notices to surface whenever this command produces output. */
  notices?: string[]
  /** In-page implementation. Serialized into the browser, see RunEnv.page. */
  page?: (h: any, input: z.infer<I>) => unknown
  /** Daemon-side implementation (wins over `page` when present). */
  run?: (env: RunEnv, input: z.infer<I>) => Promise<z.infer<O>> | z.infer<O>
}

export function command<const N extends string, I extends z.ZodType, O extends z.ZodType>(
  def: CommandDef<I, O, N>,
): CommandDef<I, O, N> {
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)*$/.test(def.name)) throw new Error(`Invalid command name ${def.name}`)
  if (def.scope === 'session' && !def.page && !def.run) throw new Error(`${def.name} has no implementation`)
  return def
}

export type AnyCommand = CommandDef<z.ZodType, z.ZodType>

// Shared schema pieces.
export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #RRGGBB color')
export const filePath = z.string().min(1).describe('Absolute path, or relative to the CLI working directory')
export const changeSummary = z
  .object({
    changed: z.array(z.string()).describe('State paths that changed (top two levels)'),
    revision: z.number().int().describe('Journal revision after the command'),
  })
  .passthrough()

export function jsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'input'): Record<string, unknown> {
  const out = z.toJSONSchema(schema, {io, unrepresentable: 'any'}) as Record<string, unknown>
  delete out.$schema
  return out
}

/** Every top-level input field, unwrapped, with its description and kind. */
export interface FieldInfo {
  key: string
  kind: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'record' | 'object' | 'unknown'
  description?: string
  optional: boolean
  defaultValue?: unknown
  values?: string[]
  item?: FieldInfo['kind']
}

function unwrap(schema: any): {inner: any; optional: boolean; defaultValue?: unknown} {
  let inner = schema
  let optional = false
  let defaultValue: unknown
  for (let i = 0; i < 8; i++) {
    const type = inner?.def?.type
    if (type === 'optional' || type === 'nullable') {
      optional = true
      inner = inner.def.innerType
      continue
    }
    if (type === 'default' || type === 'prefault') {
      optional = true
      const v = inner.def.defaultValue
      defaultValue = typeof v === 'function' ? v() : v
      inner = inner.def.innerType
      continue
    }
    if (type === 'pipe') {
      inner = inner.def.in
      continue
    }
    break
  }
  return {inner, optional, defaultValue}
}

function kindOf(schema: any): FieldInfo['kind'] {
  const type = schema?.def?.type
  if (type === 'string') return 'string'
  if (type === 'number' || type === 'int') return 'number'
  if (type === 'boolean') return 'boolean'
  if (type === 'enum' || type === 'literal') return 'enum'
  if (type === 'array') return 'array'
  if (type === 'record') return 'record'
  if (type === 'object') return 'object'
  if (type === 'union') {
    const kinds = new Set((schema.def.options as any[]).map(o => kindOf(unwrap(o).inner)))
    if (kinds.size === 1) return [...kinds][0]!
  }
  return 'unknown'
}

export function fields(schema: z.ZodType): FieldInfo[] {
  const {inner} = unwrap(schema)
  if (inner?.def?.type !== 'object') return []
  return Object.entries(inner.shape as Record<string, any>).map(([key, value]) => {
    const {inner: field, optional, defaultValue} = unwrap(value)
    const kind = kindOf(field)
    const info: FieldInfo = {key, kind, optional, description: value.description ?? field.description}
    if (defaultValue !== undefined) info.defaultValue = defaultValue
    if (kind === 'enum')
      info.values =
        field.def.type === 'literal' ? field.def.values.map(String) : Object.values(field.def.entries).map(String)
    if (kind === 'array') info.item = kindOf(unwrap(field.def.element).inner)
    return info
  })
}
