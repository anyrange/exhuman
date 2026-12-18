// The daemon serves the web UI (apps/web, built to apps/web/dist) at its own origin, and
// authenticates it with a cookie instead of the bearer token:
//
//   1. `exh ui` (which can read daemon.json) asks POST /v1/ui/code for a
//      one-time login code (single use, 120 s) and opens
//      http://127.0.0.1:5880/#login=<code>&session=<name>.
//   2. The fragment never reaches the server or its logs. The page exchanges
//      the code at POST /v1/ui/login for an HttpOnly, SameSite=Strict cookie
//      and removes the fragment from the address bar and history.
//   3. Cookie-authenticated requests must be same-origin (Sec-Fetch-Site /
//      Origin), so other local pages cannot ride on the cookie.
//
// Cookies are HMAC-signed with ~/.exhuman/ui-key, so an open UI keeps working
// across daemon restarts on the same port.
import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {readFile, stat, writeFile} from 'node:fs/promises'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {extname, join, normalize, sep} from 'node:path'
import {paths, webDist} from '../paths.ts'

const CODE_TTL_MS = 120_000
const COOKIE_DAYS = 30
const codes = new Map<string, number>()
let key: Buffer | null = null

async function signingKey(): Promise<Buffer> {
  if (key) return key
  const file = paths().uiKey
  const stored = await readFile(file, 'utf8').catch(() => '')
  if (/^[0-9a-f]{64}$/.test(stored.trim())) key = Buffer.from(stored.trim(), 'hex')
  else {
    key = randomBytes(32)
    await writeFile(file, key.toString('hex'), {mode: 0o600})
  }
  return key
}

export function cookieName(port: number) {
  // Browsers share cookies across ports of one host; keep daemons apart.
  return `exh_ui_${port}`
}

export function issueCode(): {code: string; expiresAt: string} {
  const now = Date.now()
  for (const [code, expires] of codes) if (expires < now) codes.delete(code)
  const code = randomBytes(18).toString('base64url')
  codes.set(code, now + CODE_TTL_MS)
  return {code, expiresAt: new Date(now + CODE_TTL_MS).toISOString()}
}

/** Single use: a valid code is consumed. */
export function redeemCode(code: unknown): boolean {
  if (typeof code !== 'string') return false
  const expires = codes.get(code)
  codes.delete(code)
  return !!expires && expires >= Date.now()
}

const sign = (k: Buffer, payload: string) => createHmac('sha256', k).update(payload).digest('base64url')

export async function sessionCookie(port: number): Promise<string> {
  const payload = `${randomBytes(12).toString('base64url')}.${Date.now() + COOKIE_DAYS * 864e5}`
  const value = `${payload}.${sign(await signingKey(), `${port}.${payload}`)}`
  return `${cookieName(port)}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_DAYS * 86400}`
}

function readCookie(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return null
}

/** True when the request is same-origin (as far as the browser tells us). */
export function sameOrigin(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site']
  if (site) return site === 'same-origin'
  const origin = req.headers.origin
  return !origin || origin === `http://${req.headers.host}`
}

export async function cookieAuthorized(req: IncomingMessage, port: number): Promise<boolean> {
  const value = readCookie(req, cookieName(port))
  if (!value || !sameOrigin(req)) return false
  const [id, expires, mac] = value.split('.')
  if (!id || !expires || !mac || Number(expires) < Date.now()) return false
  const want = Buffer.from(sign(await signingKey(), `${port}.${id}.${expires}`))
  const got = Buffer.from(mac)
  return want.length === got.length && timingSafeEqual(want, got)
}

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
}

const CSP =
  "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

const notBuilt = () =>
  '<!doctype html><meta charset="utf-8"><title>exhuman</title><body style="font:15px system-ui;margin:3rem">' +
  `<h1 style="font-size:20px">The exhuman web UI is not built</h1><p>Run <code>exh ui</code> (it builds on first use) or <code>vp run build</code> in the exhuman checkout.</p>`

/** The build file a UI path stands for, or null when the path is not the UI's. */
function uiFile(pathname: string): string | null {
  // The page's own addresses (/, /s/hero/hair) all answer with the page; its router takes over.
  if (pathname === '/' || pathname === '/index.html' || pathname === '/s' || pathname.startsWith('/s/'))
    return 'index.html'
  if (pathname === '/favicon.svg' || pathname === '/theme.js') return pathname.slice(1)
  if (pathname.startsWith('/assets/')) return normalize(decodeURIComponent(pathname.slice(1)))
  return null
}

/**
 * Where an address of the UI's old home below /next/ lives now, or null for any other path. The UI
 * moved to / in 0.1; the redirect keeps open tabs and old links working for one release. The fragment
 * (a sign-in code) is not sent to the server, and browsers carry it over to the new address.
 */
export function movedFromNext(pathname: string, search = ''): string | null {
  if (pathname !== '/next' && !pathname.startsWith('/next/')) return null
  // Strip every leading slash and backslash: `/next//evil.example` must not become `//evil.example`,
  // which a browser reads as another host.
  return `/${pathname.slice('/next'.length).replace(/^[/\\]+/, '')}${search}`
}

/** Serve the built UI at /, and redirect its old addresses below /next/. Returns false for any other path. */
export async function serveUi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  search = '',
): Promise<boolean> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false
  const moved = movedFromNext(pathname, search)
  if (moved !== null) {
    res.writeHead(307, {Location: moved, 'Cache-Control': 'no-store', 'Content-Length': 0})
    res.end()
    return true
  }
  let rel: string | null
  try {
    rel = uiFile(pathname)
  } catch (error) {
    // decodeURIComponent on a broken escape such as %E0%A4%A: the client's mistake.
    if (!(error instanceof URIError)) throw error
    res.writeHead(400, {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'})
    res.end('Bad request: the path has a malformed percent escape.')
    return true
  }
  if (rel === null) return false
  const file = join(webDist, rel)
  if (!file.startsWith(webDist + sep)) return false
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) {
    if (rel !== 'index.html') return false
    res.writeHead(503, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'})
    res.end(notBuilt())
    return true
  }
  const html = rel === 'index.html'
  res.writeHead(200, {
    'Content-Type': STATIC_MIME[extname(file)] ?? 'application/octet-stream',
    'Content-Length': info.size,
    // Hashed asset names never change; everything else must always be fresh.
    'Cache-Control': rel.startsWith(`assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(html ? {'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY'} : {}),
  })
  if (req.method === 'HEAD') res.end()
  else createReadStream(file).pipe(res)
  return true
}
