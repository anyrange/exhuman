import {EventEmitter} from 'node:events'
import type {EngineHost} from '../src/daemon/engine.ts'
import {expect, it, vi} from 'vite-plus/test'
import {Session} from '../src/daemon/session.ts'
import {ExhError} from '../src/errors.ts'

it.each(['addInitScript', 'goto'])('revokes the pending RPC ticket when %s fails', async method => {
  const failure = new Error('page startup failed')
  const cancel = vi.fn(async () => {})
  const close = vi.fn(async () => {})
  const page = {
    on() {},
    setDefaultTimeout() {},
    async addInitScript() {},
    [method]: async () => {
      throw failure
    },
  }
  const engine = {
    start: async () => ({url: 'http://127.0.0.1/'}),
    ensureTransport: async () => ({register: async () => ({bootstrap: {}, cancel})}),
    newContext: async () => ({newPage: async () => page, close}),
  } as unknown as EngineHost
  const meta = {name: 'test', preset: 'test', createdAt: new Date(0).toISOString()}
  const session = new Session(meta.name, meta, engine, new EventEmitter(), () => {})
  await expect(session.openPage(meta.preset)).rejects.toBe(failure)
  expect(cancel).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})

const opening = (awaitConnected: () => Promise<never>, pageErrors: Array<Error> = []) => {
  const page = {
    on(event: string, listener: (error: Error) => void) {
      if (event === 'pageerror') for (const error of pageErrors) listener(error)
    },
    setDefaultTimeout() {},
    async addInitScript() {},
    async goto() {},
  }
  const opened = vi.fn(async () => ({newPage: async () => page, close: async () => {}}))
  const engine = {
    start: async () => ({url: 'http://127.0.0.1/'}),
    ensureTransport: async () => ({register: async () => ({bootstrap: {}, cancel: async () => {}, awaitConnected})}),
    newContext: opened,
  } as unknown as EngineHost
  const meta = {name: 'test', preset: 'test', createdAt: new Date(0).toISOString()}
  return {session: new Session(meta.name, meta, engine, new EventEmitter(), () => {}), opened}
}

it('says what setup is missing when the engine could not load the character', async () => {
  const {session} = opening(async () => {
    throw new ExhError('setup_required', 'The character files are missing.', 'Run `exh setup`.')
  })
  await expect(session.openPage('test')).rejects.toMatchObject({
    code: 'setup_required',
    message: 'The editor could not load the character: The character files are missing.',
    hint: 'Run `exh setup`.',
  })
})

it('reports the page error when the page never connects', async () => {
  const {session} = opening(async () => {
    throw new ExhError('engine_error', 'Timed out.')
  }, [new Error('boot.ts broke')])
  await expect(session.openPage('test')).rejects.toMatchObject({
    code: 'engine_error',
    message: 'The editor failed to start: boot.ts broke',
  })
})

it('reloads twice when Vite re-optimizes its dependencies during the load', async () => {
  const {session, opened} = opening(async () => {
    throw new ExhError('engine_error', 'Failed to fetch dynamically imported module')
  })
  await expect(session.openPage('test')).rejects.toMatchObject({code: 'engine_error'})
  expect(opened).toHaveBeenCalledTimes(3)
})
