import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {
  ENGINE_PROTOCOL,
  ENGINE_RPC_AUTH_PREFIX,
  ENGINE_RPC_MAX_FRAME_BYTES,
  ENGINE_RPC_SUBPROTOCOL,
  EngineBusy,
  EngineFailure,
  EngineRpcs,
  FeatureUnavailable,
  InvalidInput,
  SetupRequired,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schedule from 'effect/Schedule'
import * as Socket from 'effect/socket/Socket'
import {scan} from '../../../../scripts/specifiers/scan.mjs'
import {
  classifyEngineError,
  jsonSafeState,
  startEngineTransport,
  takeBootstrap,
} from '../../src/host/transport.ts'
import {createBackend, createFailedBackend} from '../../src/host/backend.ts'

const engineRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')

/** In-memory bidirectional WebSocketLike pair for deterministic binary RPC testing. */
function createMemoryWebSocketPair() {
  const listenersA = {open: new Set(), message: new Set(), error: new Set(), close: new Set()}
  const listenersB = {open: new Set(), message: new Set(), error: new Set(), close: new Set()}
  let stateA = 0
  let stateB = 0
  const framesAtoB = []
  const framesBtoA = []

  const emit = (listeners, type, event) => {
    for (const fn of [...listeners[type]]) fn(event)
  }

  const makeEnd = (getState, setState, ownListeners, peerListeners, setPeerState, ownFrames) => ({
    get readyState() {
      return getState()
    },
    addEventListener(type, listener, options) {
      if (options?.once) {
        const wrapped = event => {
          ownListeners[type].delete(wrapped)
          listener(event)
        }
        ownListeners[type].add(wrapped)
      } else {
        ownListeners[type].add(listener)
      }
    },
    removeEventListener(type, listener) {
      ownListeners[type].delete(listener)
    },
    send(data) {
      if (getState() !== 1) throw new Error('WebSocket is not open')
      const copy = data instanceof Uint8Array ? data.slice() : data
      ownFrames.push(copy)
      queueMicrotask(() => {
        if (getState() !== 1) return
        emit(peerListeners, 'message', {
          type: 'message',
          data: copy instanceof Uint8Array ? copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) : copy,
        })
      })
    },
    close(code = 1000, reason = '') {
      if (getState() === 3) return
      setState(3)
      setPeerState(3)
      queueMicrotask(() => {
        emit(ownListeners, 'close', {type: 'close', code, reason})
        emit(peerListeners, 'close', {type: 'close', code, reason})
      })
    },
  })

  const pageEnd = makeEnd(
    () => stateA,
    v => {
      stateA = v
    },
    listenersA,
    listenersB,
    v => {
      stateB = v
    },
    framesAtoB,
  )
  const daemonEnd = makeEnd(
    () => stateB,
    v => {
      stateB = v
    },
    listenersB,
    listenersA,
    v => {
      stateA = v
    },
    framesBtoA,
  )

  return {
    pageEnd,
    daemonEnd,
    framesAtoB,
    framesBtoA,
    open() {
      queueMicrotask(() => {
        if (stateA !== 0) return
        stateA = 1
        stateB = 1
        emit(listenersA, 'open', {type: 'open'})
        emit(listenersB, 'open', {type: 'open'})
      })
    },
    rejectHandshake(code = 1006) {
      queueMicrotask(() => {
        stateA = 3
        stateB = 3
        emit(listenersA, 'error', {type: 'error'})
        emit(listenersA, 'close', {type: 'close', code, reason: 'Unauthorized'})
      })
    },
  }
}

function makeDaemonClientLayer(daemonSocket) {
  return RpcClient.layerProtocolSocket({
    retryTransientErrors: false,
    retryPolicy: Schedule.recurs(0),
    pingInterval: '30 seconds',
    pingTimeout: '60 seconds',
  }).pipe(
    Layer.provide(
      Layer.effect(
        Socket.Socket,
        Socket.fromWebSocket(Effect.succeed(daemonSocket), {disableReconnects: true}),
      ),
    ),
    Layer.provide(RpcSerialization.layerSchemaBinary({maxFrameSize: ENGINE_RPC_MAX_FRAME_BYTES})),
  )
}

