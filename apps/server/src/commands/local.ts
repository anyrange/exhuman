// Commands that run in the CLI process (and in `exh mcp`), without the daemon.
import {readFile} from 'node:fs/promises'
import {
  decodeCommandInput,
  describeCommand,
  findCommand,
  searchCommands,
  toErrorBody,
  type CommandInputDecoded,
  type KnownCommandName,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Result from 'effect/Result'
import {ExhError} from '../errors.ts'
import {paths} from '../paths.ts'

interface LocalEnv {
  /** The session the caller selected (--session / EXH_SESSION), if any. */
  sessionName?: string | undefined
}

type LocalHandlers = {
  [N in KnownCommandName]?: (env: LocalEnv, input: CommandInputDecoded<N>) => Promise<unknown>
}

const localHandlers: LocalHandlers = {
  async guide(_env, input) {
    const {guideText} = await import('../guide.ts')
    return {guide: guideText(input.topic)}
  },
  async describe(_env, input) {
    if (input.command) {
      const command = findCommand(input.command)
      if (!command)
        throw new ExhError(
          'unknown_command',
          `Unknown command "${input.command}".`,
          'List commands with `exh describe`.',
        )
      return {commands: [describeCommand(command)]}
    }
    const list = searchCommands(input.search)
    return {commands: list.map(command => describeCommand(command, !!input.search && list.length <= 3))}
  },
  async setup(_env, input) {
    const setup = await import('../setup.ts')
    if (input.check) return setup.checkSetup()
    if (!input.acceptTerms) {
      throw new ExhError(
        'terms_required',
        'Setup downloads files under publisher terms that you must accept first.',
        'Read the terms printed above (or `exh setup`), then run `exh setup --accept-terms`.',
        {terms: await setup.termsText()},
      )
    }
    const result = await setup.runSetup({
      optional: input.optional,
      progress: line => process.stderr.write(line + '\n'),
    })
    return {ready: result.status.ready, seconds: result.seconds, groups: result.groups, status: result.status}
  },
  async doctor() {
    const {runDoctor} = await import('../doctor.ts')
    return runDoctor()
  },
  async ui(env, input) {
    const {openUi} = await import('../ui.ts')
    return openUi({session: env.sessionName, open: input.open, build: input.build})
  },
  async 'daemon.logs'(_env, input) {
    const path = paths().daemonLog
    const text = await readFile(path, 'utf8').catch(() => '')
    return {path, lines: text.split('\n').filter(Boolean).slice(-input.lines)}
  },
}

/** Run a local command. The contract checks its input here, as the daemon does for the others. */
export async function runLocal(name: string, input: unknown, env: LocalEnv = {}): Promise<unknown> {
  const command = findCommand(name)
  const handler = localHandlers[name as KnownCommandName] as
    | ((env: LocalEnv, input: unknown) => Promise<unknown>)
    | undefined
  if (command === undefined || handler === undefined)
    throw new ExhError('unknown_command', `Unknown command "${name}".`, 'List commands with `exh describe`.')
  const decoded = Effect.runSync(Effect.result(decodeCommandInput(command, input)))
  if (Result.isFailure(decoded)) {
    const {code, message, hint, details} = toErrorBody(decoded.failure)
    throw new ExhError(code, message, hint, details)
  }
  return handler(env, decoded.success)
}
