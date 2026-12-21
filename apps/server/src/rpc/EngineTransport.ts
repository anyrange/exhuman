// Loopback-only authenticated WebSocket server for daemon <-> page EngineRpcs (P3).
// Each session receives a single-use cryptographic ticket passed via Playwright init script
// (never in URLs) and presented in Sec-WebSocket-Protocol during the upgrade handshake.
import {randomBytes, timingSafeEqual} from 'node:crypto'
import {createServer, type IncomingMessage, type Server} from 'node:http'
import type {AddressInfo} from 'node:net'
import type {Duplex} from 'node:stream'
import * as NodeWS from '@effect/platform-node/NodeWS'
import {
  ENGINE_PROTOCOL,
  ENGINE_RPC_AUTH_PREFIX,
  ENGINE_RPC_MAX_FRAME_BYTES,
  ENGINE_RPC_PATH,
  ENGINE_RPC_SUBPROTOCOL,
  EngineRpcs,
  type EngineError,
  type EngineHello,
  type EngineTransportBootstrap,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as RpcClient from 'effect/rpc/RpcClient'
import {RpcClientError} from 'effect/rpc/RpcClientError'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import * as Socket from 'effect/socket/Socket'
import {ExhError, HTTP_STATUS} from '../errors.ts'

export type EngineRpcClient = RpcClient.FromGroup<typeof EngineRpcs, RpcClientError>

export class EngineTransportStartError extends Schema.TaggedError<EngineTransportStartError>()(
  'EngineTransportStartError',
  {
    cause: Schema.Defect(),
  },
) {
  override get message() {
    return 'Cannot start the local engine RPC transport server.'
  }
}

export class EngineTransportConnectTimeout extends Schema.TaggedError<EngineTransportConnectTimeout>()(
  'EngineTransportConnectTimeout',
  {
    session: Schema.String,
    timeoutMs: Schema.Int,
  },
) {
  override get message() {
    return `Engine page for session "${this.session}" did not connect over RPC within ${this.timeoutMs} ms.`
  }
}

export class EngineTransportDisconnected extends Schema.TaggedError<EngineTransportDisconnected>()(
  'EngineTransportDisconnected',
  {
    session: Schema.String,
    reason: Schema.String,
  },
) {
  override get message() {
    return `Engine RPC connection for session "${this.session}" closed: ${this.reason}`
  }
}

export interface EngineTransportConfig {
  readonly log?: (line: string) => void
  readonly allowedOrigins?: ReadonlyArray<string>
  /** Require an Origin header matching an allowed origin (default true). */
  readonly requireOrigin?: boolean
  readonly pingInterval?: Duration.Input
  readonly pingTimeout?: Duration.Input
}

export interface RegisterOptions {
  readonly onDisconnect?: (reason: string) => void
}

export interface EngineRpcConnection {
  readonly session: string
  readonly hello: EngineHello
  readonly client: EngineRpcClient
  readonly isClosed: () => boolean
  readonly close: Effect.Effect<void>
}

export interface PendingEngineConnection {
  readonly session: string
  readonly bootstrap: EngineTransportBootstrap
  readonly awaitConnected: (
    timeoutMs?: number,
  ) => Effect.Effect<
    EngineRpcConnection,
    EngineTransportConnectTimeout | EngineTransportDisconnected | EngineError | RpcClientError
  >
  readonly cancel: Effect.Effect<void>
}

export class EngineTransport extends Context.Service<
  EngineTransport,
  {
    readonly port: number
    readonly url: string
    readonly allowOrigin: (origin: string) => void
    readonly register: (session: string, options?: RegisterOptions) => Effect.Effect<PendingEngineConnection>
    readonly activeCount: Effect.Effect<number>
    readonly pendingCount: Effect.Effect<number>
  }
>()('exh/EngineTransport') {}

interface PendingTicket {
  readonly session: string
  readonly tokenBuffer: Buffer
  readonly socketDeferred: Deferred.Deferred<NodeWS.WebSocket, EngineTransportDisconnected>
  deliveredSocket: NodeWS.WebSocket | null
  cancelled: boolean
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/

function refuseUpgrade(socket: Duplex, error: ExhError): void {
  const status = HTTP_STATUS[error.code]
  const body = JSON.stringify({error: error.toJSON()})
  socket.end(
    [
      `HTTP/1.1 ${status} ${error.code}`,
      'Content-Type: application/json',
      `Content-Length: ${Buffer.byteLength(body)}`,
      'Cache-Control: no-store',
      'Connection: close',
      '',
      body,
    ].join('\r\n'),
    () => socket.destroy(),
  )
}

function parseProtocols(header: string | string[] | undefined): ReadonlyArray<string> {
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '')
  return raw
    .split(',')
    .map(part => part.trim())
    .filter(part => part.length > 0)
}

function extractAuthToken(protocols: ReadonlyArray<string>): string | null {
  if (!protocols.includes(ENGINE_RPC_SUBPROTOCOL)) return null
  const authEntries = protocols.filter(p => p.startsWith(ENGINE_RPC_AUTH_PREFIX))
  if (authEntries.length !== 1) return null
  const first = authEntries[0]
  if (first === undefined) return null
  const token = first.slice(ENGINE_RPC_AUTH_PREFIX.length)
  return token.length >= 32 ? token : null
}

function constantTimeEquals(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b)
}

