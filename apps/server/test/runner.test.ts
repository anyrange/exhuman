// How the daemon runs commands: journaling, batches, failures, and callers that leave.
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {InvalidInput, type DaemonEvent} from '@exhuman/contracts'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import {afterEach, beforeEach, expect, it, vi} from 'vite-plus/test'
import {CommandRunner, type RunRequest} from '../src/services/CommandRunner.ts'
import {EventHub} from '../src/services/EventHub.ts'
import {Sessions} from '../src/services/Sessions.ts'
import {startServices, type Services} from './support/daemon.ts'
import * as StandIn from './support/standIn.ts'

let home = ''
let daemon: Services
let beforeCommand: NonNullable<StandIn.StandIn['beforeCommand']> = () => Effect.void

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-runner-'))
  vi.stubEnv('EXH_HOME', home)
  beforeCommand = () => Effect.void
  daemon = await startServices(StandIn.layer({beforeCommand: (command, options) => beforeCommand(command, options)}))
  await run({command: 'session.open', input: {name: 'hero'}})
})
afterEach(async () => {
  await daemon.stop()
  vi.unstubAllEnvs()
  await rm(home, {recursive: true, force: true})
})

const execute = (request: RunRequest) => CommandRunner.use(runner => runner.run({session: 'hero', ...request}))
const run = (request: RunRequest) => daemon.run(execute(request))
const fails = (request: RunRequest) => daemon.run(Effect.flip(execute(request)))
const set = (value: number) => ({command: 'state.set', input: {path: 'look.exposure', value}})
const exposure = async () => (await run({command: 'state.get', input: {path: 'look.exposure'}})) as {value: number}

it('journals an edit and says what changed', async () => {
  expect(await run({...set(0.4), client: 'cli'})).toMatchObject({value: 0.4, changed: ['look.exposure'], revision: 1})
  expect(await run({command: 'undo'})).toMatchObject({undone: [{revision: 1, command: 'state.set'}]})
  expect(await exposure()).toMatchObject({value: 0})
})

it('tells the page which edits are steps of a drag, but not the steps of a batch', async () => {
  const live: Array<boolean> = []
  beforeCommand = (_command, options) => Effect.sync(() => void live.push(options.live ?? false))
  await run(set(0.1))
  await run({...set(0.2), coalesce: 'drag-1'})
  await run({command: 'run', input: {commands: [set(0.3)]}, coalesce: 'drag-1'})
  expect(live).toEqual([false, true, false])
})

it('says which step of a batch failed, and rolls all of it back', async () => {
  let calls = 0
  beforeCommand = () =>
    Effect.suspend(() => (++calls === 2 ? Effect.fail(new InvalidInput({reason: 'No.', hint: 'Try 1.'})) : Effect.void))
  const error = await fails({command: 'run', input: {commands: [set(0.1), set(0.2), set(0.3)]}})
  expect(error).toMatchObject({
    _tag: 'InvalidInput',
    message: 'No.',
    hint: 'Step 2 (state.set) failed and the whole batch was rolled back. Try 1.',
  })
  expect(await exposure()).toMatchObject({value: 0})
  expect(await run({command: 'history', input: {}})).toMatchObject({undo: []})
})

it('names the step of a batch whose input is wrong', async () => {
  const error = await fails({command: 'run', input: {commands: [set(0.1), {command: 'body.set', input: {values: 1}}]}})
  expect(error).toMatchObject({_tag: 'InvalidInput', command: 'body.set', issues: [{path: 'values'}]})
  expect('hint' in error && error.hint).toMatch(/^Step 2 \(body\.set\) failed/)
})

it('answers a full or broken disk with an internal error, and keeps the cause for the log', async () => {
  await rm(join(home, 'sessions'), {recursive: true})
  await writeFile(join(home, 'sessions'), 'not a folder')
  const error = await fails(set(0.4))
  expect(error).toMatchObject({_tag: 'InternalError', message: 'Internal error during state.set.'})
  expect(daemon.logs.join('\n')).toMatch(/state\.set: .*E(NOTDIR|EXIST)/s)
})

it('finishes and journals an edit whose caller left', async () => {
  const started = Deferred.makeUnsafe<void>()
  const gate = Deferred.makeUnsafe<void>()
  beforeCommand = () => Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(gate)))
  await daemon.run(
    Effect.gen(function* () {
      const caller = yield* Effect.forkChild(execute(set(0.4)))
      yield* Deferred.await(started)
      yield* Fiber.interrupt(caller)
      yield* Deferred.succeed(gate, undefined)
    }),
  )
  expect(await exposure()).toMatchObject({value: 0.4})
  expect(await run({command: 'history', input: {}})).toMatchObject({undo: [{command: 'state.set'}]})
})

it('announces each request once, failed ones too', async () => {
  const seen: Array<DaemonEvent> = []
  await daemon.run(
    Effect.scoped(
      Effect.gen(function* () {
        yield* EventHub.use(hub => hub.listen(event => seen.push(event)))
        yield* execute({...set(0.4), client: 'not a label!'})
        yield* Effect.flip(execute({command: 'hair.cut'}))
      }),
    ),
  )
  expect(seen.filter(event => event.type === 'command')).toMatchObject([
    {
      command: 'state.set',
      session: 'hero',
      client: 'api',
      ok: true,
      readOnly: false,
      changed: ['look.exposure'],
      revision: 1,
    },
    {command: 'hair.cut', ok: false, error: {code: 'unknown_command'}},
  ])
})

it('opens a parked session once, however many ask for it', async () => {
  await run(set(0.4))
  const infos = await daemon.run(
    Effect.gen(function* () {
      const sessions = yield* Sessions
      yield* sessions.park('hero')
      const all = yield* Effect.all([sessions.get('hero'), sessions.get('hero'), sessions.get('hero')], {
        concurrency: 'unbounded',
      })
      return {same: new Set(all).size, live: sessions.live().length}
    }),
  )
  expect(infos).toEqual({same: 1, live: 1})
  expect(await exposure()).toMatchObject({value: 0.4})
})
