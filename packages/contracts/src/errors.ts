import * as Schema from 'effect/Schema'

export const ERROR_CODES = [
  'invalid_input',
  'unknown_command',
  'no_session',
  'session_exists',
  'session_busy',
  'page_crashed',
  'engine_error',
  'unavailable',
  'not_found',
  'setup_required',
  'terms_required',
  'daemon_unreachable',
  'unauthorized',
  'internal',
] as const
export const ErrorCode = Schema.Literals(ERROR_CODES)
export type ErrorCode = typeof ErrorCode.Type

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

export const exitCodeFor = (code: ErrorCode): 1 | 2 => (code === 'invalid_input' || code === 'unknown_command' ? 2 : 1)

export const ErrorBody = Schema.Struct({
  code: ErrorCode,
  message: Schema.String,
  hint: Schema.optionalKey(Schema.String),
  details: Schema.optionalKey(Schema.Unknown),
})
export type ErrorBody = typeof ErrorBody.Type

const Hint = Schema.optionalKey(Schema.String)

export const InputIssue = Schema.Struct({
  path: Schema.String,
  message: Schema.String,
})
export type InputIssue = typeof InputIssue.Type

export class InvalidInput extends Schema.TaggedError<InvalidInput>()('InvalidInput', {
  reason: Schema.String,
  command: Schema.optionalKey(Schema.String),
  issues: Schema.optionalKey(Schema.Array(InputIssue)),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'invalid_input'
  }
  override get message() {
    if (this.command !== undefined && this.issues !== undefined && this.issues.length > 0) {
      return `Invalid input for ${this.command}: ${this.issues.map(issue => `${issue.path}: ${issue.message}`).join('; ')}`
    }
    return this.reason
  }
}

export class UnknownCommand extends Schema.TaggedError<UnknownCommand>()('UnknownCommand', {
  command: Schema.String,
  kind: Schema.Literals(['command', 'tool']),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'unknown_command'
  }
  override get message() {
    return `Unknown ${this.kind} "${this.command}".`
  }
}

export class SessionNotFound extends Schema.TaggedError<SessionNotFound>()('SessionNotFound', {
  session: Schema.NullOr(Schema.String),
  reason: Schema.Literals(['notSelected', 'notFound', 'notLive', 'notOpen']),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'no_session'
  }
  override get message() {
    switch (this.reason) {
      case 'notSelected':
        return 'No session selected.'
      case 'notFound':
        return `No session named "${this.session}".`
      case 'notLive':
        return `Session "${this.session}" is not live.`
      case 'notOpen':
        return `Session "${this.session}" is not open.`
    }
  }
}

export class SessionExists extends Schema.TaggedError<SessionExists>()('SessionExists', {
  session: Schema.String,
  live: Schema.Boolean,
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'session_exists'
  }
  override get message() {
    return this.live ? `Session "${this.session}" is already open.` : `Session "${this.session}" already exists.`
  }
}

export class SessionBusy extends Schema.TaggedError<SessionBusy>()('SessionBusy', {
  session: Schema.String,
  queued: Schema.Int,
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'session_busy'
  }
  override get message() {
    return `Session "${this.session}" is busy (${this.queued} queued).`
  }
}

export class EngineBusy extends Schema.TaggedError<EngineBusy>()('EngineBusy', {
  operation: Schema.String,
}) {
  get code(): ErrorCode {
    return 'session_busy'
  }
  override get message() {
    return `The engine is busy with ${this.operation}.`
  }
}

export class TooManyStreams extends Schema.TaggedError<TooManyStreams>()('TooManyStreams', {
  rpc: Schema.String,
  limit: Schema.Int,
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'session_busy'
  }
  override get message() {
    return `This connection already has ${this.limit} ${this.rpc} streams open, the most it may.`
  }
}

export class EngineCrashed extends Schema.TaggedError<EngineCrashed>()('EngineCrashed', {
  session: Schema.String,
  reason: Schema.String,
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'page_crashed'
  }
  override get message() {
    return `Session "${this.session}" lost its editor page: ${this.reason}`
  }
}

export class EngineFailure extends Schema.TaggedError<EngineFailure>()('EngineFailure', {
  reason: Schema.String.check(Schema.isMaxLength(2000)),
  stage: Schema.Literals(['start', 'command', 'restore', 'render', 'export', 'project']),
  command: Schema.optionalKey(Schema.String),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'engine_error'
  }
  override get message() {
    return this.reason
  }
}

export class FeatureUnavailable extends Schema.TaggedError<FeatureUnavailable>()('FeatureUnavailable', {
  feature: Schema.String,
  reason: Schema.String,
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'unavailable'
  }
  override get message() {
    return this.reason
  }
}

