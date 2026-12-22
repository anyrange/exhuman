// A render's PNG (imageBase64) leaves /v1/run only when the caller asks with `includeImage: true`, both
// for renders and for the render steps of a `run` batch. The command runner here is synthetic.
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {serve} from '../src/daemon/server.ts'
import {withoutImages} from '../src/images.ts'
import * as CommandRunner from '../src/services/CommandRunner.ts'
import {startServices, TOKEN, type Services} from './support/daemon.ts'

const FAKE_PNG_B64 = Buffer.from('synthetic-png-bytes').toString('base64')

let services: Services
let stop = async () => {}
let port = 0
let nextResult: unknown = {}

beforeAll(async () => {
  services = await startServices()
  const runner = Layer.succeed(
    CommandRunner.CommandRunner,
    CommandRunner.CommandRunner.of({run: () => Effect.sync(() => structuredClone(nextResult))}),
  )
  class Port extends Context.Service<Port, number>()('test/ServedPort') {}
  const server = ManagedRuntime.make(
    Layer.effect(Port, serve({token: TOKEN, port: 0})).pipe(
      Layer.provide(runner),
      Layer.provide(Layer.succeedContext(services.context)),
    ),
  )
  port = Context.get(await server.context(), Port)
  stop = () => server.dispose()
})

afterAll(async () => {
  await stop()
  await services.stop()
})

async function postRun(body: Record<string, unknown>) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/run`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`},
    body: JSON.stringify(body),
  })
  return {status: res.status, json: (await res.json()) as {result?: any; error?: any}}
}

describe('withoutImages', () => {
  it('takes the PNG out of a render', () => {
    const sample = {path: '/tmp/a.png', width: 768, height: 1024, bytes: 1234, imageBase64: FAKE_PNG_B64}
    expect(withoutImages('render', sample)).toEqual({path: '/tmp/a.png', width: 768, height: 1024, bytes: 1234})
    expect(sample.imageBase64).toBe(FAKE_PNG_B64)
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

    const stripped = withoutImages('run', batch) as typeof batch
    expect('imageBase64' in (stripped.results[1] as any).result).toBe(false)
    expect('imageBase64' in (stripped.results[2] as any).result).toBe(false)
    expect((stripped.results[1] as any).result.path).toBe('/tmp/front.png')
    expect((stripped.results[2] as any).result.path).toBe('/tmp/sheet.png')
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
