// Structured errors shared by the CLI, daemon and MCP server.
// Every failure leaves the process as {error:{code,message,hint?}}.

export type ErrorCode =
  | 'invalid_input'
  | 'unknown_command'
  | 'no_session'
  | 'session_exists'
  | 'session_busy'
  | 'page_crashed'
  | 'engine_error'
  | 'unavailable'
  | 'not_found'
  | 'setup_required'
  | 'terms_required'
  | 'daemon_unreachable'
  | 'unauthorized'
  | 'internal'

export interface ErrorBody {
  code: ErrorCode
  message: string
  hint?: string
  details?: unknown
}

/**
 * What an error is about, for callers that react to it rather than print it. The RPC server
 * builds the contract's typed errors from these; the HTTP body, the CLI and MCP do not carry them.
 */
export type ErrorFacts =
  | {kind: 'input'; command: string; issues: {path: string; message: string}[]}
  | {kind: 'session'; session: string | null; reason: 'notSelected' | 'notFound' | 'notLive' | 'notOpen'}
  | {kind: 'sessionExists'; session: string; live: boolean}
  | {kind: 'crash'; session: string; reason: string}
  | {
      kind: 'missing'
      resource: 'snapshot' | 'statePath' | 'file' | 'foreignFile' | 'projectFile' | 'undo' | 'redo'
      id: string
    }
  | {kind: 'setup'; reason: string}

export class ExhError extends Error {
  code: ErrorCode
  hint?: string | undefined
  details?: unknown
  facts?: ErrorFacts | undefined
  /** The step of a `run` batch that failed, counted from 1. */
  step?: {index: number; command: string} | undefined

  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown, facts?: ErrorFacts) {
    super(message)
    this.code = code
    this.hint = hint
    this.details = details
    this.facts = facts
  }

  toJSON(): ErrorBody {
    const body: ErrorBody = {code: this.code, message: this.message}
    if (this.hint) body.hint = this.hint
    if (this.details !== undefined) body.details = this.details
    return body
  }
}

export function toErrorBody(error: unknown): ErrorBody {
  if (error instanceof ExhError) return error.toJSON()
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    'message' in error &&
    typeof (error as any).code === 'string' &&
    !(error instanceof Error && (error as any).code?.startsWith?.('E'))
  ) {
    return error as ErrorBody
  }
  const message = error instanceof Error ? error.message : String(error)
  return {code: 'internal', message}
}

/** Playwright wraps in-page errors as "page.evaluate: Error: <message>\n    at ...". */
export function pageErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const match = text.match(/^(?:page|frame)\.evaluate: (?:\w*Error: )?([\s\S]*?)(?:\n\s+at |$)/)
  return (match?.[1] ?? text).trim()
}

/**
 * Errors thrown by the editor-side command code are plain Errors. Sort the ones
 * that are about the request (bad key, out-of-range value, missing precondition)
 * or about a missing optional feature from genuine engine failures.
 */
export function classifyPageError(message: string): ExhError {
  if (/not installed|needs the optional|is locked on a rigged|fixed \(non-parametric\)|unavailable/i.test(message)) {
    return new ExhError(
      'unavailable',
      message,
      'This needs content or a step exhuman does not provide here; see `exh guide errors`.',
    )
  }
  if (
    /^(Unknown |No garment|Region "|Give |Eye preset index|Invalid path|Apply a hairstyle)|must be within|takes a #hex color|cannot be set per zone|does not exist on|read-only diagnostic/.test(
      message,
    )
  ) {
    return new ExhError(
      'invalid_input',
      message,
      'Valid keys and ranges: `exh describe <command>`, `exh catalog.list <kind>`, `exh body.params`.',
    )
  }
  return new ExhError('engine_error', message, 'The editor reported this; `exh daemon.logs` has details.')
}

export const HTTP_STATUS: Record<ErrorCode, number> = {
  invalid_input: 400,
  unknown_command: 404,
  no_session: 404,
  not_found: 404,
  session_exists: 409,
  session_busy: 409,
  page_crashed: 410,
  engine_error: 422,
  unavailable: 501,
  setup_required: 412,
  terms_required: 412,
  daemon_unreachable: 503,
  unauthorized: 401,
  internal: 500,
}
