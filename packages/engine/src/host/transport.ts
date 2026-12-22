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
  type Camera,
  type Crop,
  type EditorState,
  type EncodedImage,
  type EngineError,
  type EngineExportFormat,
  type EngineHello,
  type EngineTransportBootstrap,
  type ExportedFile,
  type Preset,
  type ProjectFile,
  type RenderRequest,
  type RenderedImage,
  type SheetRequest,
  type Side,
  type TextureResolution,
  type Vec3,
  type Viewpoint,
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
import * as Scope from 'effect/Scope'
import * as Socket from 'effect/socket/Socket'
import * as SocketServer from 'effect/socket/SocketServer'

export interface EngineRpcBackend {
  readonly hello: () => Effect.Effect<EngineHello, EngineError>
  readonly idle: () => Effect.Effect<void, EngineError>
  readonly getDocument: () => Effect.Effect<{readonly state: EditorState}, EngineError>
  readonly restoreDocument: (state: EditorState) => Effect.Effect<void, EngineError>
  readonly resetDocument: (preset: Preset) => Effect.Effect<void, EngineError>
  readonly runCommand: (command: string, input: unknown) => Effect.Effect<{readonly output: unknown}, EngineError>
  readonly renderStill: (request: RenderRequest) => Effect.Effect<RenderedImage, EngineError>
  readonly renderSheet: (request: SheetRequest) => Effect.Effect<EncodedImage, EngineError>
  readonly exportFile: (
    format: EngineExportFormat,
    resolution?: typeof TextureResolution.Type,
  ) => Effect.Effect<ExportedFile, EngineError>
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

interface RenderBridgeResult {
  readonly width: number
  readonly height: number
  readonly base64: string
  readonly camera: {
    readonly position: readonly number[]
    readonly target: readonly number[]
    readonly crop: string
    readonly side: string
    readonly up?: readonly number[]
    readonly depth?: number
    readonly gate?: number
  }
}

interface SheetBridgeResult {
  readonly width: number
  readonly height: number
  readonly base64: string
}

interface ExportBridgeResult {
  readonly name: string
  readonly base64: string
  readonly notices?: ReadonlyArray<string>
}

export interface EnginePageWindow {
  readonly exh?: {
    readonly s?: {readonly rig?: unknown; readonly name?: unknown}
    readonly snapshot: (includeView?: boolean) => Record<string, unknown>
    readonly stage?: {
      readonly renderer?: {readonly getContext?: () => WebGL2RenderingContext | WebGLRenderingContext | null}
      readonly figure?: {readonly studio?: {readonly settling?: boolean}}
    }
  }
  readonly exhHost?: {
    readonly shellFree?: boolean
    readonly session?: {
      readonly idle: Effect.Effect<void>
      readonly snapshot: (options?: {readonly includeView?: boolean}) => Effect.Effect<Record<string, unknown>, unknown>
    }
    readonly runEffect?: <A, E>(effect: Effect.Effect<A, E, never>) => Promise<A>
  }
  readonly exhuman?: {
    readonly version?: number
    readonly idle: (timeout?: number) => Promise<void>
    readonly snapshot: () => Record<string, unknown>
    readonly restore: (state: Record<string, unknown>) => Promise<void>
    readonly replace: (state: Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown>
    readonly render: (options: Record<string, unknown>) => Promise<RenderBridgeResult>
    readonly sheet: (
      tiles: ReadonlyArray<{readonly label: string; readonly base64: string}>,
      options: {readonly columns: number; readonly tileWidth: number; readonly tileHeight: number},
    ) => Promise<SheetBridgeResult>
    readonly exportFile: (format: string, options?: {readonly resolution?: number}) => Promise<ExportBridgeResult>
    readonly fromBase64: (text: string) => Uint8Array<ArrayBuffer>
    readonly toBase64: (bytes: Uint8Array) => string
    readonly modules: {
      readonly bundle: (state: Record<string, unknown>) => Promise<Uint8Array>
      readonly readProject: (bytes: Uint8Array, library: unknown) => Promise<Record<string, unknown>>
      readonly engineFor: (key: string) => Promise<{readonly library: unknown}>
      readonly stateFor: (preset: string, engine: string, library: unknown) => Record<string, unknown>
    }
  }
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
    /^(Unknown |No garment|Region "|Give |Eye preset index|Invalid path|Apply a hairstyle)|must be within|takes a #hex color|cannot be set per zone|does not exist on|read-only diagnostic/.test(
      message,
    )
  ) {
    return new InvalidInput({
      reason: message,
      ...(command !== undefined ? {command} : {}),
      hint: 'Valid keys and ranges: `exh describe <command>`, `exh catalog.list <kind>`, `exh body.params`.',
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

function asVec3(values: readonly number[] | undefined, fallback: Vec3): Vec3 {
  if (!values || values.length < 3) return fallback
  const x = values[0]
  const y = values[1]
  const z = values[2]
  if (x === undefined || y === undefined || z === undefined) return fallback
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return fallback
  return [x, y, z]
}

const VALID_CROPS = new Set<Crop>([
  'full',
  'far',
  'head',
  'eyes',
  'mouth',
  'torso',
  'hips',
  'handPair',
  'hands',
  'legs',
  'feet',
])

const VALID_SIDES = new Set<Side>(['both', 'left', 'right'])

function normalizeViewpoint(camera: RenderBridgeResult['camera']): Viewpoint {
  const crop: Crop = VALID_CROPS.has(camera.crop as Crop) ? (camera.crop as Crop) : 'full'
  const side: Side = VALID_SIDES.has(camera.side as Side) ? (camera.side as Side) : 'both'
  const up = camera.up !== undefined ? asVec3(camera.up, [0, 1, 0]) : undefined
  const depth = typeof camera.depth === 'number' && Number.isFinite(camera.depth) ? camera.depth : undefined
  const gate = typeof camera.gate === 'number' && Number.isFinite(camera.gate) ? camera.gate : undefined
  return {
    position: asVec3(camera.position, [0, 1, 3]),
    target: asVec3(camera.target, [0, 1, 0]),
    crop,
    side,
    ...(up !== undefined ? {up} : {}),
    ...(depth !== undefined ? {depth} : {}),
    ...(gate !== undefined ? {gate} : {}),
  }
}

function projectFileName(rawName: unknown): string {
  const base = typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim() : 'character'
  const slug = base.replace(/[^\w.-]+/g, '-').toLowerCase() || 'character'
  return slug.endsWith('.exhuman') ? slug : `${slug}.exhuman`
}

function readRendererFromWindow(win: EnginePageWindow): {readonly renderer: string; readonly vendor: string} {
  const gl =
    win.exh?.stage?.renderer?.getContext?.() ??
    (typeof document !== 'undefined' ? document.createElement('canvas').getContext('webgl2') : null)
  if (!gl) return {renderer: 'WebGL2 unavailable', vendor: ''}
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    renderer: String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
    vendor: String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
  }
}

function toCameraOption(camera: Camera | undefined): Record<string, unknown> | undefined {
  if (!camera) return undefined
  return {
    position: [...camera.position],
    target: [...camera.target],
    ...(camera.up !== undefined ? {up: [...camera.up]} : {}),
  }
}

/** Build an `EngineRpcBackend` against the shell-free host globals (`window.exhHost` + `window.exhuman`). */
export function createWindowBackend(win: EnginePageWindow): EngineRpcBackend {
  const requireReady = () => {
    const api = win.exhuman
    const ctx = win.exh
    if (!api || !ctx) {
      return Effect.fail(
        new EngineFailure({
          reason: 'Engine host is not ready on this page.',
          stage: 'start',
        }),
      )
    }
    return Effect.succeed({api, ctx, host: win.exhHost})
  }

  const runBridge = <A>(stage: EngineFailure['stage'], fn: () => Promise<A>, command?: string) =>
    Effect.tryPromise({
      try: fn,
      catch: error => classifyEngineError(error, stage, command),
    })

  return {
    hello: () =>
      Effect.gen(function* () {
        const {api} = yield* requireReady()
        const {renderer, vendor} = readRendererFromWindow(win)
        return {
          protocol: ENGINE_PROTOCOL,
          renderer,
          vendor,
          ...(api.version !== undefined ? {version: String(api.version)} : {}),
        }
      }),

    idle: () =>
      Effect.gen(function* () {
        const {api, host} = yield* requireReady()
        yield* runBridge('command', async () => {
          if (host?.session && host.runEffect) {
            await host.runEffect(host.session.idle)
          }
          await api.idle()
        })
      }),

    getDocument: () =>
      Effect.gen(function* () {
        const {api, host} = yield* requireReady()
        const state = yield* runBridge('command', async () => {
          await api.idle()
          if (host?.session && host.runEffect) {
            return await host.runEffect(host.session.snapshot({includeView: false}))
          }
          return api.snapshot()
        })
        return {state: jsonSafeState(state)}
      }),

    restoreDocument: state =>
      Effect.gen(function* () {
        const {api} = yield* requireReady()
        yield* runBridge('restore', () => api.restore(jsonSafeState(state)))
      }),

    resetDocument: preset =>
      Effect.gen(function* () {
        const {api} = yield* requireReady()
        yield* runBridge(
          'command',
          async () => {
            await api.idle()
            const engine = await api.modules.engineFor('epic')
            const state = api.modules.stateFor(preset, 'epic', engine.library)
            await api.replace(state, {fit: true, keep: false})
          },
          'session.reset',
        )
      }),

    runCommand: (command, _input) =>
      Effect.fail(
        new FeatureUnavailable({
          feature: command,
          reason: `Command "${command}" is not yet migrated to the in-page EngineRpcs Command.Run handler.`,
          hint: 'Use the daemon command runner while remaining commands migrate in the next P3 milestone.',
        }),
      ),

    renderStill: request =>
      Effect.gen(function* () {
        const {api, ctx} = yield* requireReady()
        const cameraOption = toCameraOption(request.camera)
        const rendered = yield* runBridge(
          'render',
          () =>
            api.render({
              view: request.view,
              crop: request.crop,
              ...(cameraOption !== undefined ? {camera: cameraOption} : {}),
              width: request.width,
              height: request.height,
              transparent: request.transparent,
              ...(request.background !== undefined ? {background: request.background} : {}),
              format: request.format,
              ...(request.quality !== undefined ? {quality: request.quality} : {}),
              ...(request.settle !== undefined ? {settle: request.settle} : {}),
            }),
          'render',
        )
        const bytes = api.fromBase64(rendered.base64)
        const settling = Boolean(ctx.stage?.figure?.studio?.settling)
        return {
          image: {
            format: request.format,
            width: Math.round(rendered.width),
            height: Math.round(rendered.height),
            bytes,
          },
          camera: normalizeViewpoint(rendered.camera),
          settling,
        }
      }),

    renderSheet: request =>
      Effect.gen(function* () {
        const {api} = yield* requireReady()
        const tiles = request.tiles.map(tile => ({
          label: tile.label,
          base64: api.toBase64(tile.image.bytes),
        }))
        const sheet = yield* runBridge(
          'render',
          () =>
            api.sheet(tiles, {
              columns: request.columns,
              tileWidth: request.tileWidth,
              tileHeight: request.tileHeight,
            }),
          'render.sheet',
        )
        return {
          format: 'png',
          width: Math.round(sheet.width),
          height: Math.round(sheet.height),
          bytes: api.fromBase64(sheet.base64),
        }
      }),

    exportFile: (format, resolution) =>
      Effect.gen(function* () {
        const {api, ctx} = yield* requireReady()
        if (format === 'animation' && !ctx.s?.rig) {
          return yield* Effect.fail(
            new FeatureUnavailable({
              feature: 'export animation',
              reason: "Animation export needs a character rig, which is built in the editor's Pose → Rig step.",
              hint: 'Use export glb for a rigged model in the current pose.',
            }),
          )
        }
        const exported = yield* runBridge(
          'export',
          () => api.exportFile(format, resolution !== undefined ? {resolution} : {}),
          'export',
        )
        return {
          name: exported.name,
          bytes: api.fromBase64(exported.base64),
          notices: exported.notices ? [...exported.notices] : [],
        }
      }),

    saveProject: () =>
      Effect.gen(function* () {
        const {api, ctx} = yield* requireReady()
        return yield* runBridge(
          'project',
          async () => {
            await api.idle()
            const state = ctx.snapshot(true)
            const bytes = await api.modules.bundle(state)
            return {name: projectFileName(state.name), bytes}
          },
          'session.save',
        )
      }),

    openProject: bytes =>
      Effect.gen(function* () {
        const {api} = yield* requireReady()
        yield* runBridge(
          'project',
          async () => {
            await api.idle()
            const library = (await api.modules.engineFor('epic')).library
            const state = await api.modules.readProject(bytes, library)
            await api.replace(state, {newProject: true})
          },
          'session.open',
        )
      }),
  }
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
    'Command.Run': ({command, input}) => backend.runCommand(command, input),
    'Render.Still': request => backend.renderStill(request),
    'Render.Sheet': request => backend.renderSheet(request),
    'Export.File': ({format, resolution}) => backend.exportFile(format, resolution),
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
