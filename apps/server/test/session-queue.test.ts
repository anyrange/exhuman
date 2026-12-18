import {EventEmitter} from 'node:events'
import {describe, expect, it} from 'vite-plus/test'
import type {EngineHost} from '../src/daemon/engine.ts'
import {Session} from '../src/daemon/session.ts'

// The queue never touches the engine, so a bare object stands in for it.
const session = () =>
  new Session(
    'queue',
    {name: 'queue', preset: 'neutral', createdAt: new Date(0).toISOString()},
    {} as EngineHost,
    new EventEmitter(),
    () => {},
  )

describe('session queue', () => {
  it('is idle as soon as an awaited job settles', async () => {
    const s = session()
    await s.enqueue(async () => 1)
    expect(s.info()).toMatchObject({busy: false, queued: 0})
  })

  it('is idle after a job that throws', async () => {
    const s = session()
    await expect(
      s.enqueue(async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(s.busy).toBe(false)
  })

  it('counts the jobs still waiting', async () => {
    const s = session()
    const {promise: gate, resolve: release} = Promise.withResolvers<void>()
    const first = s.enqueue(() => gate)
    const second = s.enqueue(async () => 2)
    expect(s.info()).toMatchObject({busy: true, queued: 2})
    release()
    await first
    expect(s.info().queued).toBe(1)
    await second
    expect(s.info()).toMatchObject({busy: false, queued: 0})
  })
})
