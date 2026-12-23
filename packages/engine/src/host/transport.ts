import {
  ENGINE_PROTOCOL,
  ENGINE_RPC_AUTH_PREFIX,
  ENGINE_RPC_MAX_FRAME_BYTES,
  ENGINE_RPC_SUBPROTOCOL,
  EngineBusy,
  EngineFailure,
  EngineRpcs,
  EngineTransportBootstrap,
  FeatureUnavailable,
  InvalidInput,
  SetupRequired,
  type EditorState,
  type EncodedImage,
  type EngineError,
  type EngineExportFormat,
  type EngineHello,
  type ExportedFile,
  type ExportedGameLevel,
  type GameExportRequest,
  type Preset,
  type ProjectFile,
  type RenderRequest,
  type RenderedImage,
  type CompareRequest,
  type ComparedImage,
  type DiffImage,
  type DiffRequest,
  type SheetRequest,
  type TextureResolution,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as NetAddress from 'effect/net/NetAddress'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import * as Socket from 'effect/socket/Socket'
import * as SocketServer from 'effect/socket/SocketServer'
import type * as Stream from 'effect/Stream'

export interface EngineRpcBackend {
  readonly hello: () => Effect.Effect<EngineHello, EngineError>
  readonly idle: () => Effect.Effect<void, EngineError>
  readonly getDocument: () => Effect.Effect<{readonly state: EditorState}, EngineError>
  readonly restoreDocument: (state: EditorState) => Effect.Effect<void, EngineError>
  readonly resetDocument: (preset: Preset) => Effect.Effect<void, EngineError>
  /** `live`: a step of a drag, whose clothes and hair may wait for `finishLive`. */
  readonly runCommand: (
    command: string,
    input: unknown,
    live?: boolean,
  ) => Effect.Effect<{readonly output: unknown}, EngineError>
  readonly renderStill: (request: RenderRequest) => Effect.Effect<RenderedImage, EngineError>
  readonly renderSheet: (request: SheetRequest) => Effect.Effect<EncodedImage, EngineError>
  readonly renderCompare: (request: CompareRequest) => Effect.Effect<ComparedImage, EngineError>
  readonly renderDiff: (request: DiffRequest) => Effect.Effect<DiffImage, EngineError>
  readonly exportFile: (
    format: EngineExportFormat,
    resolution?: typeof TextureResolution.Type,
    clips?: readonly string[],
  ) => Effect.Effect<ExportedFile, EngineError>
  readonly exportGame: (request: GameExportRequest) => Stream.Stream<ExportedGameLevel, EngineError>
  readonly saveProject: () => Effect.Effect<ProjectFile, EngineError>
  readonly openProject: (bytes: Uint8Array) => Effect.Effect<void, EngineError>
}

export interface EngineTransportHandle {
  readonly url: string
  readonly protocol: typeof ENGINE_PROTOCOL
  readonly closed: Promise<void>
  readonly close: () => Promise<void>
}

export interface EngineTransportOptions {
  readonly bootstrap: EngineTransportBootstrap
  readonly backend: EngineRpcBackend
  readonly createWebSocket?: (url: string, protocols: ReadonlyArray<string>) => Socket.WebSocketLike
  readonly openTimeoutMs?: number
  readonly onDisconnect?: (reason?: unknown) => void
}

const ENGINE_ERROR_TAGS = new Set([
  'InvalidInput',
  'FeatureUnavailable',
  'SetupRequired',
  'EngineFailure',
  'EngineBusy',
])
const REASON_LIMIT = 2000

function isEngineError(error: unknown): error is EngineError {
  return (
    typeof error === 'object' &&
    error !== null &&
    '_tag' in error &&
    typeof (error as {_tag: unknown})._tag === 'string' &&
    ENGINE_ERROR_TAGS.has((error as {_tag: string})._tag)
  )
}

/** Where the valid values of a command are listed. */
const LISTS: Readonly<Record<string, string>> = {
  'clothing.add': '`exh catalog.list garments` says what each one looks like.',
  'pose.set': 'For any other pose start from the nearest one and turn joints: `exh describe pose.joint`.',
  'pose.joint': '`exh pose.params` lists the joints.',
  'face.set': '`exh face.params shape` and `exh face.params anatomy` list the keys.',
  'face.expression': 'Mix channels for any other expression: `exh face.params expression`.',
  'body.set': '`exh body.params` lists the keys and their ranges.',
  'skin.set': '`exh look.params skin` lists the keys and their ranges.',
}
const inputHint = (command: string | undefined): string =>
  (command !== undefined && LISTS[command]) || `Keys and ranges: \`exh describe ${command ?? '<command>'}\`.`

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as {message: unknown}).message
    if (typeof message === 'string') return message
  }
  return String(error)
}

/**
 * Normalize an EditorState to plain JSON values so keys holding `undefined` are omitted.
 * SchemaBinary requires JSON-serializable values inside `Schema.Record(Schema.String, Schema.Unknown)`,
 * matching the exact JSON semantics of the legacy CDP `page.evaluate` bridge.
 */
