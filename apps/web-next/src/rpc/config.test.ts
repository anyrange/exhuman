import {describe, expect, it} from '@effect/vitest'
import {resolveBackend} from './config'

const sources = {search: '', origin: 'http://127.0.0.1:5880', env: {}, dev: false}
const dev = {...sources, dev: true}

describe('backend configuration', () => {
  it('uses the fake in dev and the daemon socket in production', () => {
    expect(resolveBackend({...sources, dev: true})).toEqual({_tag: 'fake'})
    expect(resolveBackend(sources)).toEqual({
      _tag: 'socket',
      url: 'ws://127.0.0.1:5880/v1/rpc',
      serialization: 'json',
    })
    expect(resolveBackend({...sources, origin: 'https://studio.local'})).toMatchObject({
      url: 'wss://studio.local/v1/rpc',
    })
  })

  it('ignores the query string and the fake in a build', () => {
    const env = {backend: 'fake', url: 'ws://10.0.0.2:5880/v1/rpc', serialization: 'binary'}
    expect(resolveBackend({...sources, search: '?backend=fake&rpc=ws://evil.test/v1/rpc&serialization=json'})).toEqual({
      _tag: 'socket',
      url: 'ws://127.0.0.1:5880/v1/rpc',
      serialization: 'json',
    })
    expect(resolveBackend({...sources, env})).toEqual({_tag: 'socket', url: env.url, serialization: 'binary'})
  })

  it('lets the query string win over the build environment in development', () => {
    const env = {backend: 'socket', url: 'ws://10.0.0.2:5880/v1/rpc', serialization: 'binary'}
    expect(resolveBackend({...dev, env})).toEqual({
      _tag: 'socket',
      url: env.url,
      serialization: 'binary',
    })
    expect(resolveBackend({...dev, env, search: '?backend=fake'})).toEqual({_tag: 'fake'})
    expect(
      resolveBackend({
        ...dev,
        env,
        search: '?rpc=ws://localhost:6000/v1/rpc&serialization=json',
      }),
    ).toEqual({
      _tag: 'socket',
      url: 'ws://localhost:6000/v1/rpc',
      serialization: 'json',
    })
  })
})
