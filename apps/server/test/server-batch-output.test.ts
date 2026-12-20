// Verifies that /v1/run strips unrequested inline PNG bytes (imageBase64) from
// both top-level renders and render steps nested inside `run` batches, while
// preserving explicit `includeImage: true` requests. Uses a synthetic Manager.
import type {Server} from 'node:http'
import type {AddressInfo} from 'node:net'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import type {Manager} from '../src/daemon/manager.ts'
import {startServer, stripUnrequestedImages} from '../src/daemon/server.ts'

const TOKEN = 'batch-output-test-token'
const FAKE_PNG_B64 = Buffer.from('synthetic-png-bytes').toString('base64')

let server: Server
let port = 0
let nextResult: unknown = {}

beforeAll(async () => {
  const manager = {
    lastActivity: Date.now(),
    log: () => {},
    run: async () => structuredClone(nextResult),
    events: {on: () => {}, off: () => {}},
    sessions: new Map(),
  } as unknown as Manager
  server = await startServer(manager, TOKEN, 0)
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => resolve()))
})

async function postRun(body: Record<string, unknown>) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/run`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`},
    body: JSON.stringify(body),
  })
  return {status: res.status, json: (await res.json()) as {result?: any; error?: any}}
}

describe('stripUnrequestedImages', () => {
  it('strips imageBase64 from top-level render results unless includeImage is true', () => {
    const sample = {path: '/tmp/a.png', width: 768, height: 1024, bytes: 1234, imageBase64: FAKE_PNG_B64}
    expect(stripUnrequestedImages('render', structuredClone(sample), undefined)).toEqual({
      path: '/tmp/a.png',
      width: 768,
      height: 1024,
      bytes: 1234,
    })
    expect(stripUnrequestedImages('render', structuredClone(sample), false)).toEqual({
      path: '/tmp/a.png',
      width: 768,
      height: 1024,
      bytes: 1234,
    })
    expect(stripUnrequestedImages('render', structuredClone(sample), 'true')).toEqual({
      path: '/tmp/a.png',
      width: 768,
      height: 1024,
      bytes: 1234,
    })
    expect(stripUnrequestedImages('render', structuredClone(sample), true)).toEqual(sample)
  })

  it('strips imageBase64 from nested batch render and render.sheet steps and handles non-object results safely', () => {
    const batch = {
      changed: ['pose'],
      revision: 3,
      results: [
        {command: 'pose.set', result: {pose: 't'}},
        {
          command: 'render',
          result: {path: '/tmp/front.png', width: 768, height: 1024, bytes: 500, imageBase64: FAKE_PNG_B64},
        },
        {
          command: 'render.sheet',
          result: {
            path: '/tmp/sheet.png',
            width: 1536,
            height: 512,
            views: ['front', 'face'],
            imageBase64: FAKE_PNG_B64,
          },
        },
        {command: 'noop', result: null},
        null,
      ],
    }

    const stripped = stripUnrequestedImages('run', structuredClone(batch), false) as typeof batch
    expect('imageBase64' in (stripped.results[1] as any).result).toBe(false)
    expect('imageBase64' in (stripped.results[2] as any).result).toBe(false)
    expect((stripped.results[1] as any).result.path).toBe('/tmp/front.png')
    expect((stripped.results[2] as any).result.path).toBe('/tmp/sheet.png')

    const preserved = stripUnrequestedImages('run', structuredClone(batch), true) as typeof batch
    expect((preserved.results[1] as any).result.imageBase64).toBe(FAKE_PNG_B64)
    expect((preserved.results[2] as any).result.imageBase64).toBe(FAKE_PNG_B64)
  })
})

describe('POST /v1/run imageBase64 filtering', () => {
  it('omits imageBase64 for nested render and render.sheet steps in a batch by default', async () => {
    nextResult = {
      changed: [],
      revision: 1,
      diff: [],
      results: [
        {command: 'body.set', result: {ok: true}},
        {
          command: 'render',
          result: {path: '/tmp/front.png', width: 768, height: 1024, bytes: 862820, imageBase64: FAKE_PNG_B64},
        },
        {
          command: 'render.sheet',
          result: {path: '/tmp/sheet.png', width: 1920, height: 512, bytes: 912000, imageBase64: FAKE_PNG_B64},
        },
      ],
    }

    const {status, json} = await postRun({command: 'run', input: {commands: []}})
    expect(status).toBe(200)
    expect(json.result.results[1].result).toEqual({path: '/tmp/front.png', width: 768, height: 1024, bytes: 862820})
    expect(json.result.results[2].result).toEqual({path: '/tmp/sheet.png', width: 1920, height: 512, bytes: 912000})
  })

  it('preserves imageBase64 when includeImage is explicitly true for top-level and batch renders', async () => {
    nextResult = {path: '/tmp/face.png', width: 320, height: 240, bytes: 1200, imageBase64: FAKE_PNG_B64}
    const direct = await postRun({command: 'render', input: {view: 'face'}, includeImage: true})
    expect(direct.status).toBe(200)
    expect(direct.json.result.imageBase64).toBe(FAKE_PNG_B64)

    nextResult = {
      changed: [],
      revision: 2,
      results: [
        {command: 'render', result: {path: '/tmp/front.png', width: 320, height: 240, imageBase64: FAKE_PNG_B64}},
      ],
    }
    const batch = await postRun({command: 'run', input: {commands: []}, includeImage: true})
    expect(batch.status).toBe(200)
    expect(batch.json.result.results[0].result.imageBase64).toBe(FAKE_PNG_B64)
  })
})