export function jsonSafeState(value: unknown): EditorState {
  const plain: unknown = JSON.parse(JSON.stringify(value))
  if (plain === null || typeof plain !== 'object' || Array.isArray(plain)) {
    return {}
  }
  return plain as EditorState
}

/** Map a page-side exception or host failure onto the contract's typed EngineError union. */
export function classifyEngineError(error: unknown, stage: EngineFailure['stage'], command?: string): EngineError {
  if (isEngineError(error)) return error
  const tag =
    typeof error === 'object' &&
    error !== null &&
    '_tag' in error &&
    typeof (error as {_tag: unknown})._tag === 'string'
      ? (error as {_tag: string})._tag
      : undefined
  const message = errorMessage(error).trim() || 'Engine operation failed.'
  if (tag === 'AssetMissing' || (stage === 'start' && /character files|Install|prepar/i.test(message))) {
    return new SetupRequired({
      missing: [],
      reason: message,
      hint: 'Run `exh setup --accept-terms`, then `exh setup --check`.',
    })
  }
  if (tag === 'RigLocked') {
    return new FeatureUnavailable({
      feature: command ?? stage,
      reason: message,
      hint: 'This needs content or a step exhuman does not provide here; see `exh guide errors`.',
    })
  }
  if (/not installed|needs the optional|is locked on a rigged|fixed \(non-parametric\)|unavailable/i.test(message)) {
    return new FeatureUnavailable({
      feature: command ?? stage,
      reason: message,
      hint: 'This needs content or a step exhuman does not provide here; see `exh guide errors`.',
    })
  }
  if (
    /^(Unknown |No garment|Region "|Give |Eye preset index|Invalid path|Apply a hairstyle)|must be within|takes a #hex color|cannot be set per zone|does not exist on|is worn tight|with clothing\.(visible|add) first|cannot settle while|^Nothing worn|read-only diagnostic/.test(
      message,
    )
  ) {
    return new InvalidInput({
      reason: message,
      ...(command !== undefined ? {command} : {}),
      hint: inputHint(command),
    })
  }
  if (/Editor stayed busy|still starting|task running/i.test(message)) {
    return new EngineBusy({operation: command ?? stage})
  }
  return new EngineFailure({
    reason: message.slice(0, REASON_LIMIT),
    stage,
    ...(command !== undefined ? {command} : {}),
    hint: 'The editor reported this; `exh daemon.logs` has details.',
  })
}

const decodeBootstrap = Schema.decodeUnknownExit(EngineTransportBootstrap)

/**
 * The address and one-time token that the daemon puts on the page before its scripts run. Removes
 * them from the page. `null` when a browser opened the page without a daemon.
 */
export function takeBootstrap(page: {__EXH_ENGINE_RPC__?: unknown}): EngineTransportBootstrap | null {
  const raw = page.__EXH_ENGINE_RPC__
  delete page.__EXH_ENGINE_RPC__
  const exit = decodeBootstrap(raw)
  return Exit.isSuccess(exit) ? exit.value : null
}

/** Effect RPC handler layer for `EngineRpcs`, backed by any `EngineRpcBackend`. */
export const makeHandlersLayer = (backend: EngineRpcBackend) =>
  EngineRpcs.toLayer({
    'Engine.Hello': ({protocol}) =>
      protocol === ENGINE_PROTOCOL
        ? backend.hello()
        : Effect.fail(
            new InvalidInput({
              reason: `Unsupported engine RPC protocol ${String(protocol)}.`,
              command: 'Engine.Hello',
            }),
          ),
    'Engine.Idle': () => backend.idle(),
    'Document.Get': () => backend.getDocument(),
    'Document.Restore': ({state}) => backend.restoreDocument(state),
    'Document.Reset': ({preset}) => backend.resetDocument(preset),
    'Command.Run': ({command, input, live}) => backend.runCommand(command, input, live),
    'Render.Still': request => backend.renderStill(request),
    'Render.Sheet': request => backend.renderSheet(request),
    'Render.Compare': request => backend.renderCompare(request),
    'Render.Diff': request => backend.renderDiff(request),
    'Export.File': ({format, resolution, clips}) => backend.exportFile(format, resolution, clips),
    'Export.Game': request => backend.exportGame(request),
    'Project.Save': () => backend.saveProject(),
    'Project.Open': ({bytes}) => backend.openProject(bytes),
  })

function defaultWebSocketFactory(url: string, protocols: ReadonlyArray<string>): Socket.WebSocketLike {
  return new globalThis.WebSocket(url, [...protocols])
}

/**
 * Dial the daemon's authenticated loopback WebSocket and serve `EngineRpcs` over Effect's
 * `SchemaBinary` serialization until either side closes the connection.
 */
