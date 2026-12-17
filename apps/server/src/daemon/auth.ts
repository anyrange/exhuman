// Who may talk to the daemon. The HTTP routes and the RPC WebSocket ask the same questions here:
// is the Host loopback, is the Origin allowed, and does the caller hold the token or the web UI's
// cookie. See API.md#security.
import {timingSafeEqual} from 'node:crypto'
import type {IncomingMessage} from 'node:http'
import {ExhError} from '../errors.ts'
import {cookieAuthorized} from './ui.ts'

export function allowedOrigins(): string[] {
  return (process.env.EXH_ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
}

/** DNS-rebinding guard: only loopback Host headers, and browsers only from allowed origins. */
export function checkHostAndOrigin(req: IncomingMessage): ExhError | null {
  const host = req.headers.host ?? ''
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host))
    return new ExhError('unauthorized', 'Loopback host required.')
  const origin = req.headers.origin
  if (origin && origin !== `http://${host}` && !allowedOrigins().includes(origin))
    return new ExhError(
      'unauthorized',
      `Origin ${origin} is not allowed.`,
      'Use the built-in UI (`exh ui`), or set EXH_ALLOWED_ORIGINS for another web client.',
    )
  return null
}

const missingToken = () =>
  new ExhError(
    'unauthorized',
    'Missing or wrong daemon token.',
    'Read the token from ~/.exhuman/daemon.json, or open the web UI with `exh ui`.',
  )

const sameToken = (token: string, given: string) => {
  const want = Buffer.from(token)
  const got = Buffer.from(given)
  return want.length === got.length && timingSafeEqual(got, want)
}

const bearer = (req: IncomingMessage) => req.headers.authorization?.replace(/^Bearer\s+/i, '')

/** How an HTTP request proved itself, or the error to answer with. EventSource and <img> may pass ?token=. */
export async function authorize(req: IncomingMessage, url: URL, token: string): Promise<'token' | 'cookie' | ExhError> {
  if (sameToken(token, bearer(req) ?? url.searchParams.get('token') ?? '')) return 'token'
  if (await cookieAuthorized(req, req.socket.localPort ?? 0)) return 'cookie'
  return missingToken()
}

/**
 * The same checks for a WebSocket upgrade, but stricter where a socket differs from a request:
 * - No ?token=. A URL ends up in logs and history; every client that has the token can send a header.
 * - A cookie needs an Origin that is the daemon's own. Browsers always send one on an upgrade, and
 *   the same-origin policy does not cover WebSockets, so this is what stops another local page.
 */
export async function authorizeUpgrade(req: IncomingMessage, token: string): Promise<ExhError | null> {
  const refused = checkHostAndOrigin(req)
  if (refused) return refused
  if (sameToken(token, bearer(req) ?? '')) return null
  const own = req.headers.origin === `http://${req.headers.host}`
  if (own && (await cookieAuthorized(req, req.socket.localPort ?? 0))) return null
  return missingToken()
}
