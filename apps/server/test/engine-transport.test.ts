// Unit tests for the daemon <-> page EngineTransport WebSocket server and page-side transport module.
// Runs without Chrome or character assets, over real loopback sockets with SchemaBinary frames.
import * as NodeWS from '@effect/platform-node/NodeWS'
import {
  ENGINE_PROTOCOL,
  ENGINE_RPC_AUTH_PREFIX,
  ENGINE_RPC_PATH,
  ENGINE_RPC_SUBPROTOCOL,
  EngineBusy,
  EngineFailure,
  FeatureUnavailable,
  InvalidInput,
  SetupRequired,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Stream from 'effect/Stream'
import type * as Socket from 'effect/socket/Socket'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {startEngineTransport, type EngineRpcBackend} from '../../../packages/engine/src/host/transport.ts'
import * as EngineTransport from '../src/services/EngineTransport.ts'

const ALLOWED_ORIGIN = 'http://127.0.0.1:5848'
const logs: string[] = []
const runtime = ManagedRuntime.make(
  EngineTransport.layer({
    log: line => logs.push(line),
    allowedOrigins: [ALLOWED_ORIGIN],
    pingInterval: '30 seconds',
    pingTimeout: '60 seconds',
  }),
)
let transport: EngineTransport.EngineTransport['Service']
let port = 0

beforeAll(async () => {
  transport = await runtime.runPromise(EngineTransport.EngineTransport)
  port = transport.port
})

afterAll(() => runtime.dispose())

const run = Effect.runPromise
const counts = () => run(Effect.all({active: transport.activeCount, pending: transport.pendingCount}))
/** The command error a failed call on session `test` becomes. */
const refusal = <A, E>(call: Effect.Effect<A, E>) =>
  run(
    Effect.exit(call).pipe(
      Effect.map(exit => {
        if (Exit.isSuccess(exit)) throw new Error('expected the call to fail')
        return EngineTransport.engineCallError('test', Cause.squash(exit.cause))
      }),
    ),
  )

function probeUpgrade(
  path: string,
  options: {headers?: Record<string, string>; protocols?: ReadonlyArray<string>} = {},
): Promise<{status: number; body: string; protocol?: string}> {
  return new Promise((resolve, reject) => {
    const ws = new NodeWS.WebSocket(`ws://127.0.0.1:${port}${path}`, options.protocols ? [...options.protocols] : [], {
      headers: options.headers ?? {},
    })
    ws.on('open', () => {
      const protocol = ws.protocol
      ws.close()
      resolve({status: 101, body: '', protocol})
    })
    ws.on('unexpected-response', (_req, res) => {
      let body = ''
      res.on('data', chunk => (body += String(chunk)))
      res.on('end', () => resolve({status: res.statusCode ?? 0, body}))
    })
    ws.on('error', err => {
      if ((err as {message?: string}).message?.includes('Unexpected server response')) return
      reject(err)
    })
  })
}

function makeFakeBackend(overrides: Partial<EngineRpcBackend> = {}): EngineRpcBackend {
  let state: Record<string, unknown> = {
    version: 3,
    engine: 'epic',
    preset: 'neutral',
    name: 'Synthetic Character',
    targets: {'0': 172},
    look: {skin: '#c89173'},
  }
  const binaryPayload = Uint8Array.from({length: 2 * 1024 * 1024}, (_, index) => (index * 37 + 11) & 255)
  const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6])

  return {
    hello: () =>
      Effect.succeed({
        protocol: ENGINE_PROTOCOL,
        renderer: 'Synthetic WebGL2',
        vendor: 'Test Vendor',
        version: '1',
      }),
    idle: () => Effect.void,
    getDocument: () => Effect.succeed({state: structuredClone(state)}),
    restoreDocument: next =>
      Effect.sync(() => {
        state = structuredClone(next)
      }),
    resetDocument: preset =>
      Effect.sync(() => {
        state = {...state, preset}
      }),
    runCommand: command =>
      Effect.fail(
        new FeatureUnavailable({
          feature: command,
          reason: `Command "${command}" is not migrated yet.`,
        }),
      ),
    renderStill: request =>
      Effect.succeed({
        image: {format: request.format, width: request.width, height: request.height, bytes: pngBytes},
        camera: {position: [0, 1.2, 4], target: [0, 1, 0], crop: request.crop, side: 'both'},
        settling: false,
      }),
    renderSheet: request =>
      Effect.succeed({
        format: 'png',
        width: request.columns * request.tileWidth,
        height: request.tileHeight,
        bytes: pngBytes,
      }),
    renderCompare: ({height}) =>
      Effect.succeed({image: {format: 'png', width: 3 * height, height, bytes: pngBytes}, outline: null}),
    renderDiff: ({after}) => Effect.succeed({image: after, changedPercent: 0, areas: []}),
    exportFile: format =>
      Effect.succeed({
        name: `hero.${format}`,
        bytes: binaryPayload,
        notices: ['synthetic notice'],
      }),
    exportGame: ({lods}) =>
      Stream.fromIterable(
        lods.map(target => ({name: 'hero-game', triangles: 12, notices: [], target, error: 0, bytes: binaryPayload})),
      ),
    saveProject: () => Effect.succeed({name: 'synthetic-character.exhuman', bytes: binaryPayload}),
    openProject: bytes =>
      Effect.sync(() => {
        state = {...state, loadedBytes: bytes.byteLength, firstByte: bytes[0] ?? -1}
      }),
    ...overrides,
  }
}

