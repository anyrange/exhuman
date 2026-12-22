// Serves the engine page to the daemon's own Chrome, on loopback: the built page, the engine's public
// files and the installed character files, which `epicRequest` guards. Nothing here installs anything.
import {readFile} from 'node:fs/promises'
import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {extname, join, normalize, sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {engineRoot, preferredPorts, repoRoot} from '../paths.ts'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => unknown

export interface EngineServer {
  readonly url: string
  readonly close: () => Promise<void>
}

/** The file below `root` that a URL path names, or null when it leaves `root`. */
export function fileBelow(root: string, pathname: string): string | null {
  let name: string
  try {
    name = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (name.includes('\0')) return null
  const file = normalize(join(root, name))
  return file.startsWith(root + sep) ? file : null
}

async function serveFile(roots: readonly string[], req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reply = (status: number, type: string, body: string | Buffer) => {
    res.writeHead(status, {
      'Content-Type': type,
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  if (!LOOPBACK_HOST.test(req.headers.host ?? '')) return reply(403, 'text/plain', 'Local requests only.')
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, 'text/plain', 'Read-only.')
  const {pathname} = new URL(req.url ?? '/', 'http://127.0.0.1')
  for (const root of roots) {
    const file = fileBelow(root, pathname)
    const bytes = file && (await readFile(file).catch(() => null))
    if (file && bytes) return reply(200, MIME[extname(file)] ?? 'application/octet-stream', bytes)
  }
  reply(404, 'text/plain', 'Not found.')
}

/** Starts the server. The asset environment must be applied first: packages/setup reads it on import. */
export async function serveEngine(bundle: string, log: (line: string) => void): Promise<EngineServer> {
  const [{epicRequest}, {packageHandler}, {clothRequest}] = (await Promise.all(
    ['epic-local.mjs', 'package-service.mjs', 'cloth-unavailable.mjs'].map(
      file => import(pathToFileURL(join(repoRoot, 'packages', 'setup', file)).href),
    ),
  )) as [{epicRequest: Handler}, {packageHandler: () => Handler}, {clothRequest: Handler}]
  const packages = packageHandler()
  const roots = [bundle, join(engineRoot, 'public')]
  const server = createServer((req, res) => {
    const failed = (error: unknown) => {
      log(`engine page request ${req.url ?? ''} failed: ${String(error)}`)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
    const files = () => void serveFile(roots, req, res).catch(failed)
    const cloth = () => void clothRequest(req, res, files)
    // Reads only: this server has no way to download a package or accept its terms.
    const installed = () =>
      req.method === 'GET' ? void Promise.resolve(packages(req, res, cloth)).catch(failed) : cloth()
    void Promise.resolve(epicRequest(req, res, installed)).catch(failed)
  })
  const port = await listen(server, preferredPorts().engine)
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise(done => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}

/** Listens on `port`, or on a free one when it is taken. */
async function listen(server: Server, port: number): Promise<number> {
  const attempt = (at: number) =>
    new Promise<void>((done, fail) => {
      server.once('error', fail)
      server.listen(at, '127.0.0.1', () => {
        server.off('error', fail)
        done()
      })
    })
  await attempt(port).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE' || port === 0) throw error
    return attempt(0)
  })
  return (server.address() as AddressInfo).port
}
