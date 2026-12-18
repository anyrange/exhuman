// An ExhRpcs client for tests, over a WebSocket that can carry any headers (a browser's cookie and
// Origin, or a bearer token).
import * as NodeWS from '@effect/platform-node/NodeWS'
import {ExhRpcs} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as RpcSerialization from 'effect/rpc/RpcSerialization'
import * as Socket from 'effect/socket/Socket'

export interface Connection {
  readonly port: number
  readonly headers: Record<string, string>
  readonly serialization?: 'json' | 'binary'
}

const protocol = ({port, headers, serialization = 'json'}: Connection) =>
  RpcClient.layerProtocolSocket().pipe(
    Layer.provide(
      Socket.layerWebSocket(
        `ws://127.0.0.1:${port}/v1/rpc${serialization === 'binary' ? '?serialization=binary' : ''}`,
      ),
    ),
    Layer.provide(
      Layer.succeed(
        Socket.WebSocketConstructor,
        // ws implements the DOM interface Effect uses; only the two type declarations differ.
        url => new NodeWS.WebSocket(url, {headers}) as unknown as globalThis.WebSocket,
      ),
    ),
    Layer.provide(serialization === 'binary' ? RpcSerialization.layerSchemaBinary() : RpcSerialization.layerJson),
  )

const makeClient = RpcClient.make(ExhRpcs)
export type Client = Effect.Success<typeof makeClient>

/** Connect, run `use`, disconnect. */
export const withClient = <A, E>(connection: Connection, use: (client: Client) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.scoped(Effect.flatMap(makeClient, use)).pipe(
      Effect.provide(protocol(connection)),
      Effect.timeout('9 minutes'),
    ),
  )

/** Try the WebSocket handshake only: 'open', or the HTTP status and body of the refusal. */
export const handshake = (port: number, headers: Record<string, string>, path = '/v1/rpc') =>
  new Promise<{status: number; body: string}>((resolve, reject) => {
    const socket = new NodeWS.WebSocket(`ws://127.0.0.1:${port}${path}`, {headers})
    socket.on('open', () => {
      socket.close()
      resolve({status: 101, body: ''})
    })
    socket.on('unexpected-response', (_request, response) => {
      let body = ''
      response.on('data', chunk => (body += String(chunk)))
      response.on('end', () => resolve({status: response.statusCode ?? 0, body}))
    })
    socket.on('error', reject)
  })