test('the transport stays independent of the engine', () => {
  const {specifiers} = scan(join(engineRoot, 'src/host/transport.ts'))
  const local = specifiers.map(s => s.value).filter(v => v.startsWith('.'))
  assert.deepEqual(local, [])
})

test('takeBootstrap removes the credentials from the page and rejects malformed ones', () => {
  const page = {__EXH_ENGINE_RPC__: {url: 'ws://127.0.0.1:59999/v1/engine-rpc', token: 'a'.repeat(64), protocol: ENGINE_PROTOCOL}}
  assert.equal(takeBootstrap(page)?.token, 'a'.repeat(64))
  assert.equal('__EXH_ENGINE_RPC__' in page, false)
  assert.equal(takeBootstrap(page), null)
  assert.equal(takeBootstrap({__EXH_ENGINE_RPC__: {url: 1}}), null)
})

test('a page whose engine did not start answers every call with the reason', async () => {
  const backend = createFailedBackend(new Error('The character files are missing.'))
  for (const call of [backend.hello(), backend.getDocument(), backend.runCommand('body.set', {})]) {
    const error = await Effect.runPromise(Effect.flip(call))
    assert.equal(error._tag, 'SetupRequired')
    assert.match(error.message, /character files are missing/)
  }
})

test('jsonSafeState strips undefined keys and classifyEngineError maps structured EngineErrors', () => {
  const normalized = jsonSafeState({
    version: 3,
    name: 'Hero',
    optionalKey: undefined,
    nested: {ok: true, drop: undefined},
  })
  assert.deepEqual(normalized, {version: 3, name: 'Hero', nested: {ok: true}})
  assert.equal('optionalKey' in normalized, false)

  assert.equal(classifyEngineError(new Error('Unknown body control "foo"'), 'command', 'body.set')._tag, 'InvalidInput')
  assert.equal(
    classifyEngineError(new Error('Needs the optional Athletic body source'), 'command', 'body.detail')._tag,
    'FeatureUnavailable',
  )
  assert.equal(
    classifyEngineError({_tag: 'AssetMissing', message: 'missing pack'}, 'start')._tag,
    'SetupRequired',
  )
  assert.equal(classifyEngineError(new Error('Editor stayed busy for 180 s'), 'command')._tag, 'EngineBusy')
  const generic = classifyEngineError(new Error('WebGL boom'), 'render', 'render')
  assert.equal(generic._tag, 'EngineFailure')
  assert.equal(generic.stage, 'render')
})