function isEngineError(error: unknown): error is EngineError {
  if (typeof error !== 'object' || error === null || !('_tag' in error)) return false
  const tag = (error as {_tag: unknown})._tag
  return (
    tag === 'InvalidInput' ||
    tag === 'FeatureUnavailable' ||
    tag === 'SetupRequired' ||
    tag === 'EngineFailure' ||
    tag === 'EngineBusy'
  )
}

/** Map a typed EngineRpcs or transport failure onto the daemon's ExhError API codes. */
export function mapEngineRpcError(sessionName: string, error: unknown): ExhError {
  if (error instanceof ExhError) return error
  if (isEngineError(error)) {
    const hint = 'hint' in error ? error.hint : undefined
    switch (error._tag) {
      case 'InvalidInput':
        return new ExhError('invalid_input', error.message, hint)
      case 'FeatureUnavailable':
        return new ExhError('unavailable', error.message, hint)
      case 'SetupRequired':
        return new ExhError('setup_required', error.message, hint, undefined, {
          kind: 'setup',
          reason: error.reason ?? error.message,
        })
      case 'EngineBusy':
        return new ExhError('session_busy', error.message, hint)
      case 'EngineFailure':
        return new ExhError('engine_error', error.message, hint)
    }
  }
  if (error instanceof EngineTransportConnectTimeout) {
    return new ExhError('engine_error', error.message)
  }
  if (error instanceof EngineTransportDisconnected) {
    return new ExhError(
      'page_crashed',
      `Session "${sessionName}" lost its editor page: ${error.reason}`,
      `Run \`exh session.open ${sessionName}\` to reopen it from its last journaled state.`,
      undefined,
      {kind: 'crash', session: sessionName, reason: error.reason},
    )
  }
  if (error instanceof RpcClientError) {
    const reason = error.message || 'Engine RPC socket closed.'
    return new ExhError(
      'page_crashed',
      `Session "${sessionName}" lost its editor page: ${reason}`,
      `Run \`exh session.open ${sessionName}\` to reopen it from its last journaled state.`,
      undefined,
      {kind: 'crash', session: sessionName, reason},
    )
  }
  const message = error instanceof Error ? error.message : String(error)
  return new ExhError('engine_error', message)
}

