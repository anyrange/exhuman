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
  EngineCrashed,
  EngineError,
  EngineFailure,
  EngineRpcs,
  NotFound,
  SessionBusy,
  Unauthorized,
  type CommandError,
  type EngineHello,
  type EngineTransportBootstrap,
} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import {RpcClientError} from 'effect/rpc/RpcClientError'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import * as Socket from 'effect/socket/Socket'
import {refuseUpgrade} from '../daemon/refuse.ts'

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

type TransportFailure = EngineTransportConnectTimeout | EngineTransportDisconnected | RpcClientError

const isTransportFailure = (error: unknown): error is TransportFailure =>
  error instanceof EngineTransportConnectTimeout ||
  error instanceof EngineTransportDisconnected ||
  error instanceof RpcClientError

/** Whether the engine itself answered with this error, rather than never getting to answer. */
export const isEngineError = Schema.is(EngineError)

const REASON_LIMIT = 1900

/** What a failed call to the page of `session` means to whoever sent the command. */
export const engineCallError = (session: string, error: unknown): CommandError => {
  if (isEngineError(error))
    return error._tag === 'EngineBusy' ? new SessionBusy({session, queued: 0, hint: error.message}) : error
  if (isTransportFailure(error) && error._tag !== 'EngineTransportConnectTimeout')
    return new EngineCrashed({
      session,
      reason:
        ('reason' in error && typeof error.reason === 'string' ? error.reason : error.message) ||
        'The connection closed.',
      hint: `Run \`exh session.open ${session}\` to reopen it from its last journaled state.`,
    })
  const reason = error instanceof Error ? error.message : String(error)
  return new EngineFailure({stage: 'command', reason: reason.slice(0, REASON_LIMIT)})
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

    const validateUpgrade = (req: IncomingMessage): PendingTicket | Unauthorized | NotFound => {
      const host = req.headers.host ?? ''
      if (!LOOPBACK_HOST.test(host)) {
        return new Unauthorized({reason: 'host'})
      }
      const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (parsed.pathname !== ENGINE_RPC_PATH) {
        return new NotFound({resource: 'route', id: `UPGRADE ${parsed.pathname}`})
      }
      if (parsed.searchParams.has('token')) {
        return new Unauthorized({reason: 'token', hint: 'Never pass credentials in the WebSocket URL.'})
      }
      const origin = req.headers.origin
      if (origin !== undefined) {
        if (!allowedOrigins.has(origin)) {
          return new Unauthorized({reason: 'origin', origin})
        }
      } else if (requireOrigin) {
        return new Unauthorized({reason: 'origin', hint: 'Engine RPC connections need an Origin header.'})
      }
      const protocols = parseProtocols(req.headers['sec-websocket-protocol'])
      const token = extractAuthToken(protocols)
      if (token === null) {
        return new Unauthorized({reason: 'token', hint: 'The ticket goes into the WebSocket subprotocol.'})
      }
      const ticket = consumeTicket(token)
      if (ticket === null || ticket.cancelled) {
        return new Unauthorized({reason: 'token', hint: 'Each engine RPC ticket works once.'})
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
              if (validated instanceof Unauthorized || validated instanceof NotFound) {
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
