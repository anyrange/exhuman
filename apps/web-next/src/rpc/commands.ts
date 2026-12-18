import {
  commandsByName,
  InvalidInput,
  InvokeRequest,
  invokeRequest,
  type AnyCommand,
  type CommandInput,
  type CommandOf,
  type CommandOutput,
  type InvokeResult,
  type KnownCommandName,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import {ExhClient} from './ExhClient'
import {UnexpectedOutput} from './errors'

export const commandOf = <N extends KnownCommandName>(name: N): CommandOf<N> => {
  const command = commandsByName.get(name)
  if (command === undefined) throw new globalThis.Error(`Unknown command ${name}`)
  return command as CommandOf<N>
}

export interface InvokeOptions {
  readonly session?: string | undefined
  readonly client: string
  readonly coalesce?: string | undefined
  readonly includeImage?: boolean | undefined
}

export interface Invoked<A> extends Omit<InvokeResult, 'output'> {
  readonly output: A
}

/**
 * The input as JSON would carry it: keys whose value is undefined are left out, and undefined in an
 * array is null. Forms and spreads leave such keys behind; HTTP dropped them, the contract refuses them.
 */
export const asJson = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(item => (item === undefined ? null : asJson(item)))
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => (item === undefined ? [] : [[key, asJson(item)] as const])),
  )
}

export const requestFor = (command: string, input: unknown, options: InvokeOptions) =>
  Schema.decodeUnknownEffect(InvokeRequest)({
    command,
    input: asJson(input),
    client: options.client,
    ...(options.session !== undefined ? {session: options.session} : {}),
    ...(options.coalesce !== undefined ? {coalesce: options.coalesce} : {}),
    ...(options.includeImage !== undefined ? {includeImage: options.includeImage} : {}),
  }).pipe(
    Effect.mapError(
      error =>
        new InvalidInput({
          reason: `The request for ${command} is malformed: ${error.message}`,
          command,
        }),
    ),
  )

export const invokeAny = Effect.fn('ExhClient.invoke')(function* (
  command: AnyCommand,
  input: unknown,
  options: InvokeOptions,
) {
  const client = yield* ExhClient
  const request = yield* requestFor(command.name, input, options)
  const result = yield* client['Command.Invoke'](request)
  const output = yield* Schema.decodeUnknownEffect(command.output)(result.output).pipe(
    Effect.mapError(error => new UnexpectedOutput({command: command.name, detail: error.message})),
  )
  return {...result, output} satisfies Invoked<unknown>
})

export const invoke = <N extends KnownCommandName>(name: N, input: CommandInput<N>, options: InvokeOptions) =>
  invokeAny(commandOf(name), invokeRequest(name, input).input, options).pipe(
    Effect.map(result => result as Invoked<CommandOutput<N>>),
  )
