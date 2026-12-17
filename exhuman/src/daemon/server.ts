// The daemon's loopback HTTP API (documented in exhuman/API.md). The CLI, the
// MCP server and the web UI all speak it. Auth: a random bearer token stored in
// ~/.exhuman/daemon.json (mode 0600); SSE/image URLs may pass ?token= instead.
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http'
import {extname, resolve, sep} from 'node:path'
import {timingSafeEqual} from 'node:crypto'
import {ExhError, HTTP_STATUS, toErrorBody} from '../errors.ts'
import {paths} from '../paths.ts'
import {commands} from '../registry.ts'
import {jsonSchema} from '../spec.ts'
import type {Manager} from './manager.ts'

export const API_VERSION = 1
const MIME: Record<string, string> = {'.png': 'image/png', '.glb': 'model/gltf-binary', '.obj': 'text/plain', '.csv': 'text/csv', '.zip': 'application/zip', '.humanoit': 'application/zip', '.json': 'application/json'}

function allowedOrigins(): string[] {
  return (process.env.EXH_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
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

export function startServer(manager: Manager, token: string, port: number): Promise<Server> {
  const tokenBytes = Buffer.from(token)
  const authorized = (req: IncomingMessage, url: URL) => {
    const header = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? url.searchParams.get('token') ?? ''
    const given = Buffer.from(header)
    return given.length === tokenBytes.length && timingSafeEqual(given, tokenBytes)
  }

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
    // DNS-rebinding guard: only loopback Host headers; browsers only from allowed origins.
    const host = req.headers.host ?? ''
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return fail(new ExhError('unauthorized', 'Loopback host required.'))
    const origin = req.headers.origin
    if (origin) {
      if (!allowedOrigins().includes(origin)) return fail(new ExhError('unauthorized', `Origin ${origin} is not allowed.`, 'Set EXH_ALLOWED_ORIGINS for the web UI.'))
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
      res.setHeader('Vary', 'Origin')
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    }
    if (url.pathname === '/v1/health') return send(200, {ok: true, api: API_VERSION, pid: process.pid})
    if (!authorized(req, url)) return fail(new ExhError('unauthorized', 'Missing or wrong daemon token.', 'Read the token from ~/.exhuman/daemon.json.'))
    manager.lastActivity = Date.now()
    try {
      const parts = url.pathname.split('/').filter(Boolean)
      if (req.method === 'GET' && url.pathname === '/v1/commands') {
        return send(200, {commands: commands.map(c => ({
          name: c.name, group: c.group, summary: c.summary, description: c.description, scope: c.scope, readOnly: c.readOnly,
          positional: c.positional, inputSchema: jsonSchema(c.input), outputSchema: jsonSchema(c.output, 'output'),
        }))})
      }
      if (req.method === 'POST' && url.pathname === '/v1/run') {
        const request = await body(req)
        if (typeof request.command !== 'string') throw new ExhError('invalid_input', 'Body must be {command, input?, session?, cwd?}.')
        const result: any = await manager.run(request)
        if (result && typeof result === 'object' && 'imageBase64' in result && !request.includeImage) delete result.imageBase64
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
        if (req.method === 'DELETE' && parts.length === 3) return send(200, {closed: await manager.close(name)})
      }
      if (req.method === 'GET' && url.pathname === '/v1/events') return stream(req, res, manager, null)
      if (req.method === 'GET' && url.pathname === '/v1/files') return file(res, manager, url.searchParams.get('path') || '')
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
  return new Promise((resolveServer, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolveServer(server))
  })
}

function stream(req: IncomingMessage, res: ServerResponse, manager: Manager, session: string | null) {
  res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'})
  res.write(`event: hello\ndata: ${JSON.stringify({session, at: new Date().toISOString()})}\n\n`)
  const listener = (event: any) => {
    if (session && event.session !== session) return
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  }
  manager.events.on('event', listener)
  const ping = setInterval(() => res.write(': ping\n\n'), 15000)
  req.on('close', () => { clearInterval(ping); manager.events.off('event', listener) })
}

async function file(res: ServerResponse, manager: Manager, path: string) {
  const target = resolve(path)
  const home = paths()
  const inside = [home.renders, home.exports].some(root => target.startsWith(root + sep))
  if (!manager.files.has(target) && !inside) throw new ExhError('not_found', 'Only files produced by this daemon can be fetched.')
  const info = await stat(target).catch(() => null)
  if (!info?.isFile()) throw new ExhError('not_found', `No file at ${target}.`)
  res.writeHead(200, {'Content-Type': MIME[extname(target)] ?? 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-store'})
  createReadStream(target).pipe(res)
}