test('startEngineTransport serves EngineRpcs over binary WebSocket frames with error propagation and cleanup', async () => {
  const pair = createMemoryWebSocketPair()
  let receivedProtocols = []
  let receivedUrl = ''
  let disconnectCalled = 0

  let currentState = {
    version: 3,
    engine: 'epic',
    preset: 'neutral',
    name: 'Hero Alpha',
    targets: {0: 172},
    look: {skin: '#c89173', transient: undefined},
  }
  const projectZip = Uint8Array.from({length: 4096}, (_, i) => (i * 29 + 3) & 255)
  const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const glbBytes = Uint8Array.from([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 16, 0, 0, 0])
  let openedBytes = null
  let exportedClips
  let resetPreset = null

  const renderer = {UNMASKED_RENDERER_WEBGL: 1, UNMASKED_VENDOR_WEBGL: 2}
  const api = {
    version: 1,
    ctx: {
      s: {rig: null},
      stage: {
        renderer: {
          getContext: () => ({
            getExtension: () => renderer,
            getParameter: id => (id === 1 ? 'Test Renderer' : 'Test Vendor'),
          }),
        },
      },
    },
    idle: async () => {},
    finishLive: async () => {},
    snapshot: () => currentState,
    restore: async next => {
      if (next.broken === true) throw new Error('Unknown pose "broken"')
      currentState = structuredClone(next)
    },
    reset: async preset => {
      resetPreset = preset
      currentState = {...currentState, preset}
    },
    render: async req => ({
      format: 'png',
      width: req.width,
      height: req.height,
      bytes: pngBytes,
      camera: {position: [0, 1.2, 4], target: [0, 1, 0], crop: req.crop, side: 'both'},
      settling: false,
    }),
    sheet: async (tiles, opts) => {
      assert.deepEqual(tiles, [{label: 'front', bytes: pngBytes}])
      return {format: 'png', width: opts.columns * opts.tileWidth, height: opts.tileHeight, bytes: pngBytes}
    },
    exportFile: async (format, {clips}) => {
      exportedClips = clips
      return {name: `hero.${format}`, bytes: glbBytes, notices: ['synthetic test notice']}
    },
    saveProject: async () => ({name: currentState.name, bytes: projectZip}),
    openProject: async bytes => {
      openedBytes = bytes
      currentState = {...currentState, name: 'Loaded From Zip'}
    },
  }
  const runCommand = async (h, command, input) => {
    assert.equal(h, api)
    if (command === 'body.set') return {values: input.values, dropped: undefined}
    throw Error('Unknown engine command "' + command + '".')
  }

  const token = 'f'.repeat(64)
  const transportPromise = startEngineTransport({
    bootstrap: {url: 'ws://127.0.0.1:59999/v1/engine-rpc', token, protocol: ENGINE_PROTOCOL},
    backend: createBackend(api, runCommand),
    createWebSocket: (url, protocols) => {
      receivedUrl = url
      receivedProtocols = [...protocols]
      pair.open()
      return pair.pageEnd
    },
    onDisconnect: () => {
      disconnectCalled += 1
    },
  })

  const transport = await transportPromise
  assert.equal(receivedUrl, 'ws://127.0.0.1:59999/v1/engine-rpc')
  assert.deepEqual(receivedProtocols, [ENGINE_RPC_SUBPROTOCOL, `${ENGINE_RPC_AUTH_PREFIX}${token}`])

  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(EngineRpcs)

        const hello = yield* client['Engine.Hello']({protocol: ENGINE_PROTOCOL})
        assert.equal(hello.protocol, ENGINE_PROTOCOL)
        assert.equal(hello.version, '1')

        yield* client['Engine.Idle']()

        // State request strips undefined keys cleanly over SchemaBinary.
        const doc = yield* client['Document.Get']()
        assert.equal(doc.state.name, 'Hero Alpha')
        assert.equal('transient' in doc.state.look, false)

        // State restore + typed InvalidInput error propagation.
        yield* client['Document.Restore']({state: {...doc.state, name: 'Restored Hero'}})
        assert.equal((yield* client['Document.Get']()).state.name, 'Restored Hero')

        const badRestore = yield* Effect.flip(client['Document.Restore']({state: {broken: true}}))
        assert.equal(badRestore._tag, 'InvalidInput')
        assert.match(badRestore.message, /Unknown pose/)

        // Reset preset.
        yield* client['Document.Reset']({preset: 'asian'})
        assert.equal(resetPreset, 'asian')

        // Native binary transfer: Project.Save & Project.Open.
        const saved = yield* client['Project.Save']()
        assert.equal(saved.name, 'restored-hero.exhuman')
        assert.deepEqual(saved.bytes, projectZip)

        yield* client['Project.Open']({bytes: projectZip})
        assert.deepEqual(openedBytes, projectZip)
        assert.equal((yield* client['Document.Get']()).state.name, 'Loaded From Zip')

        // Native binary transfer: Export.File, with its clips.
        const exported = yield* client['Export.File']({format: 'glb', resolution: 512})
        assert.equal(exported.name, 'hero.glb')
        assert.deepEqual(exported.bytes, glbBytes)
        assert.deepEqual(exported.notices, ['synthetic test notice'])

        const animated = yield* client['Export.File']({format: 'animation', clips: ['walk']})
        assert.equal(animated.name, 'hero.animation')
        assert.deepEqual(exportedClips, ['walk'])

        // Native binary transfer: Render.Still & Render.Sheet.
        const still = yield* client['Render.Still']({
          view: 'front',
          crop: 'full',
          width: 256,
          height: 340,
          transparent: false,
          format: 'png',
          settle: false,
        })
        assert.equal(still.image.width, 256)
        assert.equal(still.image.height, 340)
        assert.deepEqual(still.image.bytes, pngBytes)
        assert.equal(still.settling, false)

        const sheet = yield* client['Render.Sheet']({
          tiles: [{label: 'front', image: still.image}],
          columns: 1,
          tileWidth: 256,
          tileHeight: 340,
        })
        assert.deepEqual(sheet.bytes, pngBytes)

        // Command.Run answers plain JSON and maps the command's own errors.
        const ran = yield* client['Command.Run']({command: 'body.set', input: {values: {waist: 62}}})
        assert.deepEqual(ran.output, {values: {waist: 62}})
        const unknown = yield* Effect.flip(client['Command.Run']({command: 'pose.set', input: {}}))
        assert.equal(unknown._tag, 'InvalidInput')
        assert.equal(unknown.command, 'pose.set')
      }),
    ).pipe(Effect.provide(makeDaemonClientLayer(pair.daemonEnd))),
  )

  // Every wire frame sent across the socket is binary Uint8Array (SchemaBinary, no JSON strings).
  assert.ok(pair.framesAtoB.length > 0 && pair.framesAtoB.every(f => f instanceof Uint8Array))
  assert.ok(pair.framesBtoA.length > 0 && pair.framesBtoA.every(f => f instanceof Uint8Array))

  // Closing the daemon side triggers clean page-side disconnect and disposal.
  pair.daemonEnd.close(1000, 'done')
  await transport.closed
  assert.equal(disconnectCalled, 1)
  await transport.close()
})