export const NotFoundResource = Schema.Literals([
  'snapshot',
  'statePath',
  'file',
  'foreignFile',
  'projectFile',
  'undo',
  'redo',
  'route',
  'agentThread',
  'recreation',
])
export type NotFoundResource = typeof NotFoundResource.Type

export class NotFound extends Schema.TaggedError<NotFound>()('NotFound', {
  resource: NotFoundResource,
  id: Schema.String,
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'not_found'
  }
  override get message() {
    switch (this.resource) {
      case 'snapshot':
        return `No snapshot "${this.id}".`
      case 'statePath':
        return `No value at "${this.id}".`
      case 'file':
        return `No file at ${this.id}.`
      case 'foreignFile':
        return 'Only files produced by this daemon can be fetched.'
      case 'projectFile':
        return `Cannot read ${this.id}.`
      case 'undo':
        return 'Nothing to undo.'
      case 'redo':
        return 'Nothing to redo.'
      case 'route':
        return `No route ${this.id}.`
      case 'agentThread':
        return `No conversation "${this.id}".`
      case 'recreation':
        return `No recreation in session "${this.id}".`
    }
  }
}

export class SetupRequired extends Schema.TaggedError<SetupRequired>()('SetupRequired', {
  missing: Schema.Array(Schema.String),
  reason: Schema.optionalKey(Schema.String),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'setup_required'
  }
  override get message() {
    if (this.reason !== undefined) return `The editor could not load the character: ${this.reason}`
    return `Character files are missing: ${this.missing.join(', ')}.`
  }
}

export class TermsRequired extends Schema.TaggedError<TermsRequired>()('TermsRequired', {
  requestedBy: Schema.Literals(['person', 'agent']),
  terms: Schema.optionalKey(Schema.String),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'terms_required'
  }
  override get message() {
    return this.requestedBy === 'agent'
      ? 'Only the person using this computer can accept the publisher terms.'
      : 'Setup downloads files under publisher terms that you must accept first.'
  }
}

export class DaemonUnreachable extends Schema.TaggedError<DaemonUnreachable>()('DaemonUnreachable', {
  reason: Schema.Literals(['notStarted', 'connectionLost']),
  logPath: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(Schema.Defect()),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'daemon_unreachable'
  }
  override get message() {
    return this.reason === 'notStarted' ? 'The exhuman daemon did not start.' : 'Lost the daemon connection.'
  }
}

export class Unauthorized extends Schema.TaggedError<Unauthorized>()('Unauthorized', {
  reason: Schema.Literals(['token', 'host', 'origin', 'loginCode', 'codeNeedsToken']),
  origin: Schema.optionalKey(Schema.String),
  hint: Hint,
}) {
  get code(): ErrorCode {
    return 'unauthorized'
  }
  override get message() {
    switch (this.reason) {
      case 'token':
        return 'Missing or wrong daemon token.'
      case 'host':
        return 'Loopback host required.'
      case 'origin':
        return `Origin ${this.origin ?? '(unknown)'} is not allowed.`
      case 'loginCode':
        return 'This login link has expired or was already used.'
      case 'codeNeedsToken':
        return 'Login codes need the daemon token.'
    }
  }
}

export class InternalError extends Schema.TaggedError<InternalError>()('InternalError', {
  operation: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  get code(): ErrorCode {
    return 'internal'
  }
  override get message() {
    return `Internal error during ${this.operation}.`
  }
}

export const CommandError = Schema.Union([
  InvalidInput,
  UnknownCommand,
  SessionNotFound,
  SessionExists,
  SessionBusy,
  EngineCrashed,
  EngineFailure,
  FeatureUnavailable,
  NotFound,
  SetupRequired,
  TermsRequired,
  InternalError,
])
export type CommandError = typeof CommandError.Type

export const ExhError = Schema.Union([
  InvalidInput,
  UnknownCommand,
  SessionNotFound,
  SessionExists,
  SessionBusy,
  EngineBusy,
  TooManyStreams,
  EngineCrashed,
  EngineFailure,
  FeatureUnavailable,
  NotFound,
  SetupRequired,
  TermsRequired,
  DaemonUnreachable,
  Unauthorized,
  InternalError,
])
export type ExhError = typeof ExhError.Type

export const isExhError = Schema.is(ExhError)

export const toErrorBody = (error: ExhError): ErrorBody => {
  const hint = 'hint' in error ? error.hint : undefined
  const details =
    error._tag === 'InvalidInput' && error.issues !== undefined
      ? {issues: error.issues}
      : error._tag === 'TermsRequired' && error.terms !== undefined
        ? {terms: error.terms}
        : undefined
  return {
    code: error.code,
    message: error.message,
    ...(hint !== undefined ? {hint} : {}),
    ...(details !== undefined ? {details} : {}),
  }
}
