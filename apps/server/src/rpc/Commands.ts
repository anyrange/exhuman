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
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import {takeImage, withoutImages} from '../images.ts'
import * as CommandRunner from '../services/CommandRunner.ts'
import * as DaemonLog from '../services/DaemonLog.ts'
import {decodeWire, jsonValue} from '../wire.ts'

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
  // One that lists its changes in words answers with those instead of the paths of the state.
  const summary =
    changed === undefined ? {changed: output.changes ?? [], revision, diff: []} : {changed, revision, diff}
  return {output, change: {...summary, coalesced}}
}

const make = Effect.gen(function* () {
  const log = yield* DaemonLog.DaemonLog
  const runner = yield* CommandRunner.CommandRunner

  const list = Effect.fn('Commands.list')((search: string | undefined) =>
    Effect.sync(() => ({api: API_VERSION, commands: searchCommands(search).map(commandDescriptor)}) as const),
  )

  /** Log, loudly, that a result does not fit the contract. */
  const mismatch = (command: string, part: string, cause: unknown) =>
    log.line(
      `rpc ${command}: the ${part} does not match the contract, so it is sent as the daemon made it. Fix the contract or the command. ${String(cause)}`,
    )

  const invoke = Effect.fn('Commands.invoke')(function* (request: InvokeRequest) {
    const started = performance.now()
    const command = findCommand(request.command)
    // The runner refuses `setup` and the other local commands, so no client can accept the terms.
    // This guard says no again, by the contract's own list, in case that ever changes.
    const refused = command === undefined ? undefined : personOnlyViolation(command, request.input)
    if (refused !== undefined) return yield* refused
    const raw = yield* runner.run(request)
    const ms = performance.now() - started
    if (command === undefined) return yield* new InternalError({operation: request.command})

    const result = Predicate.isObject(raw) ? {...raw} : {result: raw}
    const {image} = takeImage(result)
    const plain = {...(withoutImages(command.name, result) as Record<string, unknown>)}
    const {output, change} = command.journaled ? splitChange(plain) : {output: plain, change: undefined}

    // Through the contract and back: what it does not declare is not sent. A value it describes
    // wrongly must not turn a command that ran, and may have changed the character, into a failure
    // (a client would run it again), so the plain output goes out instead, marked.
    const checked = yield* Effect.exit(
      decodeWire(command.output)(output).pipe(Effect.flatMap(Schema.encodeUnknownEffect(command.output))),
    )
    if (Exit.isFailure(checked)) mismatch(command.name, 'output', checked.cause)
    const summary = change === undefined ? undefined : yield* Effect.exit(decodeChange(change))
    if (summary !== undefined && Exit.isFailure(summary)) mismatch(command.name, 'change summary', summary.cause)

    // `run` has other things to answer than its sheet.
    const drawn = Predicate.isObject(output.sheet) ? (output.sheet as Record<string, unknown>) : output
    const attachments: ReadonlyArray<Attachment> =
      image !== undefined && request.includeImage === true && returnsImage(command)
        ? [
            {
              kind: 'image',
              ...(Predicate.isString(drawn.path) ? {path: drawn.path} : {}),
              image: {format: 'png', width: Number(drawn.width), height: Number(drawn.height), bytes: image},
            },
          ]
        : []
    const matched = Exit.isSuccess(checked) && (summary === undefined || Exit.isSuccess(summary))
    return {
      output: jsonValue(Exit.isSuccess(checked) ? checked.value : output),
      ...(summary !== undefined && Exit.isSuccess(summary) ? {change: summary.value} : {}),
      ...(matched ? {} : {outputMismatch: true}),
      attachments,
      ms,
    }
  })

  return Commands.of({list, invoke})
})

export const layer = Layer.effect(Commands, make)
