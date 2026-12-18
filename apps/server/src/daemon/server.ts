// The daemon's loopback HTTP API (documented in exhuman/API.md). The CLI, the
// MCP server and the web UI all speak it. Auth: a random bearer token stored in
// ~/.exhuman/daemon.json (mode 0600); SSE/image URLs may pass ?token= instead.
import {createReadStream} from 'node:fs'
import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http'
import {basename, extname} from 'node:path'
import {ExhError, HTTP_STATUS, toErrorBody} from '../errors.ts'
import {commands} from '../registry.ts'
import {jsonSchema} from '../spec.ts'
import {FRAME_MIME, frameInput} from '../commands/output.ts'
import {serveRpc} from '../rpc/server.ts'
import {authorize, checkHostAndOrigin} from './auth.ts'
import type {Manager} from './manager.ts'
import {issueCode, redeemCode, serveUi, sessionCookie} from './ui.ts'

export const API_VERSION = 1
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.obj': 'text/plain',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
  '.exhuman': 'application/zip',
  '.humanoit': 'application/zip',
  '.json': 'application/json',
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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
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
      if (!url.pathname.startsWith('/v1/') && (await serveUi(req, res, url.pathname, url.search))) return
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
    const via = await authorize(req, url, token)
    if (via instanceof ExhError) return fail(via)
    manager.lastActivity = Date.now()
    try {
      const parts = url.pathname.split('/').filter(Boolean)
      if (req.method === 'GET' && url.pathname === '/v1/commands') {
        return send(200, {
          commands: commands.map(c => ({
            name: c.name,
            group: c.group,
            summary: c.summary,
            description: c.description,
            scope: c.scope,
            readOnly: c.readOnly,
            positional: c.positional ?? [],
            assignments: c.assignments ?? null,
            mcp: !!c.mcp,
            journaled: c.scope === 'session' && (c.journal ?? !c.readOnly),
            examples: (c.examples ?? []).map(e => ({cli: `exh ${e.cli}`, ...(e.input ? {input: e.input} : {})})),
            notices: c.notices ?? [],
            inputSchema: jsonSchema(c.input),
            outputSchema: jsonSchema(c.output, 'output'),
          })),
        })
      }
      if (req.method === 'GET' && url.pathname === '/v1/ui/me') return send(200, {ok: true, api: API_VERSION, via})
      if (req.method === 'POST' && url.pathname === '/v1/ui/code') {
        if (via !== 'token') throw new ExhError('unauthorized', 'Login codes need the daemon token.')
        return send(200, issueCode())
      }
      if (req.method === 'POST' && url.pathname === '/v1/ui/logout') {
        res.setHeader('Set-Cookie', `exh_ui_${req.socket.localPort}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`)
        return send(200, {ok: true})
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
        if (result && typeof result === 'object' && 'imageBase64' in result && !request.includeImage)
          delete result.imageBase64
        return send(200, {result})
      }
      if (req.method === 'GET' && url.pathname === '/v1/sessions') return send(200, {sessions: await manager.list()})
      if (parts[0] === 'v1' && parts[1] === 'sessions' && parts[2]) {
        const name = decodeURIComponent(parts[2])
        if (req.method === 'GET' && parts.length === 3) {
          const s = manager.sessions.get(name)
          if (!s) throw new ExhError('no_session', `Session "${name}" is not live.`)
          return send(200, {session: s.info()})
        }
        if (req.method === 'GET' && parts[3] === 'state') {
          const s = await manager.session(name)
          return send(200, {state: await s.enqueue(() => s.readState())})
        }
        if (req.method === 'GET' && parts[3] === 'events') return stream(req, res, manager, name)
        if (req.method === 'POST' && parts[3] === 'frame') return frame(req, res, manager, name)
        if (req.method === 'DELETE' && parts.length === 3) return send(200, {closed: await manager.close(name)})
      }
      if (req.method === 'GET' && url.pathname === '/v1/events') return stream(req, res, manager, null)
      if (req.method === 'GET' && url.pathname === '/v1/files')
        return file(res, manager, url.searchParams.get('path') || '', url.searchParams.has('download'))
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

function stream(req: IncomingMessage, res: ServerResponse, manager: Manager, session: string | null) {
  manager.viewers += 1
  res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'})
  res.write(`event: hello\ndata: ${JSON.stringify({session, at: new Date().toISOString()})}\n\n`)
  const listener = (event: any) => {
    if (session && event.session !== session) return
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  }
  manager.events.on('event', listener)
  const ping = setInterval(() => res.write(': ping\n\n'), 15000)
  req.on('close', () => {
    clearInterval(ping)
    manager.events.off('event', listener)
    manager.viewers -= 1
    manager.lastActivity = Date.now()
  })
}

async function file(res: ServerResponse, manager: Manager, path: string, download = false) {
  const {path: target, size} = await manager.producedFile(path)
  const disposition = download
    ? {'Content-Disposition': `attachment; filename="${basename(target).replace(/[^\w.-]+/g, '_')}"`}
    : {}
  res.writeHead(200, {
    'Content-Type': MIME[extname(target)] ?? 'application/octet-stream',
    'Content-Length': size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...disposition,
  })
  createReadStream(target).pipe(res)
}