const nodeWebSocketFactory =
  (origin = ALLOWED_ORIGIN) =>
  (url: string, protocols: ReadonlyArray<string>): Socket.WebSocketLike =>
    new NodeWS.WebSocket(url, [...protocols], {headers: {origin}}) as unknown as Socket.WebSocketLike

describe('EngineTransport local connection authentication', () => {
  it('refuses missing credentials, wrong tickets, query-string tokens, foreign origins, non-loopback hosts, and other paths', async () => {
    const pending = await run(transport.register('auth-check'))
    try {
      const validProtocols = [ENGINE_RPC_SUBPROTOCOL, `${ENGINE_RPC_AUTH_PREFIX}${pending.bootstrap.token}`]

      // Plain HTTP request rejected.
      const httpRes = await fetch(`http://127.0.0.1:${port}${ENGINE_RPC_PATH}`)
      expect(httpRes.status).toBe(404)

      // Missing subprotocols / wrong ticket rejected.
      expect((await probeUpgrade(ENGINE_RPC_PATH, {headers: {origin: ALLOWED_ORIGIN}})).status).toBe(401)
      expect(
        (
          await probeUpgrade(ENGINE_RPC_PATH, {
            headers: {origin: ALLOWED_ORIGIN},
            protocols: [ENGINE_RPC_SUBPROTOCOL, `${ENGINE_RPC_AUTH_PREFIX}${'0'.repeat(64)}`],
          })
        ).status,
      ).toBe(401)

      // Never accepts credentials in URL query string.
      expect(
        (
          await probeUpgrade(`${ENGINE_RPC_PATH}?token=${pending.bootstrap.token}`, {
            headers: {origin: ALLOWED_ORIGIN},
            protocols: validProtocols,
          })
        ).status,
      ).toBe(401)

      // Refuses foreign origins and missing origin, even with a valid ticket.
      for (const origin of ['https://evil.example', 'http://localhost:3000', 'null']) {
        expect((await probeUpgrade(ENGINE_RPC_PATH, {headers: {origin}, protocols: validProtocols})).status).toBe(401)
      }
      expect((await probeUpgrade(ENGINE_RPC_PATH, {protocols: validProtocols})).status).toBe(401)

      // Refuses non-loopback Host header.
      expect(
        (
          await probeUpgrade(ENGINE_RPC_PATH, {
            headers: {host: 'exhuman.example', origin: ALLOWED_ORIGIN},
            protocols: validProtocols,
          })
        ).status,
      ).toBe(401)

      // Refuses other paths.
      expect(
        (await probeUpgrade('/v1/rpc', {headers: {origin: ALLOWED_ORIGIN}, protocols: validProtocols})).status,
      ).toBe(404)

      // Ticket was NOT consumed by failed attempts; it still works once and selects only the base subprotocol.
      const accepted = await probeUpgrade(ENGINE_RPC_PATH, {
        headers: {origin: ALLOWED_ORIGIN},
        protocols: validProtocols,
      })
      expect(accepted.status).toBe(101)
      expect(accepted.protocol).toBe(ENGINE_RPC_SUBPROTOCOL)

      // Replaying the same single-use ticket is refused.
      expect(
        (
          await probeUpgrade(ENGINE_RPC_PATH, {
            headers: {origin: ALLOWED_ORIGIN},
            protocols: validProtocols,
          })
        ).status,
      ).toBe(401)

      // No ticket secret is ever written to logs.
      expect(logs.join('\n')).not.toContain(pending.bootstrap.token)
    } finally {
      await run(pending.cancel)
    }
  })
})

