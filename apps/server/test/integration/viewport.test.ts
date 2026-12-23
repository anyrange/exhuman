// A viewport follows its session and is never a reason to open one. Closing or parking a session
// ends its viewport streams cleanly, even while a frame is being drawn or new hair is settling.
import {FrameRequest, SessionName, ViewerId, type DaemonEvent, type InvokeRequest} from '@exhuman/contracts'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {beforeAll, describe, expect, it} from 'vite-plus/test'
import {connect, type DaemonInfo} from '../../src/client.ts'
import {missingRequirement} from '../support/live.ts'
import {withClient, type Client} from '../support/rpcClient.ts'

// Sessions park after this many idle seconds here, so that parking can be watched.
const IDLE_SECONDS = 3
process.env.EXH_SESSION_IDLE = String(IDLE_SECONDS)

let skip: string | false = false
let daemon: DaemonInfo

const ask = <A, E>(use: (client: Client) => Effect.Effect<A, E>) =>
  withClient({port: daemon.port, headers: {authorization: `Bearer ${daemon.token}`}}, use)

const invoke = (session: SessionName, command: string, input: unknown = {}, options: Partial<InvokeRequest> = {}) =>
  ask(client => client['Command.Invoke']({command, input, session, ...options}))

const viewport = (session: SessionName, view: 'front' | 'back') => ({
  session,
  viewer: ViewerId.make('test'),
  request: Schema.decodeSync(FrameRequest)({view, width: 96, height: 128}),
})

/** Collect the events of `session` while `during` runs. */
const watching = <A, E>(client: Client, session: SessionName, during: Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const seen: Array<DaemonEvent> = []
    const listening = yield* Deferred.make<void>()
    yield* client['Events.Subscribe']({session}).pipe(
      Stream.runForEach(event =>
        event.type === 'hello'
          ? Effect.asVoid(Deferred.succeed(listening, undefined))
          : Effect.sync(() => void seen.push(event)),
      ),
      Effect.forkScoped,
    )
    yield* Deferred.await(listening)
    const result = yield* during
    return {result, seen}
  })

beforeAll(async () => {
  skip = await missingRequirement()
  if (skip) return
  const info = await connect()
  if (info === null) throw new Error('The daemon did not start.')
  daemon = info
}, 600_000)

describe('a viewport', () => {
  it('ends when its session closes while a frame is drawn and hair settles, and does not reopen it', async t => {
    if (skip) return t.skip(skip)
    const session = SessionName.make('closing')
    await invoke(session, 'session.open', {name: session, preset: 'asian', replace: true})
    const {stream, events, status} = await ask(client =>
      Effect.scoped(
        Effect.gen(function* () {
          const first = yield* Deferred.make<void>()
          const frames = yield* client['Viewport.Open'](viewport(session, 'front')).pipe(
            Stream.runForEach(() => Effect.asVoid(Deferred.succeed(first, undefined))),
            Effect.forkScoped,
          )
          // Only the start of the test: the first picture of a new session can take minutes on a busy machine.
          yield* Deferred.await(first).pipe(Effect.timeout('180 seconds'))
          const {result: stream, seen} = yield* watching(
            client,
            session,
            Effect.gen(function* () {
              // New hair keeps changing for seconds after the edit, so the viewport draws again on its own.
              yield* client['Command.Invoke']({command: 'hair.set', session, input: {style: 'waves'}})
              // A new camera puts a frame in the queue right before the close.
              yield* client['Viewport.Update'](viewport(session, 'back'))
              yield* client['Command.Invoke']({command: 'session.close', session, input: {name: session}})
              const stream = yield* Fiber.await(frames).pipe(Effect.timeout('15 seconds'), Effect.exit)
              yield* Effect.sleep('5 seconds')
              return stream
            }),
          )
          const status = (yield* client['Session.Get']({session})).status
          return {stream, events: seen, status}
        }),
      ),
    )
    expect(Exit.isSuccess(stream) && Exit.isSuccess(stream.value) ? 'ended' : String(stream)).toBe('ended')
    expect(status).toBe('parked')
    expect(events.map(event => event.type)).not.toContain('session.opened')
  })

  it('ends when its session is parked for being idle, and does not reopen it', async t => {
    if (skip) return t.skip(skip)
    const session = SessionName.make('parking')
    await invoke(session, 'session.open', {name: session, preset: 'asian', replace: true})
    const {ended, status} = await ask(client =>
      Effect.scoped(
        Effect.gen(function* () {
          const ended = yield* client['Viewport.Open'](viewport(session, 'front')).pipe(
            Stream.runDrain,
            Effect.timeout('60 seconds'),
            Effect.exit,
          )
          yield* Effect.sleep('5 seconds')
          return {ended, status: (yield* client['Session.Get']({session})).status}
        }),
      ),
    )
    expect(Exit.isSuccess(ended) ? 'ended' : String(ended)).toBe('ended')
    expect(status).toBe('parked')
  })
})
