// Shapes of the daemon's HTTP routes that are not command results (API.md).
export type SessionStatus = 'starting' | 'ready' | 'crashed' | 'closed' | 'parked'

export interface SessionInfo {
  name: string
  status: SessionStatus
  busy: boolean
  queued: number
  preset: string
  characterName: string | null
  revision: number
  undo: number
  redo: number
  snapshots: string[]
  stateHash: string | null
  createdAt: string
  lastUsed: string | null
  source: string | null
  savedPath: string | null
  crashReason?: string
}

export type JsonSchema = {
  type?: string | string[]
  description?: string
  default?: unknown
  enum?: unknown[]
  const?: unknown
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  pattern?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  additionalProperties?: JsonSchema | boolean
  anyOf?: JsonSchema[]
  oneOf?: JsonSchema[]
}

export interface CommandInfo {
  name: string
  group: string
  summary: string
  description?: string
  scope: 'local' | 'daemon' | 'session'
  readOnly: boolean
  journaled: boolean
  mcp: boolean
  positional: string[]
  assignments: string | null
  examples: {cli: string; input?: Record<string, unknown>}[]
  notices: string[]
  inputSchema: JsonSchema
  outputSchema: JsonSchema
}

export interface ApiErrorBody {
  code: string
  message: string
  hint?: string
  details?: unknown
}

interface EventBase {
  session: string | null
  at: string
  revision?: number
}

export type DaemonEvent =
  | (EventBase & {
      type: 'state.changed'
      command: string
      changed: string[]
      stateHash?: string
      client: string | null
      merged?: boolean
    })
  | (EventBase & {
      type: 'command'
      command: string
      client: string
      readOnly: boolean
      ms: number
      input: unknown
      ok: boolean
      error?: ApiErrorBody
      changed?: string[]
      diff?: {path: string; from: unknown; to: unknown}[]
      path?: string
      /** Gesture key: consecutive commands with the same key are one undo step. */
      coalesce?: string | undefined
    })
  | (EventBase & {type: 'session.opened'; preset?: string; recovered?: boolean})
  | (EventBase & {type: 'session.recovered' | 'session.closed'})
  | (EventBase & {type: 'session.crashed'; reason: string})
  | (EventBase & {type: 'snapshot.created'; name: string})
  | (EventBase & {type: 'render'; path: string; view: string})
  | (EventBase & {type: 'export'; path: string; format: string})

export type EventType = DaemonEvent['type']
export const EVENT_TYPES: EventType[] = [
  'state.changed',
  'command',
  'session.opened',
  'session.recovered',
  'session.closed',
  'session.crashed',
  'snapshot.created',
  'render',
  'export',
]

export interface Camera {
  position: [number, number, number]
  target: [number, number, number]
  up?: [number, number, number]
}