describe('EngineTransport real SchemaBinary RPC round trips, errors, and lifecycle cleanup', () => {
  it('completes real state, binary payload (2 MiB), render, and export round trips over loopback WebSocket', async () => {
    const pending = await run(transport.register('round-trip'))
    const pageHandle = await startEngineTransport({
      bootstrap: pending.bootstrap,
      backend: makeFakeBackend(),
      createWebSocket: nodeWebSocketFactory(),
    })
    const conn = await run(pending.awaitConnected(5000))
    try {
      expect(conn.hello).toEqual({
        protocol: ENGINE_PROTOCOL,
        renderer: 'Synthetic WebGL2',
        vendor: 'Test Vendor',
        version: '1',
      })
      expect(await counts()).toEqual({active: 1, pending: 0})

      await run(conn.client['Engine.Idle']())

      const initial = await run(conn.client['Document.Get']())
      expect(initial.state.name).toBe('Synthetic Character')

      await run(conn.client['Document.Restore']({state: {...initial.state, name: 'Updated Name'}}))
      expect((await run(conn.client['Document.Get']())).state.name).toBe('Updated Name')

      await run(conn.client['Document.Reset']({preset: 'asian'}))
      expect((await run(conn.client['Document.Get']())).state.preset).toBe('asian')

      // Large native binary transfer in both directions (2 MiB).
      const saved = await run(conn.client['Project.Save']())
      expect(saved.name).toBe('synthetic-character.exhuman')
      expect(saved.bytes.byteLength).toBe(2 * 1024 * 1024)
      expect(saved.bytes[0]).toBe(11)
      expect(saved.bytes[1000]).toBe((1000 * 37 + 11) & 255)

      await run(conn.client['Project.Open']({bytes: saved.bytes}))
      const afterOpen = await run(conn.client['Document.Get']())
      expect(afterOpen.state.loadedBytes).toBe(2 * 1024 * 1024)
      expect(afterOpen.state.firstByte).toBe(11)

      const exported = await run(conn.client['Export.File']({format: 'glb', resolution: 512}))
      expect(exported.name).toBe('hero.glb')
      expect(exported.bytes.byteLength).toBe(2 * 1024 * 1024)
      expect(exported.notices).toEqual(['synthetic notice'])

      const still = await run(
        conn.client['Render.Still']({
          view: 'front',
          crop: 'full',
          width: 256,
          height: 340,
          transparent: false,
          format: 'png',
          settle: false,
        }),
      )
      expect(still.image.bytes.subarray(0, 4)).toEqual(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))
      expect(still.settling).toBe(false)

      const sheet = await run(
        conn.client['Render.Sheet']({
          tiles: [{label: 'front', image: still.image}],
          columns: 1,
          tileWidth: 256,
          tileHeight: 340,
        }),
      )
      expect(sheet.bytes.subarray(0, 4)).toEqual(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))
    } finally {
      await run(conn.close)
      await pageHandle.closed
      await pageHandle.close()
    }
    expect(await counts()).toEqual({active: 0, pending: 0})
  })

  it('passes every typed EngineError on as a command error', async () => {
    const pending = await run(transport.register('error-propagation'))
    const pageHandle = await startEngineTransport({
      bootstrap: pending.bootstrap,
      backend: makeFakeBackend({
        restoreDocument: () => Effect.fail(new InvalidInput({reason: 'Bad state payload', hint: 'Check schema'})),
        runCommand: () => Effect.fail(new FeatureUnavailable({feature: 'demo', reason: 'Not migrated'})),
        openProject: () => Effect.fail(new SetupRequired({missing: ['epic-character'], reason: 'Assets missing'})),
        resetDocument: () => Effect.fail(new EngineBusy({operation: 'bake'})),
        exportFile: () => Effect.fail(new EngineFailure({reason: 'GLB encoder failed', stage: 'export'})),
      }),
      createWebSocket: nodeWebSocketFactory(),
    })
    const conn = await run(pending.awaitConnected(5000))
    try {
      const {client} = conn
      expect(await refusal(client['Document.Restore']({state: {}}))).toMatchObject({
        _tag: 'InvalidInput',
        message: 'Bad state payload',
        hint: 'Check schema',
      })
      expect(await refusal(client['Command.Run']({command: 'body.set', input: {}}))).toMatchObject({
        _tag: 'FeatureUnavailable',
        message: 'Not migrated',
      })
      expect(await refusal(client['Project.Open']({bytes: new Uint8Array([1, 2, 3])}))).toMatchObject({
        _tag: 'SetupRequired',
        reason: 'Assets missing',
      })
      expect(await refusal(client['Document.Reset']({preset: 'neutral'}))).toMatchObject({
        _tag: 'SessionBusy',
        session: 'test',
        hint: 'The engine is busy with bake.',
      })
      expect(await refusal(client['Export.File']({format: 'glb'}))).toMatchObject({
        _tag: 'EngineFailure',
        message: 'GLB encoder failed',
      })
    } finally {
      await run(conn.close)
      await pageHandle.closed
      await pageHandle.close()
    }
  })

  it('cleans up cancelled tickets, timeouts, and unexpected page disconnects', async () => {
    // 1. Cancel removes pending ticket immediately and prevents late connection.
    const cancelled = await run(transport.register('cancel-me'))
    expect((await counts()).pending).toBe(1)
    await run(cancelled.cancel)
    expect((await counts()).pending).toBe(0)
    const lateAttempt = await probeUpgrade(ENGINE_RPC_PATH, {
      headers: {origin: ALLOWED_ORIGIN},
      protocols: [ENGINE_RPC_SUBPROTOCOL, `${ENGINE_RPC_AUTH_PREFIX}${cancelled.bootstrap.token}`],
    })
    expect(lateAttempt.status).toBe(401)

    // 2. Timeout fails with engine_error and removes pending ticket.
    const timedOut = await run(transport.register('timeout-me'))
    expect(await refusal(timedOut.awaitConnected(80))).toMatchObject({code: 'engine_error'})
    expect((await counts()).pending).toBe(0)

    // 3. Unexpected peer disconnect fires onDisconnect and fails in-flight RPCs as page_crashed.
    const disconnects: string[] = []
    const livePending = await run(
      transport.register('crash-me', {
        onDisconnect: reason => disconnects.push(reason),
      }),
    )
    const pageHandle = await startEngineTransport({
      bootstrap: livePending.bootstrap,
      backend: makeFakeBackend({
        idle: () => Effect.never,
      }),
      createWebSocket: nodeWebSocketFactory(),
    })
    const conn = await run(livePending.awaitConnected(5000))
    const inflight = refusal(conn.client['Engine.Idle']())
    await pageHandle.close()

    expect(await inflight).toMatchObject({code: 'page_crashed'})
    await expect.poll(() => disconnects.length).toBe(1)
    await expect.poll(async () => (await counts()).active).toBe(0)
    await run(conn.close)
  })
})
