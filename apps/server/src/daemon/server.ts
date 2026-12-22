// The daemon's loopback HTTP API (documented in apps/server/API.md). The CLI and the MCP
// server speak it; the web UI signs in here and then uses the /v1/rpc WebSocket. Auth: a
// random bearer token stored in ~/.exhuman/daemon.json (mode 0600), or the web UI's cookie.
import {createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {
  API_VERSION,
  FrameRequest,
  HTTP_STATUS,
  IMAGE_MIME,
  inputIssues,
  InternalError,
  InvalidInput,
  isExhError,
  NotFound,
  toErrorBody,
  Unauthorized,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import {withoutImages} from '../images.ts'
import {serveRpc} from '../rpc/server.ts'
import * as Activity from '../services/Activity.ts'
import * as CommandRunner from '../services/CommandRunner.ts'
import * as DaemonLog from '../services/DaemonLog.ts'
import * as Sessions from '../services/Sessions.ts'
import * as Shutdown from '../services/Shutdown.ts'
import {authorize, checkHostAndOrigin} from './auth.ts'
import {serveThumb} from './thumbs.ts'
import {issueCode, redeemCode, serveUi, sessionCookie} from './ui.ts'

const BODY_LIMIT = 32 * 1024 * 1024

class ListenError extends Schema.TaggedError<ListenError>()('ListenError', {port: Schema.Int, cause: Schema.Defect()}) {
  override get message() {
    return `Cannot listen on port ${this.port}.`
  }
}

const readBody = async (req: IncomingMessage, limit: number) => {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new InvalidInput({reason: 'Request body too large.'})
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** The JSON object a request carries; `{}` when it has no body. */
const body = Effect.fnUntraced(function* (req: IncomingMessage, limit = BODY_LIMIT) {
  const text = yield* Effect.tryPromise({
    try: () => readBody(req, limit),
    catch: error => (error instanceof InvalidInput ? error : new InvalidInput({reason: 'The request was cut off.'})),
  })
  if (text === '') return {}
  const value = yield* Effect.try({
    try: (): unknown => JSON.parse(text),
    catch: () => new InvalidInput({reason: 'Request body is not valid JSON.'}),
  })
  return Predicate.isObject(value) ? (value as Readonly<Record<string, unknown>>) : {}
})

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

const send = (res: ServerResponse, status: number, data: unknown) => {
  if (res.headersSent) return
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
  res.end(JSON.stringify(data))
}

/** Let the other web clients named in EXH_ALLOWED_ORIGINS read the answers. */
const allowOrigin = (req: IncomingMessage, res: ServerResponse) => {
  const origin = req.headers.origin
  if (!origin || origin === `http://${req.headers.host}`) return
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Expose-Headers', 'X-Exh-Camera, X-Exh-Frame-Ms, X-Exh-Revision, X-Exh-Ms')
  res.setHeader('Vary', 'Origin')
}

const run = Effect.fnUntraced(function* (req: IncomingMessage, res: ServerResponse, via: 'token' | 'cookie') {
  const runner = yield* CommandRunner.CommandRunner
  const request = yield* body(req)
  const command = text(request.command)
  if (command === undefined)
    return yield* new InvalidInput({reason: 'Body must be {command, input?, session?, cwd?, client?, coalesce?}.'})
  const t0 = performance.now()
  const result = yield* runner.run({
    command,
    input: request.input,
    session: text(request.session),
    cwd: text(request.cwd),
    client: request.client || (via === 'cookie' ? 'web' : undefined),
    coalesce: request.coalesce,
  })
  // Time spent in the daemon (validation, queue wait, page work, journal), so clients can see transport overhead.
  res.setHeader('X-Exh-Ms', (performance.now() - t0).toFixed(1))
  send(res, 200, {result: request.includeImage === true ? result : withoutImages(command, result)})
})

/**
 * A preview frame for interactive viewports: the image bytes in the response
 * (no file, no journal, no `render` event), latest-wins per `viewer`. 204 means
 * a newer frame from the same viewer replaced this one before it rendered.
 */
const frame = Effect.fnUntraced(function* (req: IncomingMessage, res: ServerResponse, name: string) {
  const sessions = yield* Sessions.Sessions
  const request = yield* body(req, 64 * 1024)
  const input = yield* Schema.decodeUnknownEffect(FrameRequest)(request, {errors: 'all'}).pipe(
    Effect.mapError(error => {
      const issues = inputIssues(error.issue).map(({path, message}) => `${path}: ${message}`)
      return new InvalidInput({reason: `Invalid frame: ${issues.join('; ')}`})
    }),
  )
  const viewer = text(request.viewer)?.slice(0, 64) ?? 'default'
  const drawn = yield* sessions.frame(name, viewer, () => input)
  if (drawn === null) {
    res.writeHead(204, {'Cache-Control': 'no-store'})
    res.end()
    return
  }
  const {image, camera, ms, revision} = drawn
  res.writeHead(200, {
    'Content-Type': IMAGE_MIME[image.format],
    'Content-Length': image.bytes.length,
    'Cache-Control': 'no-store',
    'X-Exh-Camera': JSON.stringify(camera),
    'X-Exh-Frame-Ms': String(ms),
    'X-Exh-Revision': String(revision),
  })
  res.end(image.bytes)
})

const state = Effect.fnUntraced(function* (res: ServerResponse, name: string) {
  const session = yield* (yield* Sessions.Sessions).get(name)
  send(res, 200, {state: yield* session.enqueue(session.readState)})
})

const SESSION_ROUTE = /^\/v1\/sessions\/([^/]+)\/(state|frame)\/?$/

const sessionName = (escaped: string) =>
  Effect.try({
    try: () => decodeURIComponent(escaped),
    catch: () => new InvalidInput({reason: 'The session name has a malformed percent escape.'}),
  })

const respond = Effect.fnUntraced(function* (req: IncomingMessage, res: ServerResponse, token: string) {
  const activity = yield* Activity.Activity
  const refused = checkHostAndOrigin(req)
  if (refused) return yield* refused
  allowOrigin(req, res)
  if (req.method === 'OPTIONS' && res.hasHeader('Access-Control-Allow-Origin')) {
    res.writeHead(204)
    res.end()
    return
  }
  const {pathname, search} = new URL(req.url || '/', 'http://127.0.0.1')
  if (pathname === '/v1/health') return send(res, 200, {ok: true, api: API_VERSION, pid: process.pid})
  if (!pathname.startsWith('/v1/')) {
    // The UI's static files and the garment pictures it shows: no auth, like any page's files.
    if (yield* Effect.promise(() => serveUi(req, res, pathname, search))) return
    if (yield* Effect.promise(() => serveThumb(req, res, pathname))) return
  }
  const route = `${req.method} ${pathname}`
  if (route === 'POST /v1/ui/login') {
    const {code} = yield* body(req, 4096)
    if (!redeemCode(code)) return yield* new Unauthorized({reason: 'loginCode', hint: 'Run `exh ui` again.'})
    res.setHeader('Set-Cookie', yield* Effect.promise(() => sessionCookie(req.socket.localPort ?? 0)))
    return send(res, 200, {ok: true, api: API_VERSION})
  }

  const via = yield* Effect.promise(() => authorize(req, token))
  if (via instanceof Unauthorized) return yield* via
  activity.touch()
  switch (route) {
    case 'GET /v1/ui/me':
      return send(res, 200, {ok: true, api: API_VERSION, via})
    case 'POST /v1/ui/code':
      if (via !== 'token') return yield* new Unauthorized({reason: 'codeNeedsToken'})
      return send(res, 200, issueCode())
    case 'POST /v1/run':
      return yield* run(req, res, via)
    case 'POST /v1/shutdown': {
      const shutdown = yield* Shutdown.Shutdown
      send(res, 200, {stopping: true})
      return yield* shutdown.request('api').pipe(Effect.delay('50 millis'))
    }
  }
  const [, name, part] = SESSION_ROUTE.exec(pathname) ?? []
  if (name !== undefined && req.method === 'GET' && part === 'state') return yield* state(res, yield* sessionName(name))
  if (name !== undefined && req.method === 'POST' && part === 'frame')
    return yield* frame(req, res, yield* sessionName(name))
  return yield* new NotFound({resource: 'route', id: route})
})

const listen = (listener: RequestListener, port: number) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        new Promise<Server>((listening, reject) => {
          const server = createServer(listener)
          server.once('error', reject)
          server.listen(port, '127.0.0.1', () => {
            server.off('error', reject)
            listening(server)
          })
        }),
      catch: cause => new ListenError({port, cause}),
    }),
    server =>
      Effect.sync(() => {
        server.close()
        server.closeIdleConnections()
      }),
  )

