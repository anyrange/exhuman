import {EventEmitter} from 'node:events'
import type {EngineHost} from '../src/daemon/engine.ts'
import {describe, expect, it, vi} from 'vite-plus/test'
import {enginePageEntry, engineRpcEnabled, Session} from '../src/daemon/session.ts'

describe('enginePageEntry', () => {
  it('defaults to editor.html when EXH_ENGINE_HOST and EXH_ENGINE_RPC are unset or falsy', () => {
    expect(enginePageEntry({})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: ''})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: '0'})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: 'false'})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_RPC: '0'})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_RPC: 'false'})).toBe('editor.html')
  })

  it('selects shell-free index.html when EXH_ENGINE_HOST is enabled', () => {
    expect(enginePageEntry({EXH_ENGINE_HOST: '1'})).toBe('index.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: 'true'})).toBe('index.html')
  })

  it('selects shell-free index.html when EXH_ENGINE_RPC is enabled', () => {
    expect(enginePageEntry({EXH_ENGINE_RPC: '1'})).toBe('index.html')
    expect(enginePageEntry({EXH_ENGINE_RPC: 'true'})).toBe('index.html')
  })
})

describe('engineRpcEnabled', () => {
  it('is disabled by default and opts in only for 1 or true', () => {
    expect(engineRpcEnabled({})).toBe(false)
    expect(engineRpcEnabled({EXH_ENGINE_RPC: ''})).toBe(false)
    expect(engineRpcEnabled({EXH_ENGINE_RPC: '0'})).toBe(false)
    expect(engineRpcEnabled({EXH_ENGINE_RPC: 'false'})).toBe(false)
    expect(engineRpcEnabled({EXH_ENGINE_RPC: '1'})).toBe(true)
    expect(engineRpcEnabled({EXH_ENGINE_RPC: 'true'})).toBe(true)
  })
})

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
  vi.stubEnv('EXH_ENGINE_RPC', '1')
  try {
    await expect(session.openPage(meta.preset)).rejects.toBe(failure)
    expect(cancel).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllEnvs()
  }
})
