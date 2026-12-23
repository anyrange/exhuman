// The rules of every route that answers with character data.
import type {IncomingMessage, ServerResponse} from 'node:http'
import type {TLSSocket} from 'node:tls'

export type Handler = (req: IncomingMessage, res: ServerResponse, next: () => unknown) => unknown

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** Whether a request comes from this computer, names this server and was not made by another site's page. */
export function isLocalRequest(req: IncomingMessage): boolean {
  const {host = '', origin} = req.headers
  const own = ((req.socket as Partial<TLSSocket>).encrypted ? 'https://' : 'http://') + host
  const site = req.headers['sec-fetch-site']
  return (
    loopback.has(req.socket.remoteAddress ?? '') &&
    /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) &&
    (origin === undefined || origin === own) &&
    (!site || site === 'same-origin')
  )
}

/** Nothing here may be cached by a proxy or read by another origin. */
export function privateHeaders(res: ServerResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}