/** Serve the API while the scope lasts, on `port` or, when that is taken, on any free one. Gives the port. */
export const serve = Effect.fn('serve')(function* ({token, port}: {token: string; port: number}) {
  const log = yield* DaemonLog.DaemonLog
  const services = yield* Effect.context<Effect.Services<ReturnType<typeof respond>>>()
  const runPromise = Effect.runPromiseWith(services)

  const listener: RequestListener = (req, res) => {
    void runPromise(
      respond(req, res, token).pipe(
        Effect.catchCause(cause =>
          Effect.sync(() => {
            const error = Cause.squash(cause)
            if (isExhError(error)) return send(res, HTTP_STATUS[error.code], {error: toErrorBody(error)})
            log.line(`http ${req.method} ${req.url}: ${Cause.pretty(cause)}`)
            const internal = new InternalError({operation: 'the request'})
            return send(res, HTTP_STATUS.internal, {error: toErrorBody(internal)})
          }),
        ),
      ),
    )
  }
  const server = yield* listen(listener, port).pipe(
    Effect.catch(error => {
      log.line(`port ${port} unavailable (${String(error.cause)}); using a random port`)
      return listen(listener, 0)
    }),
  )
  yield* serveRpc(server, token)
  return (server.address() as AddressInfo).port
})
