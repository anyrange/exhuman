// The error the CLI and the MCP server throw and print, as {error:{code,message,hint?,fix?}}. The daemon
// works with the typed errors of @exhuman/contracts, which the CLI loads only when it needs them.
import type {ErrorBody as DaemonErrorBody, ErrorCode} from '@exhuman/contracts'

export type {ErrorCode}

export interface ErrorBody extends DaemonErrorBody {
  /** The corrected call, only when there is no doubt about it (mistakes.ts). */
  readonly fix?: string | undefined
}

export class ExhError extends Error {
  readonly code: ErrorCode
  readonly hint: string | undefined
  readonly details: unknown

  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown) {
    super(message)
    this.code = code
    this.hint = hint
    this.details = details
  }

  toJSON(): ErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? {hint: this.hint} : {}),
      ...(this.details !== undefined ? {details: this.details} : {}),
    }
  }
}

export const toErrorBody = (error: unknown): ErrorBody =>
  error instanceof ExhError
    ? error.toJSON()
    : {code: 'internal', message: error instanceof Error ? error.message : String(error)}
