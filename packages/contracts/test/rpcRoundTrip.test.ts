import {assert, describe, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Rpc from 'effect/rpc/Rpc'
import * as RpcSchema from 'effect/rpc/RpcSchema'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import {
  CommandInvokeRpc,
  CommandRunRpc,
  DocumentGetRpc,
  DocumentResetRpc,
  DocumentRestoreRpc,
  ENGINE_PROTOCOL,
  ENGINE_RPC_AUTH_PREFIX,
  ENGINE_RPC_MAX_FRAME_BYTES,
  ENGINE_RPC_PATH,
  ENGINE_RPC_SUBPROTOCOL,
  EngineBusy,
  EngineCrashed,
  EngineFailure,
  EngineHelloRpc,
  EngineIdleRpc,
  EngineRpcs,
  EngineTransportBootstrap,
  EventsSubscribeRpc,
  ExhRpcs,
  ExportFileRpc,
  ExportGameRpc,
  FeatureUnavailable,
  FilesReadRpc,
  InvalidInput,
  NotFound,
  ProjectOpenRpc,
  ProjectSaveRpc,
  RenderSheetRpc,
  RenderStillRpc,
  SetupRequired,
  ViewportFrameRpc,
  ViewportOpenRpc,
  ViewportUpdateRpc,
} from '../src/index.ts'

const bytes = (length: number, seed = 7) => Uint8Array.from({length}, (_, index) => (index * 31 + seed) & 255)

const image = (length = 4096) => ({
  format: 'jpeg',
  width: 384,
  height: 512,
  bytes: bytes(length),
})

const viewpoint = {
  position: [0, 1.2, 4.6],
  target: [0, 0.9, 0],
  crop: 'full',
  side: 'both',
}

interface Wire {
  readonly name: string
  readonly codecFor: RpcSerialization.CodecFor
  readonly transmit: (encoded: unknown) => unknown
}

const serializations = Effect.gen(function* () {
  const binary = yield* RpcSerialization.RpcSerialization.pipe(Effect.provide(RpcSerialization.layerSchemaBinary()))
  const wires: ReadonlyArray<Wire> = [
    {
      name: 'json',
      codecFor: RpcSerialization.json.codecFor,
      transmit: encoded => JSON.parse(JSON.stringify(encoded)),
    },
    {
      name: 'schema-binary',
      codecFor: binary.codecFor,
      transmit: encoded => {
        assert.instanceOf(encoded, Uint8Array)
        return encoded instanceof Uint8Array ? encoded.slice() : encoded
      },
    },
  ]
  return wires
})

const roundTrip = <T>(wire: Wire, schema: Codec<T>, value: T): T => {
  const codec = wire.codecFor(schema)
  return Schema.decodeUnknownSync(codec)(wire.transmit(Schema.encodeSync(codec)(value)))
}

const decoded = <T>(schema: Codec<T>, encoded: unknown): T => Schema.decodeUnknownSync(schema)(encoded)

type Codec<T> = Schema.Codec<T, unknown>
type ExitCodec = Codec<Exit.Exit<unknown, unknown>>

interface Probe<P, S> {
  readonly tag: string
  readonly payload: Codec<P>
  readonly success: Codec<S>
  readonly exit: ExitCodec
}

const unary = <P, S>(
  rpc: {
    readonly _tag: string
    readonly payloadSchema: Codec<P>
    readonly successSchema: Codec<S>
  },
  exit: ExitCodec,
): Probe<P, S> => ({tag: rpc._tag, payload: rpc.payloadSchema, success: rpc.successSchema, exit})

const streaming = <P, S>(
  rpc: {
    readonly _tag: string
    readonly payloadSchema: Codec<P>
    readonly successSchema: {readonly success: Codec<S>}
  },
  exit: ExitCodec,
): Probe<P, S> => ({
  tag: rpc._tag,
  payload: rpc.payloadSchema,
  success: rpc.successSchema.success,
  exit,
})

const checkPayload = <P, S>(wire: Wire, probe: Probe<P, S>, encoded: unknown) => {
  const value = decoded(probe.payload, encoded)
  assert.deepStrictEqual(roundTrip(wire, probe.payload, value), value, `${probe.tag} payload over ${wire.name}`)
}

const checkSuccess = <P, S>(wire: Wire, probe: Probe<P, S>, encoded: unknown) => {
  const value = decoded(probe.success, encoded)
  const back = roundTrip(wire, probe.exit, Exit.succeed(value))
  assert.isTrue(Exit.isSuccess(back), `${probe.tag} success over ${wire.name}`)
  if (Exit.isSuccess(back)) assert.deepStrictEqual(back.value, value)
}

const checkChunks = <P, S>(wire: Wire, probe: Probe<P, S>, encoded: ReadonlyArray<unknown>) => {
  const schema = Schema.NonEmptyArray(probe.success)
  const values = decoded(schema, encoded)
  assert.deepStrictEqual(roundTrip(wire, schema, values), values, `${probe.tag} chunks over ${wire.name}`)
}

const checkFailure = <P, S>(wire: Wire, probe: Probe<P, S>, error: object) => {
  const back = roundTrip(wire, probe.exit, Exit.fail(error))
  const found = Exit.isFailure(back) ? Exit.findErrorOption(back) : Option.none()
  assert.isTrue(Option.isSome(found), `${probe.tag} failure over ${wire.name}`)
  if (Option.isNone(found)) return
  const value = found.value
  assert.isTrue(Predicate.isObject(value))
  assert.strictEqual(Object.getPrototypeOf(value), Object.getPrototypeOf(error))
  assert.deepStrictEqual(Predicate.isObject(value) ? {...value} : value, {...error})
}

const invoke = unary(CommandInvokeRpc, Rpc.exitSchema(CommandInvokeRpc))
const frameOnce = unary(ViewportFrameRpc, Rpc.exitSchema(ViewportFrameRpc))
const frames = streaming(ViewportOpenRpc, Rpc.exitSchema(ViewportOpenRpc))
const update = unary(ViewportUpdateRpc, Rpc.exitSchema(ViewportUpdateRpc))
const files = streaming(FilesReadRpc, Rpc.exitSchema(FilesReadRpc))
const events = streaming(EventsSubscribeRpc, Rpc.exitSchema(EventsSubscribeRpc))
const still = unary(RenderStillRpc, Rpc.exitSchema(RenderStillRpc))
const sheet = unary(RenderSheetRpc, Rpc.exitSchema(RenderSheetRpc))
const exportFile = unary(ExportFileRpc, Rpc.exitSchema(ExportFileRpc))
const exportGame = streaming(ExportGameRpc, Rpc.exitSchema(ExportGameRpc))
const projectSave = unary(ProjectSaveRpc, Rpc.exitSchema(ProjectSaveRpc))
const projectOpen = unary(ProjectOpenRpc, Rpc.exitSchema(ProjectOpenRpc))
const engineHello = unary(EngineHelloRpc, Rpc.exitSchema(EngineHelloRpc))
const engineIdle = unary(EngineIdleRpc, Rpc.exitSchema(EngineIdleRpc))
const documentGet = unary(DocumentGetRpc, Rpc.exitSchema(DocumentGetRpc))
const documentRestore = unary(DocumentRestoreRpc, Rpc.exitSchema(DocumentRestoreRpc))
const documentReset = unary(DocumentResetRpc, Rpc.exitSchema(DocumentResetRpc))
const commandRun = unary(CommandRunRpc, Rpc.exitSchema(CommandRunRpc))

describe('every RPC', () => {
  it.effect('can be encoded in both message formats', () =>
    Effect.gen(function* () {
      for (const wire of yield* serializations) {
        for (const rpc of [...ExhRpcs.requests.values(), ...EngineRpcs.requests.values()]) {
          const stream = RpcSchema.isStreamSchema(rpc.successSchema)
          const schemas = stream ? [rpc.successSchema.success, rpc.successSchema.error] : [rpc.successSchema]
          // Building the codec is the test: a union whose members cannot be told apart has no binary layout.
          for (const schema of [rpc.payloadSchema, rpc.errorSchema, ...schemas])
            assert.isDefined(wire.codecFor(schema), `${wire.name} ${rpc._tag}`)
        }
      }
    }),
  )
})

describe('RPC payloads with binary data', () => {
  it.effect('Command.Invoke carries images as top-level attachments', () =>
    Effect.gen(function* () {
      for (const wire of yield* serializations) {
        checkPayload(wire, invoke, {
          command: 'render',
          session: 'hero',
          input: {view: 'face', width: 512},
          client: 'cli',
          includeImage: true,
        })
        checkSuccess(wire, invoke, {
          output: {path: '/tmp/r.png', width: 512, height: 683},
          attachments: [{kind: 'image', path: '/tmp/r.png', image: image()}],
          ms: 41.5,
        })
        checkSuccess(wire, invoke, {
          output: {color: '#7b4731'},
          change: {
            changed: ['look.hairColor'],
            revision: 12,
            diff: [{path: 'look.hairColor', from: '#000000', to: '#7b4731'}],
          },
          attachments: [],
          ms: 3,
        })
        checkFailure(
          wire,
          invoke,
          new InvalidInput({
            reason: 'Invalid input for render.',
            command: 'render',
            issues: [{path: 'width', message: 'Expected a value between 64 and 4096'}],
            hint: 'See `exh describe render`.',
          }),
        )
      }
    }),
  )

  it.effect('Viewport frames: single, superseded, streamed and updated', () =>
    Effect.gen(function* () {
      const request = {
        session: 'hero',
        viewer: 'tab-3f2a',
        request: {view: 'front', format: 'webp', quality: 0.7},
      }
      const frame = {
        image: image(),
        camera: viewpoint,
        revision: 11,
        stateHash: '2f63ae80fa70e4a4',
        renderMs: 38,
      }
      for (const wire of yield* serializations) {
        checkPayload(wire, frameOnce, request)
        checkPayload(wire, frames, request)
        checkPayload(wire, update, {
          ...request,
          request: {camera: {position: [1, 1.5, 3], target: [0, 1, 0]}},
        })
        checkSuccess(wire, frameOnce, frame)
        checkSuccess(wire, frameOnce, null)
        checkChunks(wire, frames, [frame, {...frame, revision: 12, image: image(2 * 1024 * 1024)}])
        checkFailure(wire, frames, new EngineCrashed({session: 'hero', reason: 'GPU process exited'}))
      }
    }),
  )

  it.effect('Files.Read streams a header, then byte chunks', () =>
    Effect.gen(function* () {
      for (const wire of yield* serializations) {
        checkPayload(wire, files, {path: '/Users/someone/.exhuman/exports/hero/hero.glb'})
        checkChunks(wire, files, [
          {type: 'header', name: 'hero.glb', mimeType: 'model/gltf-binary', size: 1536},
          {type: 'chunk', offset: 0, bytes: bytes(1024)},
          {type: 'chunk', offset: 1024, bytes: bytes(512, 3)},
        ])
        checkFailure(wire, files, new NotFound({resource: 'foreignFile', id: '/etc/hosts'}))
      }
    }),
  )

  it.effect('Export.Game streams one message per level', () =>
    Effect.gen(function* () {
      for (const wire of yield* serializations) {
        checkPayload(wire, exportGame, {bones: 'godot', expressions: true, lods: [1, 0.5], resolution: 1024})
        const level = {name: 'hero-game', triangles: 1200, notices: ['synthetic notice']}
        checkChunks(wire, exportGame, [
          {...level, target: 1, error: 0, bytes: bytes(4096)},
          {...level, target: 0.5, error: 0.0004, bytes: bytes(2048, 5)},
        ])
        checkFailure(wire, exportGame, new EngineFailure({reason: 'Missing joint', stage: 'export'}))
      }
    }),
  )

  it.effect('Events.Subscribe streams typed events', () =>
    Effect.gen(function* () {
      for (const wire of yield* serializations) {
        checkPayload(wire, events, {session: 'hero', types: ['state.changed', 'command']})
        checkChunks(wire, events, [
          {type: 'hello', session: 'hero', at: '2026-12-17T10:00:00.000Z'},
          {
            type: 'state.changed',
            session: 'hero',
            at: '2026-12-17T10:00:01.000Z',
            revision: 11,
            stateHash: '2f63ae80fa70e4a4',
            command: 'hair.color',
            client: 'cli',
            changed: ['look.hairColor'],
          },
          {
            type: 'command',
            session: 'hero',
            at: '2026-12-17T10:00:01.000Z',
            command: 'render',
            client: 'web',
            readOnly: true,
            ms: 52,
            input: {view: 'front'},
            ok: false,
            error: {code: 'engine_error', message: 'Render failed'},
          },
        ])
      }
    }),
  )

  it.effect('Engine renders, sheets, exports and projects move raw bytes', () =>
    Effect.gen(function* () {
      for (const wire of yield* serializations) {
        checkPayload(wire, still, {
          view: 'threeQuarter',
          crop: 'head',
          width: 768,
          height: 1024,
          transparent: false,
          background: '#202020',
          format: 'png',
        })
        checkSuccess(wire, still, {image: image(), camera: viewpoint})
        checkPayload(wire, sheet, {
          tiles: [
            {label: 'front', image: image(1000)},
            {label: 'back', image: image(1200)},
          ],
          columns: 2,
          tileWidth: 384,
          tileHeight: 512,
        })
        checkSuccess(wire, sheet, {format: 'png', width: 768, height: 512, bytes: bytes(5000)})
        checkPayload(wire, exportFile, {format: 'glb', resolution: 2048})
        checkSuccess(wire, exportFile, {
          name: 'hero.glb',
          bytes: bytes(8192),
          notices: ['synthetic notice'],
        })
        checkSuccess(wire, projectSave, {name: 'hero.exhuman', bytes: bytes(2048)})
        checkPayload(wire, projectOpen, {bytes: bytes(2048, 11)})
        checkFailure(
          wire,
          exportFile,
          new FeatureUnavailable({
            feature: 'export animation',
            reason: 'The character has no rig.',
          }),
        )
        checkFailure(wire, still, new EngineFailure({reason: 'WebGL context lost', stage: 'render'}))
        checkFailure(wire, projectOpen, new SetupRequired({missing: ['epic-character']}))
      }
    }),
  )

  it.effect('Engine session lifecycle, state and transport bootstrap contracts round-trip cleanly', () =>
    Effect.gen(function* () {
      assert.strictEqual(ENGINE_PROTOCOL, 1)
      assert.strictEqual(ENGINE_RPC_PATH, '/v1/engine-rpc')
      assert.strictEqual(ENGINE_RPC_SUBPROTOCOL, 'exh-engine-rpc.v1')
      assert.strictEqual(ENGINE_RPC_AUTH_PREFIX, 'exh-auth.')
      assert.isAbove(ENGINE_RPC_MAX_FRAME_BYTES, 64 * 1024 * 1024)
      const bootstrap = Schema.decodeUnknownSync(EngineTransportBootstrap)({
        url: 'ws://127.0.0.1:51234/v1/engine-rpc',
        token: 'a'.repeat(64),
        protocol: ENGINE_PROTOCOL,
      })
      assert.strictEqual(bootstrap.protocol, ENGINE_PROTOCOL)

      const sampleState = {
        version: 3,
        engine: 'epic',
        preset: 'neutral',
        name: 'Contract Test',
        targets: {'0': 170, '1': 62},
        look: {skin: '#c89173', clothing: true},
        solved: [0.1, 0.2, 0.3],
      }
      for (const wire of yield* serializations) {
        checkPayload(wire, engineHello, {protocol: ENGINE_PROTOCOL})
        checkSuccess(wire, engineHello, {
          protocol: ENGINE_PROTOCOL,
          renderer: 'ANGLE (Apple, Apple M4)',
          vendor: 'Google Inc. (Apple)',
          version: '1',
        })
        checkSuccess(wire, engineIdle, undefined)
        checkSuccess(wire, documentGet, {state: sampleState})
        checkPayload(wire, documentRestore, {state: sampleState})
        checkSuccess(wire, documentRestore, undefined)
        checkPayload(wire, documentReset, {preset: 'neutral'})
        checkSuccess(wire, documentReset, undefined)
        checkPayload(wire, commandRun, {command: 'state.get', input: {depth: 2}})
        checkSuccess(wire, commandRun, {output: {ok: true}})
        checkPayload(wire, still, {
          view: 'front',
          crop: 'full',
          width: 512,
          height: 683,
          transparent: false,
          format: 'jpeg',
          quality: 0.82,
          settle: false,
        })
        checkSuccess(wire, still, {image: image(), camera: viewpoint, settling: true})
        checkFailure(wire, engineHello, new EngineBusy({operation: 'setup'}))
        checkFailure(wire, documentRestore, new InvalidInput({reason: 'Invalid saved state.'}))
      }
    }),
  )
})
