// Runs one script in QuickJS, compiled to WebAssembly, on a thread of its own. The script reaches only
// what the prelude gives it; the thread keeps a script that never ends from holding up the daemon.
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {parentPort, workerData} from 'node:worker_threads'
import {EvalFlags, Intrinsics, JSException, QuickJS, type JSValueHandle} from 'quickjs-wasi'
import type {Place, ScriptCall, ScriptReply, ScriptResult, ScriptStart} from './messages.ts'
import {prelude, PRELUDE} from './prelude.ts'

const port = parentPort
if (port === null) throw new Error('This file runs as a worker.')
const start = workerData as ScriptStart

const LOG_LINES = 200
const LOG_CHARS = 8000
/** Jobs to run between two looks at the clock. */
const JOBS = 256

let deadline = Date.now() + start.timeMs
let left = start.timeMs
let timedOut = false

const vm = await QuickJS.create({
  wasm: await readFile(fileURLToPath(import.meta.resolve('quickjs-wasi/quickjs.wasm'))),
  memoryLimit: start.memoryBytes,
  maxStackSize: 256 * 1024,
  intrinsics: Intrinsics.ALL,
  interruptHandler: () => {
    timedOut ||= Date.now() > deadline
    return timedOut
  },
  onUnhandledRejection: (_promise, reason, isHandled) => {
    const failure = failureOf(reason)
    const key = `${failure.message}\n${failure.at?.line}:${failure.at?.column}`
    const seen = rejected.get(key)
    if (isHandled) {
      if (seen !== undefined && seen.count > 1) seen.count -= 1
      else rejected.delete(key)
    } else if (seen === undefined) rejected.set(key, {count: 1, failure})
    else seen.count += 1
  },
})

type Failure = {readonly message: string; readonly at: Place | null}
/** Rejected promises that nothing handles, so an error in a call without `await` is not lost. */
const rejected = new Map<string, {count: number; failure: Failure}>()

/** The first place in the script that a stack trace names. */
function placeIn(stack: string | undefined): Place | null {
  for (const line of stack?.split('\n') ?? []) {
    const at = line.lastIndexOf(`${start.name}:`)
    if (at < 0) continue
    const [, row, column] = /^(\d+)(?::(\d+))?/.exec(line.slice(at + start.name.length + 1)) ?? []
    if (row !== undefined) return {line: Number(row), column: Number(column ?? 1)}
  }
  return null
}

function failureOf(thrown: JSValueHandle): Failure {
  if (!thrown.isError) return {message: `threw ${JSON.stringify(vm.dump(thrown)) ?? 'undefined'}`, at: null}
  const [name, message, stack] = ['name', 'message', 'stack'].map(key => {
    const value = thrown.getProp(key)
    return value.isString ? value.toString() : ''
  })
  return {message: name === 'Error' ? (message ?? '') : `${name}: ${message}`, at: placeIn(stack)}
}

let calls: Array<ScriptCall> = []
let log: Array<string> = []
let logged = 0
let lines = 0
let nextId = 0
const open = new Map<number, ReturnType<QuickJS['newPromise']>>()

const call = vm.newFunction('call', (command, args, stack) => {
  if (nextId >= start.maxCalls) throw new Error(`The script made more than ${start.maxCalls} calls`)
  const id = nextId++
  const promise = vm.newPromise()
  open.set(id, promise)
  calls.push({
    id,
    command: command!.toString(),
    args: JSON.parse(args!.toString()) as Array<unknown>,
    at: placeIn(stack!.toString()),
  })
  return promise.handle
})

const writeLog = vm.newFunction('log', line => {
  lines += 1
  const text = line!.toString()
  if (logged === LOG_CHARS || lines > LOG_LINES) return vm.undefined
  const kept = text.slice(0, LOG_CHARS - logged)
  logged += kept.length
  log.push(kept)
  if (logged === LOG_CHARS || lines === LOG_LINES) log.push('… the rest of the log is left out')
  return vm.undefined
})

const failed = (reason: 'error' | 'time' | 'memory', {message, at}: Failure): ScriptReply => ({
  state: 'failed',
  reason,
  message,
  at,
})

/** What stopped the script: a limit, or an error of its own. */
function stopped(failure: Failure): ScriptReply {
  if (timedOut) return failed('time', failure)
  return failed(failure.message.includes('out of memory') ? 'memory' : 'error', failure)
}

let main: JSValueHandle | undefined

/** A script may end with `return`, like the body of a function. What it returns goes to the log. */
function evaluate(source: string): JSValueHandle {
  try {
    return vm.evalCode(source, start.name, EvalFlags.TYPE_MODULE)
  } catch (error) {
    if (!(error instanceof JSException) || !failureOf(error.handle).message.includes('return not in a function'))
      throw error
    // On the first line, so that errors keep their line numbers.
    const body = `const answer = await (async () => {${source}\n})(); if (answer !== undefined) log(answer)`
    return vm.evalCode(body, start.name, EvalFlags.TYPE_MODULE)
  }
}

/** Run `work` and everything it sets off, then say where the script stands. */
function step(work: () => void): ScriptReply {
  const began = Date.now()
  deadline = began + left
  try {
    work()
    while (vm.hasPendingJob()) {
      vm.executePendingJobs(JOBS)
      timedOut ||= Date.now() > deadline
      if (timedOut) break
    }
  } catch (error) {
    if (error instanceof JSException) return stopped(failureOf(error.handle))
    // Nesting that is too deep for WebAssembly ends in an error of the host.
    return stopped({message: error instanceof Error ? error.message : String(error), at: null})
  } finally {
    left = Math.max(0, left - (Date.now() - began))
  }
  const [first] = rejected.values()
  if (timedOut) return failed('time', first?.failure ?? {message: 'interrupted', at: null})
  if (first !== undefined) return stopped(first.failure)
  const reply = {state: main?.promiseState === 0 ? 'waiting' : 'finished', calls, log} as const
  calls = []
  log = []
  return reply
}

port.on('message', ({id, value}: ScriptResult) => {
  const promise = open.get(id)
  open.delete(id)
  port.postMessage(step(() => promise?.resolve(vm.hostToHandle(value))))
})

port.postMessage(
  step(() => {
    const setUp = vm.evalCode(prelude, PRELUDE)
    vm.callFunction(setUp, vm.undefined, vm.hostToHandle(start.functions), call, writeLog, vm.hostToHandle(start.args))
    main = evaluate(start.source)
  }),
)
