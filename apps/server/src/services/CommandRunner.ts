// Runs commands: decodes the input with the command's contract, finds what implements it, queues it on
// its session, journals it and announces it.
import {
  decodeCommandInput,
  findCommand,
  InternalError,
  InvalidInput,
  toErrorBody,
  UnknownCommand,
  type AnyCommand,
  type CommandError,
  type CommandInputDecoded,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import type {Services} from '../commands/handler.ts'
import {daemonHandler, sessionHandler} from '../commands/index.ts'
import {sessionForRun} from '../commands/run.ts'
import {diffValues, prune} from '../journal.ts'
import * as Desk from '../agents/Desk.ts'
import * as Activity from './Activity.ts'
import {isCommandError} from './command-errors.ts'
import * as DaemonLog from './DaemonLog.ts'
import * as EventHub from './EventHub.ts'
import * as Files from './Files.ts'
import type {LiveSession, SessionError} from './LiveSession.ts'
import * as Sessions from './Sessions.ts'

export interface RunRequest {
  readonly command: string
  readonly input?: unknown
  readonly session?: string | undefined
  readonly cwd?: string | undefined
  /** Who is calling: cli, mcp, web, or anything else (default "api"). Shown in history and events. */
  readonly client?: unknown
  /** Merge consecutive journal steps with the same key into one undo step (see Journal.record). */
  readonly coalesce?: unknown
  /** The only folders it may write files to. Left out: anywhere the person may. */
  readonly writesWithin?: ReadonlyArray<string> | undefined
}

interface Job {
  readonly command: string
  readonly input: unknown
  readonly session: string | undefined
  readonly cwd: string | undefined
  readonly client: string
  readonly coalesce: string | undefined
  readonly opened?: boolean
}

export class CommandRunner extends Context.Service<
  CommandRunner,
  {
    /** Run one command. It goes on to its end when the caller stops waiting: an edit is never cut short. */
    readonly run: (request: RunRequest) => Effect.Effect<unknown, CommandError>
  }
>()('exh/CommandRunner') {}

/** A short, safe label for the calling client. */
export const clientLabel = (value: unknown): string =>
  typeof value === 'string' && /^[\w.-]{1,32}$/.test(value) ? value : 'api'

const make = Effect.gen(function* () {
  const activity = yield* Activity.Activity
  const events = yield* EventHub.EventHub
  const log = yield* DaemonLog.DaemonLog
  const sessions = yield* Sessions.Sessions
  const services = yield* Effect.context<Services>()

  /** Execute on the session's queue. `nested` calls, from `run`, belong to its journal step. */
  const inSession = (
    command: AnyCommand,
    input: unknown,
    session: LiveSession,
    job: Job,
    nested: boolean,
  ): Effect.Effect<unknown, SessionError, Services> => {
    // Edits that merge into one undo step are steps of a drag: the page may fit clothes and hair at its end.
    const live = job.coalesce !== undefined && !nested
    const engine = (value: unknown) => session.runCommand(command.name, value, {live})
    const call = Effect.fnUntraced(function* (name: string, value: unknown) {
      const step = findCommand(name)
      if (step === undefined) return yield* new UnknownCommand({command: name, kind: 'command'})
      if (!step.batchable) return yield* new InvalidInput({reason: `${name} cannot run inside a batch.`})
      return yield* inSession(step, yield* decodeCommandInput(step, value), session, job, true)
    })
    const handler = sessionHandler(command.name)
    const work = Effect.suspend((): Effect.Effect<unknown, SessionError, Services> =>
      handler === undefined
        ? engine(input)
        : handler(
            {session, sessionName: job.session, cwd: job.cwd, client: job.client, opened: job.opened, engine, call},
            input,
          ),
    )
    if (nested) return work
    if (!command.journaled) return command.readOnly ? work : Effect.tap(work, () => session.readState)
    return Effect.gen(function* () {
      const {client, coalesce} = job
      const {result, entry} = yield* session.mutate(command.name, input, work, {client, coalesce})
      // A command that lists its changes in words does not need the paths of the state as well.
      if (Predicate.hasProperty(result, 'changes'))
        return {...result, changes: entry ? result.changes : [], revision: session.journal.revision}
      const summary = {
        changed: entry?.changed ?? [],
        revision: session.journal.revision,
        diff: entry ? diffValues(entry.before, entry.after, 4, '', 24) : [],
        ...(entry?.merged ? {coalesced: true} : {}),
      }
      return Predicate.isObject(result) && !Array.isArray(result) ? {...result, ...summary} : {result, ...summary}
    })
  }

  const execute = Effect.fnUntraced(function* (command: AnyCommand | undefined, job: Job) {
    if (command === undefined)
      return yield* new UnknownCommand({
        command: job.command,
        kind: 'command',
        hint: 'List commands with `exh describe`.',
      })
    const input = yield* decodeCommandInput(command, job.input)
    if (command.scope === 'local')
      return yield* new InvalidInput({reason: `${command.name} runs in the CLI, not the daemon.`})
    if (command.scope === 'daemon') {
      const handler = daemonHandler(command.name)
      if (handler === undefined) return yield* Effect.die(new Error(`${command.name} has no implementation`))
      return yield* handler({sessionName: job.session, cwd: job.cwd, client: job.client}, input)
    }
    if (command.name === 'run') {
      const {session, opened} = yield* sessionForRun(job.session, job.cwd, input as CommandInputDecoded<'run'>)
      return yield* session.enqueue(inSession(command, input, session, {...job, session: session.name, opened}, false))
    }
    const session = yield* sessions.get(job.session)
    return yield* session.enqueue(inSession(command, input, session, job, false))
  })

  /** What the caller is told; anything a command should not answer with goes to the log instead. */
  const answerable = (command: string, cause: Cause.Cause<SessionError>): CommandError => {
    const error = Cause.squash(cause)
    if (isCommandError(error) && error._tag !== 'InternalError') return error
    const why = Predicate.hasProperty(error, 'cause')
      ? `${Cause.pretty(cause)} ${String(error.cause)}`
      : Cause.pretty(cause)
    log.line(`${command}: ${why}`)
    return isCommandError(error) ? error : new InternalError({operation: command})
  }

  /** The activity feed: one `command` event per request, from any client. */
  const announce = (job: Job, readOnly: boolean, ms: number, outcome: Exit.Exit<unknown, CommandError>) => {
    const named = Predicate.hasProperty(job.input, 'name') ? job.input.name : undefined
    const session =
      job.command === 'session.open' || job.command === 'session.close'
        ? (named ?? job.session ?? 'default')
        : (job.session ?? (findCommand(job.command)?.scope === 'daemon' ? null : 'default'))
    const result: Record<string, unknown> =
      Exit.isSuccess(outcome) && Predicate.isObject(outcome.value) ? {...outcome.value} : {}
    let input = prune(job.input ?? {}, 3, 12)
    if (JSON.stringify(input).length > 2000) input = '<large input>'
    events.publish({
      type: 'command',
      session,
      command: job.command,
      client: job.client,
      readOnly,
      ms,
      at: new Date().toISOString(),
      input,
      ...(job.coalesce ? {coalesce: job.coalesce} : {}),
      ok: Exit.isSuccess(outcome),
      ...(Exit.isFailure(outcome) ? {error: toErrorBody(Cause.squash(outcome.cause) as CommandError)} : {}),
      ...(Array.isArray(result.changed)
        ? {
            changed: result.changed,
            revision: result.revision,
            diff: Array.isArray(result.diff) ? result.diff.slice(0, 8) : [],
          }
        : {}),
      ...(typeof result.path === 'string' ? {path: result.path} : {}),
    })
  }

  const run = Effect.fn('CommandRunner.run')(function* (request: RunRequest) {
    activity.touch()
    const started = Date.now()
    const command = findCommand(request.command)
    const job: Job = {
      command: request.command,
      input: request.input,
      session: request.session,
      cwd: request.cwd,
      client: clientLabel(request.client),
      coalesce: typeof request.coalesce === 'string' ? request.coalesce.slice(0, 128) : undefined,
    }
    const fiber = yield* execute(command, job).pipe(
      Effect.provideContext(services),
      Effect.provideService(Files.WritesWithin, request.writesWithin),
      Effect.catchCause(cause => Effect.fail(answerable(job.command, cause))),
      Effect.onExit(exit => Effect.sync(() => announce(job, command?.readOnly ?? true, Date.now() - started, exit))),
      Effect.forkDetach,
    )
    return yield* Fiber.join(fiber)
  })

  yield* (yield* Desk.Desk).openRunner(run)
  return CommandRunner.of({run})
})

export const layer = Layer.effect(CommandRunner, make)
