// Decodes input with the contracts for the daemon's promise code; failures are ExhErrors.
import {
  decodeCommandInput,
  inputIssues,
  type AnyCommand,
  type CommandInputDecoded,
  type InvalidInput,
  type KnownCommandName,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import {ExhError} from './errors.ts'

const invalid = (error: InvalidInput) =>
  new ExhError(
    'invalid_input',
    error.message,
    error.hint,
    {issues: error.issues?.map(issue => `${issue.path}: ${issue.message}`) ?? []},
    {kind: 'input', command: error.command ?? '', issues: [...(error.issues ?? [])]},
  )

/** `input` as the contract of `command` decodes it, with its defaults filled in. */
export function decodeInput(command: AnyCommand, input: unknown): CommandInputDecoded<KnownCommandName> {
  const result = Effect.runSync(Effect.result(decodeCommandInput(command, input)))
  if (Result.isFailure(result)) throw invalid(result.failure)
  return result.success as CommandInputDecoded<KnownCommandName>
}

export function decodeWith<S extends Schema.Codec<unknown, unknown>>(schema: S, input: unknown, what: string) {
  const result = Schema.decodeUnknownResult(schema)(input, {errors: 'all'})
  if (Result.isSuccess(result)) return result.success as S['Type']
  const issues = inputIssues(result.failure.issue).map(issue => `${issue.path}: ${issue.message}`)
  throw new ExhError('invalid_input', `${what}: ${issues.join('; ')}`)
}
