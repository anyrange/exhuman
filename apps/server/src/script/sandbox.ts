// Runs a script beside the daemon and does what it calls, one command after the other.
import {basename} from 'node:path'
import {Worker} from 'node:worker_threads'
import {closestNames, findCommand, InvalidInput, UnknownCommand} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {atPlace} from '../services/command-errors.ts'
import type {SessionError} from '../services/LiveSession.ts'
import {scriptFunctions, scriptInput} from './api.ts'
import type {Place, ScriptCall, ScriptReply, ScriptResult, ScriptStart} from './messages.ts'

export interface Limits {
  readonly timeMs: number
  readonly memoryBytes: number
  readonly maxCalls: number
}

const LIMITS: Limits = {timeMs: 5000, memoryBytes: 64 * 1024 * 1024, maxCalls: 1000}
/** The longest script source. */
const MAX_SOURCE = 1024 * 1024
/** How much longer than its time the worker may take to say that the time is over. */
const GRACE_MS = 3000

export interface Script<R> {
  readonly source: string
  /** The file it came from, when there is one. */
  readonly file?: string | undefined
  readonly args?: unknown
  readonly limits?: Partial<Limits> | undefined
  readonly call: (command: string, input: unknown) => Effect.Effect<unknown, SessionError, R>
}

const seconds = (ms: number) => `${Math.round(ms / 100) / 10} s`

/** What to write instead of things that other JavaScript hosts have. */
const ABSENT: Readonly<Record<string, string>> = {
  setTimeout: 'Commands already wait until they are done; there are no timers.',
  setInterval: 'Commands already wait until they are done; there are no timers.',
  require: 'A script is one file without imports; every command is already there as a function.',
  process: 'A script cannot reach the process. Pass values with --args and read them from `args`.',
  fetch: 'A script has no network. Pass values with --args and read them from `args`.',
}

const globals = [...new Set(scriptFunctions.map(({path}) => path[0]!)), 'log', 'args', 'exh']
const names = scriptFunctions.map(({path}) => path.join('.'))
const LIST = 'Every command of `exh describe` is a function, e.g. body.set({waist: 64}).'

/** How to fix an error of the script's own. */
function hintFor(message: string): string | undefined {
  const near = (name: string, among: ReadonlyArray<string>) => {
    const found = closestNames(name, among)
    return found.length ? `Did you mean ${found.join(', ')}?` : LIST
  }
  const [, missing] = /^ReferenceError: (\S+) is not defined/.exec(message) ?? []
  if (missing !== undefined) return ABSENT[missing] ?? near(missing, globals)
  const [, path] = /^TypeError: ([\w.]+) does not exist$/.exec(message) ?? []
  if (path !== undefined) return near(path.replace(/^exh\./, ''), names)
  if (message.includes('could not load module')) return ABSENT.require
  return undefined
}

const place = (name: string, at: Place | null) => (at === null ? name : `${name}:${at.line}:${at.column}`)

function failure(name: string, reply: Extract<ScriptReply, {state: 'failed'}>, limits: Limits) {
  const where = place(name, reply.at)
  if (reply.reason === 'time')
    return new InvalidInput({
      reason: `${where} The script ran for ${seconds(limits.timeMs)} without coming to an end.`,
      hint: 'Look for a loop that never stops. The time of commands does not count.',
    })
  if (reply.reason === 'memory')
    return new InvalidInput({
      reason: `${where} The script used more than ${limits.memoryBytes / 1024 / 1024} MB.`,
      hint: 'Look for a list or a text that keeps growing.',
    })
  const hint = hintFor(reply.message)
  return new InvalidInput({reason: `${where} ${reply.message}`, ...(hint === undefined ? {} : {hint})})
}

/** A worker as a conversation: one message, one reply. */
function openWorker(start: ScriptStart) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    workerData: start,
    env: {},
    execArgv: [],
    resourceLimits: {maxOldGenerationSizeMb: 128},
  })
  /** What came in, or what waits for it: there is one of the two at most. */
  let arrived: (() => ScriptReply) | undefined
  let waiting: ((answer: () => ScriptReply) => void) | undefined
  const arrive = (answer: () => ScriptReply) => {
    if (waiting === undefined) arrived ??= answer
    else waiting(answer)
    waiting = undefined
  }
  const fail = (error: Error) => () => {
    throw error
  }
  worker.on('message', (reply: ScriptReply) => arrive(() => reply))
  worker.on('error', error => arrive(fail(error)))
  worker.on('exit', code => arrive(fail(new Error(`The script worker stopped (${code}).`))))
  const next = async () => {
    // The worker watches the time itself; this is for one that is stuck in a single long operation.
    const late = setTimeout(
      () => arrive(() => ({state: 'failed', reason: 'time', message: 'interrupted', at: null})),
      start.timeMs + GRACE_MS,
    )
    const answer = arrived ?? (await new Promise<() => ScriptReply>(resolve => (waiting = resolve)))
    clearTimeout(late)
    arrived = undefined
    return answer()
  }
  return {
    next,
    send: (result: ScriptResult) => worker.postMessage(result),
    stop: () => worker.terminate(),
  }
}

/** Results are plain data in the sandbox. Pictures stay outside. */
const plain = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (key, item) => (key === 'imageBase64' ? undefined : item)) ?? 'null')

/** Run a script to its end. Gives what it logged. */
export const runScript = Effect.fn('runScript')(function* <R>({source, file, args, limits: given, call}: Script<R>) {
  const limits = {...LIMITS, ...given}
  const name = file === undefined ? 'script' : basename(file)
  if (source.length > MAX_SOURCE)
    return yield* new InvalidInput({reason: `${name} is longer than ${MAX_SOURCE / 1024} KB.`})

  const perform = ({command: wanted, args: values, at}: ScriptCall) =>
    Effect.gen(function* () {
      const command = findCommand(wanted)
      if (command === undefined) return yield* new UnknownCommand({command: wanted, kind: 'command'})
      const input = yield* Effect.try({
        try: () => scriptInput(command, values),
        catch: error => error as InvalidInput,
      })
      return yield* call(wanted, input)
    }).pipe(
      Effect.mapError(error =>
        error._tag === 'SessionStoreError' ? error : atPlace(error, `${place(name, at)} ${wanted}`),
      ),
    )

  return yield* Effect.acquireUseRelease(
    Effect.sync(() => openWorker({source, name, args: args ?? {}, functions: scriptFunctions, ...limits})),
    worker =>
      Effect.gen(function* () {
        const log: Array<string> = []
        const queue: Array<ScriptCall> = []
        for (;;) {
          const reply = yield* Effect.promise(worker.next)
          if (reply.state === 'failed') return yield* failure(name, reply, limits)
          log.push(...reply.log)
          queue.push(...reply.calls)
          const next = queue.shift()
          if (next !== undefined) worker.send({id: next.id, value: plain(yield* perform(next))})
          else if (reply.state === 'finished') return log
          else
            return yield* new InvalidInput({
              reason: `${name} waits for something that never happens.`,
              hint: 'Only commands can be awaited: a promise of your own must be resolved by the script.',
            })
        }
      }),
    worker => Effect.promise(worker.stop),
  )
})
