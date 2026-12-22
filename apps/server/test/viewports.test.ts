// When an open viewport draws a drag as it stands, and when it draws the finished picture.
import {DaemonEvent, FrameRequest, SessionName, ViewerId} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as TestClock from 'effect/testing/TestClock'
import {expect, it} from 'vite-plus/test'
import {Events} from '../src/rpc/Events.ts'
import * as Viewports from '../src/rpc/Viewports.ts'
import * as Activity from '../src/services/Activity.ts'
import * as DaemonLog from '../src/services/DaemonLog.ts'
import {EventHub} from '../src/services/EventHub.ts'
import {Sessions, type DrawnFrame} from '../src/services/Sessions.ts'

const hero = SessionName.make('hero')

it('draws a drag as it stands, and the finished picture once it rests', async () => {
  const listeners = new Set<(event: DaemonEvent) => void>()
  let revision = 1
  let unfitted = false
  const drawn: Array<string> = []
  const frame: Sessions['Service']['frame'] = (_name, _viewer, request, options) =>
    Effect.sync((): DrawnFrame => {
      request()
      const live = options?.live?.() ?? false
      drawn.push(`${revision} ${live ? 'live' : 'final'}`)
      if (!live) unfitted = false
      return {
        image: {format: 'jpeg', width: 64, height: 64, bytes: new Uint8Array(1)},
        camera: {position: [0, 1, 3], target: [0, 1, 0], crop: 'full', side: 'both'},
        settling: unfitted,
        revision,
        ms: 1,
      }
    })
  const session = {
    status: () => 'ready',
    journal: {
      get revision() {
        return revision
      },
    },
  }
  const stubs = Layer.mergeAll(
    Layer.mock(Sessions, {peek: () => session as never, live: () => [], frame}),
    Layer.mock(Events, {claim: () => Effect.void}),
    Layer.mock(EventHub, {
      publish: () => {},
      listenerCount: () => listeners.size,
      listen: listener => Effect.sync(() => void listeners.add(listener)),
    }),
    DaemonLog.layer(() => {}),
    Activity.layer,
  )
  const edit = Effect.sync(() => {
    revision += 1
    unfitted = true
    const event = Schema.decodeUnknownSync(DaemonEvent)({
      type: 'state.changed',
      session: hero,
      revision,
      at: '2026-01-01T00:00:00.000Z',
      command: 'body.set',
      changed: ['targets'],
      client: 'web',
    })
    for (const listener of listeners) listener(event)
  })

  await Effect.gen(function* () {
    const viewports = yield* Viewports.Viewports
    const request = Schema.decodeSync(FrameRequest)({view: 'front', width: 64, height: 64})
    yield* viewports
      .open({session: hero, viewer: ViewerId.make('test'), request}, 1)
      .pipe(Stream.runDrain, Effect.forkScoped)
    yield* TestClock.adjust('1 second')
    expect(drawn).toEqual(['1 final'])
    // Steps closer together than the wait keep putting the finished picture off.
    for (let i = 0; i < 4; i++) {
      yield* edit
      yield* TestClock.adjust('300 millis')
    }
    expect(drawn).toEqual(['1 final', '2 live', '3 live', '4 live', '5 live'])
    yield* TestClock.adjust('2 seconds')
    expect(drawn).toEqual(['1 final', '2 live', '3 live', '4 live', '5 live', '5 final'])
  }).pipe(
    Effect.provide(Viewports.layer.pipe(Layer.provideMerge(stubs))),
    Effect.provide(TestClock.layer()),
    Effect.scoped,
    Effect.runPromise,
  )
})
