import {
  API_VERSION,
  ChangeSummary,
  commandDescriptor,
  findCommand,
  InternalError,
  personOnlyViolation,
  returnsImage,
  searchCommands,
  type Attachment,
  type CommandError,
  type CommandList,
  type InvokeRequest,
  type InvokeResult,
} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as DaemonHost from './DaemonHost.ts'
import {attempting, internal} from './errors.ts'
import {decodeWire, jsonValue} from './wire.ts'

export class Commands extends Context.Service<
  Commands,
  {
    readonly list: (search: string | undefined) => Effect.Effect<CommandList>
    readonly invoke: (request: InvokeRequest) => Effect.Effect<InvokeResult, CommandError>
  }
>()('exh/rpc/Commands') {}

const decodeChange = decodeWire(ChangeSummary)

/** The daemon adds the journal's summary to the result of every journaled command. */
const splitChange = (result: Record<string, unknown>) => {
  const {changed, revision, diff, coalesced, ...output} = result
  return {output, change: {changed, revision, diff, coalesced}}
}

/** Take a render's PNG out of a result. Inside a batch nobody asked for the bytes, so they only go. */
const takeImage = (result: Record<string, unknown>) => {
  const {imageBase64, ...output} = result
  return {output, image: Predicate.isString(imageBase64) ? Buffer.from(imageBase64, 'base64') : undefined}
}

const withoutImages = (results: unknown) =>
  Array.isArray(results)
    ? results.map((step: unknown) =>
        Predicate.hasProperty(step, 'result') && Predicate.isObject(step.result)
          ? {...step, result: takeImage({...step.result}).output}
          : step,
      )
    : results

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost

  const list = Effect.fn('Commands.list')((search: string | undefined) =>
    Effect.sync(() => ({api: API_VERSION, commands: searchCommands(search).map(commandDescriptor)}) as const),
  )

  const invoke = Effect.fn('Commands.invoke')(function* (request: InvokeRequest) {
    const started = performance.now()
    const command = findCommand(request.command)
    // The manager refuses `setup` and the other local commands, so no client can accept the terms.
    // This guard says no again, by the contract's own list, in case that ever changes.
    const refused = command === undefined ? undefined : personOnlyViolation(command, request.input)
    if (refused !== undefined) return yield* refused
    // The manager validates, queues, journals and announces, as it does over HTTP.
    const raw = yield* attempting(manager, request, () =>
      manager.run({
        command: request.command,
        input: request.input,
        client: request.client ?? 'api',
        ...(request.session !== undefined ? {session: request.session} : {}),
        ...(request.cwd !== undefined ? {cwd: request.cwd} : {}),
        ...(request.coalesce !== undefined ? {coalesce: request.coalesce} : {}),
      }),
    )
    const ms = performance.now() - started
    if (command === undefined) return yield* new InternalError({operation: request.command})
    const mismatch = internal(manager, `${command.name} output`)

    const {output: plain, image} = takeImage(Predicate.isObject(raw) ? {...raw} : {result: raw})
    const {output, change} = command.journaled ? splitChange(plain) : {output: plain, change: undefined}
    if (command.name === 'run') output.results = withoutImages(output.results)

    // Through the contract and back: what it does not declare is not sent, and a value it
    // describes wrongly fails here, in the daemon, where it can be fixed.
    const typed = yield* decodeWire(command.output)(output).pipe(Effect.mapError(mismatch))
    const encoded = yield* Schema.encodeUnknownEffect(command.output)(typed).pipe(Effect.mapError(mismatch))

    const attachments: ReadonlyArray<Attachment> =
      image !== undefined && request.includeImage === true && returnsImage(command)
        ? [
            {
              kind: 'image',
              ...(Predicate.isString(output.path) ? {path: output.path} : {}),
              image: {format: 'png', width: Number(output.width), height: Number(output.height), bytes: image},
            },
          ]
        : []
    return {
      output: jsonValue(encoded),
      ...(change === undefined ? {} : {change: yield* decodeChange(change).pipe(Effect.mapError(mismatch))}),
      attachments,
      ms,
    }
  })

  return Commands.of({list, invoke})
})

export const layer = Layer.effect(Commands, make)