export async function startEngineTransport(options: EngineTransportOptions): Promise<EngineTransportHandle> {
  const {bootstrap, backend, onDisconnect} = options
  if (bootstrap.protocol !== ENGINE_PROTOCOL) {
    throw new Error(`Unsupported engine RPC protocol ${String(bootstrap.protocol)}.`)
  }
  const createWebSocket = options.createWebSocket ?? defaultWebSocketFactory
  const openTimeoutMs = options.openTimeoutMs ?? 30_000
  const protocols = [ENGINE_RPC_SUBPROTOCOL, `${ENGINE_RPC_AUTH_PREFIX}${bootstrap.token}`] as const

  const opened = Deferred.makeUnsafe<void, Error>()
  let resolveClosed!: () => void
  const closed = new Promise<void>(resolve => {
    resolveClosed = resolve
  })
  let disconnected = false
  const finish = (reason?: unknown) => {
    if (disconnected) return
    disconnected = true
    resolveClosed()
    onDisconnect?.(reason)
  }

  const acquireSocket = Effect.acquireRelease(
    Effect.sync(() => {
      const ws = createWebSocket(bootstrap.url, protocols)
      let isOpen = ws.readyState === 1
      if (isOpen) {
        Deferred.doneUnsafe(opened, Exit.void)
      } else {
        const onOpen = () => {
          isOpen = true
          ws.removeEventListener('open', onOpen)
          ws.removeEventListener('error', onEarlyError)
          ws.removeEventListener('close', onEarlyClose)
          Deferred.doneUnsafe(opened, Exit.void)
        }
        const onEarlyError = () => {
          if (isOpen) return
          ws.removeEventListener('open', onOpen)
          ws.removeEventListener('error', onEarlyError)
          ws.removeEventListener('close', onEarlyClose)
          Deferred.doneUnsafe(opened, Exit.fail(new Error('Engine RPC WebSocket handshake failed.')))
        }
        const onEarlyClose = (event: Socket.WebSocketEvent) => {
          if (isOpen) return
          ws.removeEventListener('open', onOpen)
          ws.removeEventListener('error', onEarlyError)
          ws.removeEventListener('close', onEarlyClose)
          const code = typeof event.code === 'number' ? ` (${event.code})` : ''
          Deferred.doneUnsafe(opened, Exit.fail(new Error(`Engine RPC WebSocket closed before opening${code}.`)))
        }
        ws.addEventListener('open', onOpen)
        ws.addEventListener('error', onEarlyError)
        ws.addEventListener('close', onEarlyClose)
      }
      return ws
    }),
    ws =>
      Effect.sync(() => {
        if (ws.readyState === 0 || ws.readyState === 1) {
          try {
            ws.close(1000, 'Engine transport closed')
          } catch {
            ws.close()
          }
        }
      }),
  )

  const singleSocketServer = SocketServer.SocketServer.of({
    address: NetAddress.inetAddressUnsafe(NetAddress.ipv4Loopback, 0),
    run: handler =>
      Effect.gen(function* () {
        const socket = yield* Socket.fromWebSocket(acquireSocket, {
          disableReconnects: true,
          openTimeout: `${openTimeoutMs} millis`,
        })
        const exit = yield* Effect.exit(handler(socket))
        if (Exit.isFailure(exit)) {
          const squashed = Cause.squash(exit.cause)
          Deferred.doneUnsafe(opened, Exit.fail(squashed instanceof Error ? squashed : new Error(String(squashed))))
          finish(squashed)
        } else {
          finish()
        }
        return yield* Effect.never
      }),
  })

  const protocolLayer = RpcServer.layerProtocolSocketServer.pipe(
    Layer.provide(Layer.succeed(SocketServer.SocketServer, singleSocketServer)),
    Layer.provide(RpcSerialization.layerSchemaBinary({maxFrameSize: ENGINE_RPC_MAX_FRAME_BYTES})),
  )

  const serverLayer = RpcServer.layer(EngineRpcs, {disableFatalDefects: true}).pipe(
    Layer.provide(makeHandlersLayer(backend)),
    Layer.provide(protocolLayer),
  )

  const runtime = ManagedRuntime.make(serverLayer)
  let disposing: Promise<void> | null = null
  const close = () => {
    disposing ??= runtime
      .dispose()
      .catch(() => {})
      .finally(() => finish())
    return disposing
  }

  try {
    await runtime.runPromise(
      Deferred.await(opened).pipe(
        Effect.timeoutOption(`${openTimeoutMs} millis`),
        Effect.flatMap(option =>
          option._tag === 'Some'
            ? Effect.void
            : Effect.fail(new Error(`Timed out opening engine RPC WebSocket after ${openTimeoutMs} ms.`)),
        ),
      ),
    )
  } catch (error) {
    await close()
    throw error
  }

  // Tear down the server runtime automatically once the peer drops the connection.
  void closed.then(() => close())

  return {
    url: bootstrap.url,
    protocol: bootstrap.protocol,
    closed,
    close,
  }
}

/** Scoped Effect constructor around `startEngineTransport` for Effect-native callers and tests. */
export const makeEngineTransport = (
  options: EngineTransportOptions,
): Effect.Effect<EngineTransportHandle, Error, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => startEngineTransport(options),
      catch: error => (error instanceof Error ? error : new Error(String(error))),
    }),
    handle => Effect.promise(() => handle.close()),
  )