const make = (config: EngineTransportConfig = {}) =>
  Effect.gen(function* () {
    const serverScope = yield* Effect.scope
    const log = config.log ?? (() => {})
    const requireOrigin = config.requireOrigin ?? true
    const allowedOrigins = new Set<string>(config.allowedOrigins ?? [])
    const pingInterval = config.pingInterval ?? '15 seconds'
    const pingTimeout = config.pingTimeout ?? '60 seconds'

    const pending = new Set<PendingTicket>()
    const active = new Map<NodeWS.WebSocket, Scope.Closeable>()

    const wss = new NodeWS.WebSocketServer({
      noServer: true,
      maxPayload: ENGINE_RPC_MAX_FRAME_BYTES,
      handleProtocols: protocols => (protocols.has(ENGINE_RPC_SUBPROTOCOL) ? ENGINE_RPC_SUBPROTOCOL : false),
    })

    const consumeTicket = (givenToken: string): PendingTicket | null => {
      const givenBuffer = Buffer.from(givenToken, 'utf8')
      let matched: PendingTicket | null = null
      for (const entry of pending) {
        if (constantTimeEquals(entry.tokenBuffer, givenBuffer)) {
          matched = entry
        }
      }
      if (matched !== null) {
        pending.delete(matched)
      }
      return matched
    }

    const validateUpgrade = (req: IncomingMessage): PendingTicket | ExhError => {
      const host = req.headers.host ?? ''
      if (!LOOPBACK_HOST.test(host)) {
        return new ExhError('unauthorized', 'Loopback host required.')
      }
      const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (parsed.pathname !== ENGINE_RPC_PATH) {
        return new ExhError('not_found', `No route UPGRADE ${parsed.pathname}.`)
      }
      if (parsed.searchParams.has('token')) {
        return new ExhError('unauthorized', 'Never pass credentials in the WebSocket URL.')
      }
      const origin = req.headers.origin
      if (origin !== undefined) {
        if (!allowedOrigins.has(origin)) {
          return new ExhError('unauthorized', `Origin ${origin} is not allowed.`)
        }
      } else if (requireOrigin) {
        return new ExhError('unauthorized', 'Origin header required for engine RPC connections.')
      }
      const protocols = parseProtocols(req.headers['sec-websocket-protocol'])
      const token = extractAuthToken(protocols)
      if (token === null) {
        return new ExhError('unauthorized', 'Missing or invalid engine RPC subprotocol credentials.')
      }
      const ticket = consumeTicket(token)
      if (ticket === null || ticket.cancelled) {
        return new ExhError('unauthorized', 'Invalid or already-used engine RPC ticket.')
      }
      return ticket
    }

    const httpServer: Server = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () =>
          new Promise<Server>((resolve, reject) => {
            const server = createServer((_req, res) => {
              res.writeHead(404, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
              res.end(JSON.stringify({error: {code: 'not_found', message: 'WebSocket upgrade required.'}}))
            })
            server.on('upgrade', (req, socket: Duplex, head: Buffer) => {
              socket.on('error', () => {})
              const validated = validateUpgrade(req)
              if (validated instanceof ExhError) {
                refuseUpgrade(socket, validated)
                return
              }
              wss.handleUpgrade(req, socket, head, ws => {
                if (validated.cancelled) {
                  ws.close(1008, 'Session registration cancelled')
                  return
                }
                validated.deliveredSocket = ws
                Deferred.doneUnsafe(validated.socketDeferred, Exit.succeed(ws))
              })
            })
            server.once('error', reject)
            server.listen(0, '127.0.0.1', () => {
              server.off('error', reject)
              resolve(server)
            })
          }),
        catch: cause => new EngineTransportStartError({cause}),
      }),
      server =>
        Effect.gen(function* () {
          for (const ticket of Array.from(pending)) {
            ticket.cancelled = true
            pending.delete(ticket)
            Deferred.doneUnsafe(
              ticket.socketDeferred,
              Exit.fail(new EngineTransportDisconnected({session: ticket.session, reason: 'Transport shutting down.'})),
            )
          }
          for (const [ws, connScope] of Array.from(active.entries())) {
            active.delete(ws)
            yield* Scope.close(connScope, Exit.void).pipe(Effect.ignore)
            try {
              ws.close(1001, 'Daemon shutting down')
            } catch {
              ws.terminate()
            }
          }
          yield* Effect.promise(
            () =>
              new Promise<void>(resolve => {
                wss.close(() => {
                  server.closeAllConnections()
                  server.close(() => resolve())
                })
              }),
          )
        }),
    )

    const address = httpServer.address() as AddressInfo
    const port = address.port
    const url = `ws://127.0.0.1:${port}${ENGINE_RPC_PATH}`

    const allowOrigin = (origin: string) => {
      allowedOrigins.add(origin)
    }

    const register = Effect.fn('EngineTransport.register')(function* (session: string, options: RegisterOptions = {}) {
      const token = randomBytes(32).toString('hex')
      const socketDeferred = yield* Deferred.make<NodeWS.WebSocket, EngineTransportDisconnected>()
      const ticket: PendingTicket = {
        session,
        tokenBuffer: Buffer.from(token, 'utf8'),
        socketDeferred,
        deliveredSocket: null,
        cancelled: false,
      }
      pending.add(ticket)

      const cancel = Effect.sync(() => {
        ticket.cancelled = true
        pending.delete(ticket)
        Deferred.doneUnsafe(
          socketDeferred,
          Exit.fail(new EngineTransportDisconnected({session, reason: 'Session open cancelled.'})),
        )
        // If a socket arrived just before cancel, close it promptly.
        if (ticket.deliveredSocket !== null && !active.has(ticket.deliveredSocket)) {
          const late = ticket.deliveredSocket
          ticket.deliveredSocket = null
          try {
            late.close(1008, 'Session open cancelled')
          } catch {
            late.terminate()
          }
        }
      })

      const awaitConnected = Effect.fn('EngineTransport.awaitConnected')(function* (timeoutMs = 30_000) {
        const wsOption = yield* Deferred.await(socketDeferred).pipe(Effect.timeoutOption(`${timeoutMs} millis`))
        if (wsOption._tag === 'None') {
          yield* cancel
          return yield* Effect.fail(new EngineTransportConnectTimeout({session, timeoutMs}))
        }
        const ws = wsOption.value
        const connScope = yield* Scope.fork(serverScope)
        active.set(ws, connScope)

        let closed = false
        let closingByUs = false
        const markDisconnected = (reason: string) => {
          if (closed) return
          closed = true
          active.delete(ws)
          if (!closingByUs) {
            options.onDisconnect?.(reason)
          }
        }

        const onWsClose = (code: number, rawReason: Buffer) => {
          const text = rawReason.toString('utf8')
          const detail = text ? `${text} (code ${code})` : `WebSocket closed (code ${code})`
          markDisconnected(detail)
        }
        ws.once('close', onWsClose)

        yield* Scope.addFinalizer(
          connScope,
          Effect.sync(() => {
            closingByUs = true
            ws.off('close', onWsClose)
            active.delete(ws)
            closed = true
            if (ws.readyState === NodeWS.WebSocket.OPEN || ws.readyState === NodeWS.WebSocket.CONNECTING) {
              try {
                ws.close(1000, 'Session closed')
              } catch {
                ws.terminate()
              }
            }
          }),
        )

        const socketLayer = Layer.effect(
          Socket.Socket,
          Socket.fromWebSocket(Effect.succeed(ws as unknown as Socket.WebSocketLike), {disableReconnects: true}),
        )
        const hooksLayer = Layer.succeed(RpcClient.ConnectionHooks, {
          onConnect: Effect.void,
          onDisconnect: Effect.sync(() => {
            markDisconnected('Engine RPC socket disconnected.')
          }),
        })
        const protocolLayer = RpcClient.layerProtocolSocket({
          retryTransientErrors: false,
          retryPolicy: Schedule.recurs(0),
          pingInterval,
          pingTimeout,
        }).pipe(
          Layer.provide(socketLayer),
          Layer.provide(hooksLayer),
          Layer.provide(RpcSerialization.layerSchemaBinary({maxFrameSize: ENGINE_RPC_MAX_FRAME_BYTES})),
        )

        const client = yield* Effect.gen(function* () {
          const protocolContext = yield* Layer.build(protocolLayer)
          return yield* RpcClient.make(EngineRpcs).pipe(Effect.provide(protocolContext))
        }).pipe(Scope.provide(connScope))

        const helloExit = yield* Effect.exit(client['Engine.Hello']({protocol: ENGINE_PROTOCOL}))
        if (Exit.isFailure(helloExit)) {
          yield* Scope.close(connScope, Exit.void).pipe(Effect.ignore)
          return yield* Effect.failCause(helloExit.cause)
        }

        log(`[${session}] engine RPC connected (${helloExit.value.renderer})`)

        const close = Effect.gen(function* () {
          closingByUs = true
          closed = true
          yield* Scope.close(connScope, Exit.void)
        })

        return {
          session,
          hello: helloExit.value,
          client,
          isClosed: () => closed,
          close,
        } satisfies EngineRpcConnection
      })

      return {
        session,
        bootstrap: {url, token, protocol: ENGINE_PROTOCOL},
        awaitConnected,
        cancel,
      } satisfies PendingEngineConnection
    })

    return EngineTransport.of({
      port,
      url,
      allowOrigin,
      register,
      activeCount: Effect.sync(() => active.size),
      pendingCount: Effect.sync(() => pending.size),
    })
  })

