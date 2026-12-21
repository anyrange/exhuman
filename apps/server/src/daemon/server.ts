// The daemon's loopback HTTP API (documented in apps/server/API.md). The CLI and the MCP
// server speak it; the web UI signs in here and then uses the /v1/rpc WebSocket. Auth: a
// random bearer token stored in ~/.exhuman/daemon.json (mode 0600), or the web UI's cookie.
import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http'
import {ExhError, HTTP_STATUS, toErrorBody} from '../errors.ts'
import {FRAME_MIME, frameInput} from '../commands/output.ts'
import {serveRpc} from '../rpc/server.ts'
import {authorize, checkHostAndOrigin} from './auth.ts'
import type {Manager} from './manager.ts'
import {serveThumb} from './thumbs.ts'
import {issueCode, redeemCode, serveUi, sessionCookie} from './ui.ts'

export const API_VERSION = 1

/**
 * Remove inline PNG bytes (`imageBase64`) from a `/v1/run` result unless the
 * caller explicitly passed `includeImage: true`. Covers both top-level renders
 * (`render`, `render.sheet`) and steps nested inside a `run` batch.
 */
export function stripUnrequestedImages(command: string, result: unknown, includeImage: unknown): unknown {
  if (includeImage === true || !result || typeof result !== 'object') return result
  const record = result as Record<string, unknown>
  if ('imageBase64' in record) delete record.imageBase64
  if (command === 'run' && Array.isArray(record.results)) {
    for (const step of record.results) {
      if (!step || typeof step !== 'object') continue
      const stepResult = (step as {result?: unknown}).result
      if (stepResult && typeof stepResult === 'object' && 'imageBase64' in stepResult) {
        delete (stepResult as Record<string, unknown>).imageBase64
      }
    }
  }
  return result
}

async function body(req: IncomingMessage, limit = 32 * 1024 * 1024): Promise<any> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new ExhError('invalid_input', 'Request body too large.')
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ExhError('invalid_input', 'Request body is not valid JSON.')
  }
}

export async function startServer(manager: Manager, token: string, port: number): Promise<Server> {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const send = (status: number, data: unknown) => {
      if (res.headersSent) return
      res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
      res.end(JSON.stringify(data))
    }
    const fail = (error: unknown) => {
      const err = toErrorBody(error)
      if (err.code === 'internal') manager.log(`internal error: ${(error as Error)?.stack || err.message}`)
      send(HTTP_STATUS[err.code] ?? 500, {error: err})
    }
    const refused = checkHostAndOrigin(req)
    if (refused) return fail(refused)
    const origin = req.headers.origin
    if (origin && origin !== `http://${req.headers.host}`) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Expose-Headers', 'X-Exh-Camera, X-Exh-Frame-Ms, X-Exh-Revision, X-Exh-Ms')
      res.setHeader('Vary', 'Origin')
      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }
    }
    if (url.pathname === '/v1/health') return send(200, {ok: true, api: API_VERSION, pid: process.pid})
    try {
      if (!url.pathname.startsWith('/v1/')) {
        // The UI's static files and the garment pictures it shows: no auth, like any page's files.
        if (await serveUi(req, res, url.pathname, url.search)) return
        if (await serveThumb(req, res, url.pathname)) return
      }
      if (req.method === 'POST' && url.pathname === '/v1/ui/login') {
        const request = await body(req, 4096)
        if (!redeemCode(request.code))
          throw new ExhError('unauthorized', 'This login link has expired or was already used.', 'Run `exh ui` again.')
        res.setHeader('Set-Cookie', await sessionCookie(req.socket.localPort ?? 0))
        return send(200, {ok: true, api: API_VERSION})
      }
    } catch (error) {
      return fail(error)
    }
    const via = await authorize(req, token)
    if (via instanceof ExhError) return fail(via)
    manager.lastActivity = Date.now()
    try {
      const parts = url.pathname.split('/').filter(Boolean)
      if (req.method === 'GET' && url.pathname === '/v1/ui/me') return send(200, {ok: true, api: API_VERSION, via})
      if (req.method === 'POST' && url.pathname === '/v1/ui/code') {
        if (via !== 'token') throw new ExhError('unauthorized', 'Login codes need the daemon token.')
        return send(200, issueCode())
      }
      if (req.method === 'POST' && url.pathname === '/v1/run') {
        const request = await body(req)
        if (typeof request.command !== 'string')
          throw new ExhError('invalid_input', 'Body must be {command, input?, session?, cwd?, client?, coalesce?}.')
        if (via === 'cookie' && !request.client) request.client = 'web'
        const t0 = performance.now()
        const result: any = await manager.run(request)
        // Time spent in the daemon (validation, queue wait, page work, journal), so clients can see transport overhead.
        res.setHeader('X-Exh-Ms', (performance.now() - t0).toFixed(1))
        stripUnrequestedImages(request.command, result, request.includeImage)
        return send(200, {result})
      }
      if (parts[0] === 'v1' && parts[1] === 'sessions' && parts[2] && parts.length === 4) {
        const name = decodeURIComponent(parts[2])
        if (req.method === 'GET' && parts[3] === 'state') {
          const s = await manager.session(name)
          return send(200, {state: await s.enqueue(() => s.readState())})
        }
        if (req.method === 'POST' && parts[3] === 'frame') return frame(req, res, manager, name)
      }
      if (req.method === 'POST' && url.pathname === '/v1/shutdown') {
        send(200, {stopping: true})
        setTimeout(() => manager.shutdown('api'), 50)
        return
      }
      throw new ExhError('not_found', `No route ${req.method} ${url.pathname}.`)
    } catch (error) {
      fail(error)
    }
  })
  const rpc = await serveRpc(server, manager, token)
  try {
    await new Promise<void>((listening, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', listening)
    })
  } catch (error) {
    await rpc.close()
    throw error
  }
  server.once('close', () => void rpc.close())
  return server
}

/**
 * A preview frame for interactive viewports: the image bytes in the response
 * (no file, no journal, no `render` event), latest-wins per `viewer`. 204 means
 * a newer frame from the same viewer replaced this one before it rendered.
 */
async function frame(req: IncomingMessage, res: ServerResponse, manager: Manager, name: string) {
  const request = await body(req, 64 * 1024)
  const parsed = frameInput.safeParse(request)
  if (!parsed.success) {
    throw new ExhError(
      'invalid_input',
      `Invalid frame: ${parsed.error.issues.map(i => `${i.path.join('.') || '(input)'}: ${i.message}`).join('; ')}`,
    )
  }
  const viewer = typeof request.viewer === 'string' ? request.viewer.slice(0, 64) : 'default'
  const image = await manager.frame(name, viewer, () => parsed.data)
  if (!image) {
    res.writeHead(204, {'Cache-Control': 'no-store'})
    res.end()
    return
  }
  res.writeHead(200, {
    'Content-Type': FRAME_MIME[image.format],
    'Content-Length': image.bytes.length,
    'Cache-Control': 'no-store',
    'X-Exh-Camera': JSON.stringify(image.camera),
    'X-Exh-Frame-Ms': String(image.ms),
    'X-Exh-Revision': String(image.revision),
  })
  res.end(image.bytes)
}
