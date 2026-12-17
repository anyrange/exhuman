// Serves ExhRpcs at GET /v1/rpc on the daemon's HTTP server, as a WebSocket. Messages are JSON;
// a client that connects with ?serialization=binary speaks Effect's schema binary format instead.
import type {Server} from 'node:http'
import type {Duplex} from 'node:stream'
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer'
import * as NodeWS from '@effect/platform-node/NodeWS'
import {ExhRpcs} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as Layer from 'effect/Layer'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import * as Scope from 'effect/Scope'
import {authorizeUpgrade} from '../daemon/auth.ts'
import type {Manager} from '../daemon/manager.ts'
import {ExhError, HTTP_STATUS} from '../errors.ts'
import * as DaemonHost from './DaemonHost.ts'
import * as Handlers from './handlers.ts'

export const RPC_PATH = '/v1/rpc'

/** Requests carry command inputs, never files, so this matches the HTTP body limit. */
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024

const urlOf = (path: string | undefined) => new URL(path ?? '/', 'http://127.0.0.1')

/** Answer an upgrade request with an ordinary HTTP error and hang up. */
const refuse = (socket: Duplex, error: ExhError) => {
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

/** One RPC server per message format, sharing the same handlers. */
const makeApp = Effect.gen(function* () {
  // A defect in one handler is that request's problem, not the connection's.
  const server = RpcServer.toHttpEffectWebsocket(ExhRpcs, {disableFatalDefects: true})
  const json = yield* server.pipe(Effect.provide(RpcSerialization.layerJson))
  const binary = yield* server.pipe(Effect.provide(RpcSerialization.layerSchemaBinary()))
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const wanted = urlOf(request.url).searchParams.get('serialization')
    return yield* wanted === 'binary' ? binary : json
  })
})

/** Accept RPC connections on `server`. Every upgrade is authorized first; see daemon/auth.ts. */
export async function serveRpc(server: Server, manager: Manager, token: string): Promise<{close: () => Promise<void>}> {
  const scope = Scope.makeUnsafe()
  const sockets = new NodeWS.WebSocketServer({noServer: true, maxPayload: MAX_MESSAGE_BYTES})
  const upgrade = await Effect.runPromise(
    Effect.gen(function* () {
      const context = yield* Layer.build(Handlers.layer.pipe(Layer.provide(DaemonHost.layer(manager))))
      const app = yield* makeApp.pipe(Effect.provide(context))
      return yield* NodeHttpServer.makeUpgradeHandler(Effect.succeed(sockets), Effect.interruptible(app), {scope})
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  )

  server.on('upgrade', (request, socket: Duplex, head: Buffer) => {
    // The socket has no reader until the handshake, and an error without a listener ends the process.
    socket.on('error', () => {})
    const {pathname} = urlOf(request.url)
    if (pathname !== RPC_PATH) return refuse(socket, new ExhError('not_found', `No route UPGRADE ${pathname}.`))
    authorizeUpgrade(request, token).then(
      refused => {
        if (refused) return refuse(socket, refused)
        manager.lastActivity = Date.now()
        upgrade(request, socket, head)
      },
      (error: unknown) => {
        manager.log(`rpc upgrade failed: ${String(error)}`)
        refuse(socket, new ExhError('internal', 'Could not check the credentials.'))
      },
    )
  })
  return {close: () => Effect.runPromise(Scope.close(scope, Exit.void))}
}