export const layer = (config?: EngineTransportConfig) => Layer.effect(EngineTransport, make(config))

export interface EngineRpcConnectionHandle {
  readonly session: string
  readonly hello: EngineHello
  readonly isClosed: () => boolean
  readonly call: <A, E>(fn: (client: EngineRpcClient) => Effect.Effect<A, E>) => Promise<A>
  readonly close: () => Promise<void>
}

export interface PendingEngineConnectionHandle {
  readonly session: string
  readonly bootstrap: EngineTransportBootstrap
  readonly awaitConnected: (timeoutMs?: number) => Promise<EngineRpcConnectionHandle>
  readonly cancel: () => Promise<void>
}

/**
 * Promise-boundary wrapper owned by EngineHost so the Promise-based daemon classes
 * can drive the Effect EngineTransport service without calling runPromise in business logic.
 */
export class EngineTransportHost {
  private runtime: ManagedRuntime.ManagedRuntime<EngineTransport, EngineTransportStartError> | null = null
  private service: EngineTransport['Service'] | null = null
  private readonly config: EngineTransportConfig

  constructor(config: EngineTransportConfig = {}) {
    this.config = config
  }

  async start(): Promise<{readonly port: number; readonly url: string}> {
    if (this.service) return {port: this.service.port, url: this.service.url}
    const runtime = ManagedRuntime.make(layer(this.config))
    try {
      const service = await runtime.runPromise(
        Effect.gen(function* () {
          return yield* EngineTransport
        }),
      )
      this.runtime = runtime
      this.service = service
      return {port: service.port, url: service.url}
    } catch (error) {
      await runtime.dispose().catch(() => {})
      throw error
    }
  }

