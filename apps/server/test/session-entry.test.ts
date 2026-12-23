// Opening a session's page when something goes wrong on the way.
import {SetupRequired} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {afterEach, expect, it, vi} from 'vite-plus/test'
import {EngineTransportConnectTimeout} from '../src/services/EngineTransport.ts'
import {startServices, type Services} from './support/daemon.ts'
import * as StandIn from './support/standIn.ts'

const meta = {name: 'test', preset: 'test', createdAt: new Date(0).toISOString()}
let daemon: Services

const openingFails = async (options: StandIn.StandIn) => {
  daemon = await startServices(StandIn.layer(options))
  return daemon.run(Effect.flip(daemon.session({meta}).openPage(meta.preset)))
}
afterEach(() => daemon.stop())

it.each(['addInitScript', 'goto'])('revokes the pending RPC ticket when %s fails', async method => {
  const onTicketCancelled = vi.fn()
  const onContextClosed = vi.fn()
  const page = {
    [method]: async () => {
      throw new Error('page startup failed')
    },
  }
  const error = await openingFails({page, onTicketCancelled, onContextClosed})
  expect(error).toMatchObject({
    _tag: 'EngineFailure',
    stage: 'start',
    message: 'The engine failed to start: page startup failed',
  })
  expect(onTicketCancelled).toHaveBeenCalledOnce()
  expect(onContextClosed).toHaveBeenCalledOnce()
})

it('says what setup is missing when the engine could not load the character', async () => {
  const connect = Effect.fail(
    new SetupRequired({missing: [], reason: 'The character files are missing.', hint: 'Run `exh setup`.'}),
  )
  expect(await openingFails({connect})).toMatchObject({
    code: 'setup_required',
    message: 'The editor could not load the character: The character files are missing.',
    hint: 'Run `exh setup`.',
  })
})

it('reports the page error when the page never connects', async () => {
  const connect = Effect.fail(new EngineTransportConnectTimeout({session: 'test', timeoutMs: 1}))
  const page = {
    on(event: string, listener: (error: Error) => void) {
      if (event === 'pageerror') listener(new Error('boot.ts broke'))
    },
  }
  expect(await openingFails({connect, page})).toMatchObject({
    code: 'engine_error',
    message: 'The engine failed to start: boot.ts broke',
  })
})