test('startEngineTransport rejects cleanly when handshake fails', async () => {
  const pair = createMemoryWebSocketPair()
  await assert.rejects(
    () =>
      startEngineTransport({
        bootstrap: {url: 'ws://127.0.0.1:59999/v1/engine-rpc', token: '0'.repeat(64), protocol: ENGINE_PROTOCOL},
        backend: createFailedBackend(Error('not started')),
        createWebSocket: () => {
          pair.rejectHandshake(1006)
          return pair.pageEnd
        },
        openTimeoutMs: 2000,
      }),
    /handshake failed|closed before opening/i,
  )
})

test('only drag steps, their frames and reads leave the clothes of a drag unfitted', async () => {
  const calls = []
  const api = {
    idle: async () => calls.push('idle'),
    finishLive: async () => calls.push('finishLive'),
    snapshot: () => ({}),
    edit: async (_write, options) => calls.push(['edit', options]),
    exportFile: async () => (calls.push('export'), {name: 'a.glb', bytes: new Uint8Array(1), notices: []}),
    saveProject: async () => (calls.push('save'), {name: 'a', bytes: new Uint8Array(1)}),
    restore: async () => calls.push('restore'),
    ctx: {s: {}},
  }
  const backend = createBackend(api, async (h, command) => {
    if (command.endsWith('.set')) await h.edit(() => {}, {measure: true})
  })
  const after = async effect => {
    calls.length = 0
    await Effect.runPromise(effect)
    return structuredClone(calls)
  }
  assert.deepEqual(await after(backend.runCommand('body.set', {}, true)), [['edit', {measure: true, live: true}]])
  assert.deepEqual(await after(backend.runCommand('body.params', {})), [])
  assert.deepEqual(await after(backend.getDocument()), ['idle'])
  // The same command outside a drag, and a drag of anything but the body, find a finished scene.
  assert.deepEqual(await after(backend.runCommand('body.set', {})), ['finishLive', ['edit', {measure: true}]])
  assert.deepEqual(await after(backend.runCommand('look.set', {}, true)), ['finishLive', ['edit', {measure: true}]])
  assert.deepEqual(await after(backend.exportFile('glb')), ['finishLive', 'export'])
  assert.deepEqual(await after(backend.saveProject()), ['finishLive', 'save'])
  assert.deepEqual(await after(backend.restoreDocument({})), ['finishLive', 'restore'])
  assert.deepEqual(await after(backend.idle()), ['finishLive', 'idle'])
})