  allowOrigin(origin: string): void {
    this.service?.allowOrigin(origin)
  }

  async register(session: string, options?: RegisterOptions): Promise<PendingEngineConnectionHandle> {
    await this.start()
    const runtime = this.runtime!
    const service = this.service!
    const pending = await runtime.runPromise(service.register(session, options))
    return {
      session: pending.session,
      bootstrap: pending.bootstrap,
      cancel: () => runtime.runPromise(pending.cancel),
      awaitConnected: async (timeoutMs = 30_000) => {
        const exit = await runtime.runPromiseExit(pending.awaitConnected(timeoutMs))
        if (Exit.isFailure(exit)) {
          throw mapEngineRpcError(session, Cause.squash(exit.cause))
        }
        const conn = exit.value
        return {
          session: conn.session,
          hello: conn.hello,
          isClosed: conn.isClosed,
          call: async <A, E>(fn: (client: EngineRpcClient) => Effect.Effect<A, E>): Promise<A> => {
            const callExit = await runtime.runPromiseExit(fn(conn.client))
            if (Exit.isFailure(callExit)) {
              if (Cause.hasInterruptsOnly(callExit.cause)) {
                throw mapEngineRpcError(
                  session,
                  new EngineTransportDisconnected({session, reason: 'Engine RPC call interrupted by disconnect.'}),
                )
              }
              throw mapEngineRpcError(session, Cause.squash(callExit.cause))
            }
            return callExit.value
          },
          close: () => runtime.runPromise(conn.close),
        }
      },
    }
  }

  async counts(): Promise<{readonly active: number; readonly pending: number}> {
    if (!this.runtime || !this.service) return {active: 0, pending: 0}
    const [active, pending] = await this.runtime.runPromise(
      Effect.all([this.service.activeCount, this.service.pendingCount]),
    )
    return {active, pending}
  }

  async stop(): Promise<void> {
    const runtime = this.runtime
    this.runtime = null
    this.service = null
    if (runtime) await runtime.dispose().catch(() => {})
  }
}
