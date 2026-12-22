import type {Duplex} from 'node:stream'
import {HTTP_STATUS, toErrorBody, type ExhError} from '@exhuman/contracts'

/** Answer a WebSocket upgrade with an ordinary HTTP error and hang up. */
export function refuseUpgrade(socket: Duplex, error: ExhError) {
  const body = JSON.stringify({error: toErrorBody(error)})
  socket.end(
    [
      `HTTP/1.1 ${HTTP_STATUS[error.code]} ${error.code}`,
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
