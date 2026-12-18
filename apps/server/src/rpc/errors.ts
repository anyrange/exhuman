// Daemon errors → the contract's typed errors. Every ErrorCode the daemon can answer with has one
// place here; anything else is an InternalError whose cause goes to the daemon log, not the client.
import {
  EngineCrashed,
  EngineFailure,
  FeatureUnavailable,
  InternalError,
  InvalidInput,
  NotFound,
  SessionBusy,
  SessionExists,
  SessionNotFound,
  SetupRequired,
  TermsRequired,
  UnknownCommand,
  type CommandError,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {toErrorBody, type ErrorFacts, ExhError} from '../errors.ts'
import type {Manager} from '../daemon/manager.ts'

/** What was being attempted, for errors that name it. */
export interface Attempt {
  readonly command: string
  readonly session?: string | undefined
}

const REASON_LIMIT = 2000

const STAGES: Record<string, EngineFailure['stage']> = {
  'session.open': 'start',
  'session.save': 'project',
  'snapshot.restore': 'restore',
  undo: 'restore',
  redo: 'restore',
  render: 'render',
  'render.sheet': 'render',
  frame: 'render',
  export: 'export',
}

/** The facts of `kind`, when the error carries them. */
const factsOf = <K extends ErrorFacts['kind']>(error: unknown, kind: K) => {
  const facts = error instanceof ExhError ? error.facts : undefined
  return facts?.kind === kind ? (facts as Extract<ErrorFacts, {kind: K}>) : undefined
}

export const toCommandError = (error: unknown, attempt: Attempt): CommandError => {
  const {code, message, hint: ownHint} = toErrorBody(error)
  const step = error instanceof ExhError ? error.step : undefined
  const command = step?.command ?? attempt.command
  const hinted = (text: string | undefined) => (text === undefined ? {} : {hint: text})
  const hint = hinted(ownHint)
  // These classes build their message from their fields, so the failed step of a batch, which the
  // daemon writes into the message, goes into the hint.
  const stepHint = hinted(
    step === undefined
      ? ownHint
      : [`Step ${step.index} (${step.command}) failed and the whole batch was rolled back.`, ownHint]
          .filter(Boolean)
          .join(' '),
  )
  switch (code) {
    case 'invalid_input': {
      const facts = factsOf(error, 'input')
      return facts === undefined
        ? new InvalidInput({reason: message, command, ...hint})
        : new InvalidInput({reason: message, command: facts.command, issues: facts.issues, ...stepHint})
    }
    case 'unknown_command':
      return new UnknownCommand({command, kind: 'command', ...stepHint})
    case 'no_session': {
      const facts = factsOf(error, 'session')
      return new SessionNotFound({
        session: facts === undefined ? (attempt.session ?? null) : facts.session,
        reason: facts?.reason ?? 'notFound',
        ...stepHint,
      })
    }
    case 'session_exists': {
      const facts = factsOf(error, 'sessionExists')
      return new SessionExists({
        session: facts?.session ?? attempt.session ?? '',
        live: facts?.live ?? true,
        ...hint,
      })
    }
    case 'session_busy':
      return new SessionBusy({session: attempt.session ?? '', queued: 0, ...hint})
    case 'page_crashed': {
      const facts = factsOf(error, 'crash')
      return new EngineCrashed({
        session: facts?.session ?? attempt.session ?? '',
        reason: facts?.reason ?? message,
        ...stepHint,
      })
    }
    case 'engine_error':
      return new EngineFailure({
        reason: message.slice(0, REASON_LIMIT),
        stage: STAGES[command] ?? 'command',
        command,
        ...hint,
      })
    case 'unavailable':
      return new FeatureUnavailable({feature: command, reason: message, ...hint})
    case 'not_found': {
      const facts = factsOf(error, 'missing')
      return facts === undefined
        ? new InternalError({operation: command})
        : new NotFound({resource: facts.resource, id: facts.id, ...stepHint})
    }
    case 'setup_required':
      return new SetupRequired({missing: [], reason: factsOf(error, 'setup')?.reason ?? message, ...hint})
    case 'terms_required':
      return new TermsRequired({requestedBy: 'agent', ...hint})
    case 'daemon_unreachable':
    case 'unauthorized':
    case 'internal':
      return new InternalError({operation: command})
  }
}

/** Call into the daemon's promise code; failures come back typed, and unexpected ones are logged. */
export const attempting = <A>(manager: Manager, attempt: Attempt, run: () => Promise<A>) =>
  Effect.tryPromise({try: run, catch: error => error}).pipe(
    Effect.mapError(error => {
      const mapped = toCommandError(error, attempt)
      if (mapped._tag === 'InternalError')
        manager.log(
          `rpc ${attempt.command}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        )
      return mapped
    }),
  )

/** Log what went wrong and answer with an InternalError that says only which operation failed. */
export const internal = (manager: Manager, operation: string) => (error: unknown) => {
  manager.log(`rpc ${operation}: ${error instanceof Error ? error.message : String(error)}`)
  return new InternalError({operation})
}
