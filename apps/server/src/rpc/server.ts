// Serves ExhRpcs at GET /v1/rpc on the daemon's HTTP server, as a WebSocket. Messages are JSON;
// a client that connects with ?serialization=binary speaks Effect's schema binary format instead.
import type {IncomingMessage, Server} from 'node:http'
import type {Duplex} from 'node:stream'
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer'
import * as NodeWS from '@effect/platform-node/NodeWS'
import {ExhRpcs, InternalError, NotFound} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as Layer from 'effect/Layer'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as RpcServer from 'effect/rpc/RpcServer'
import {authorizeUpgrade} from '../daemon/auth.ts'
import {refuseUpgrade} from '../daemon/refuse.ts'
import * as Activity from '../services/Activity.ts'
import * as DaemonLog from '../services/DaemonLog.ts'
import * as Handlers from './handlers.ts'

export const RPC_PATH = '/v1/rpc'

/** Requests carry command inputs, never files, so this matches the HTTP body limit. */
const MAX_MESSAGE_BYTES = 32 * 1024 * 1024

const urlOf = (path: string | undefined) => new URL(path ?? '/', 'http://127.0.0.1')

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

/** Accept RPC connections on `server` while the scope lasts. Every upgrade is authorized first; see daemon/auth.ts. */
export const serveRpc = Effect.fn('serveRpc')(function* (server: Server, token: string) {
  const activity = yield* Activity.Activity
  const log = yield* DaemonLog.DaemonLog
  const scope = yield* Effect.scope
  const sockets = new NodeWS.WebSocketServer({noServer: true, maxPayload: MAX_MESSAGE_BYTES})
  const app = yield* makeApp.pipe(Effect.provide(yield* Layer.build(Handlers.layer)))
  const upgrade = yield* NodeHttpServer.makeUpgradeHandler(Effect.succeed(sockets), Effect.interruptible(app), {scope})

  const accept = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    // The socket has no reader until the handshake, and an error without a listener ends the process.
    socket.on('error', () => {})
    const {pathname} = urlOf(request.url)
    if (pathname !== RPC_PATH)
      return refuseUpgrade(socket, new NotFound({resource: 'route', id: `UPGRADE ${pathname}`}))
    authorizeUpgrade(request, token).then(
      refused => {
        if (refused) return refuseUpgrade(socket, refused)
        activity.touch()
        upgrade(request, socket, head)
      },
      (error: unknown) => {
        log.line(`rpc upgrade failed: ${String(error)}`)
        refuseUpgrade(socket, new InternalError({operation: 'the credentials check'}))
      },
    )
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => server.on('upgrade', accept)),
    () => Effect.sync(() => server.off('upgrade', accept)),
  )
})
