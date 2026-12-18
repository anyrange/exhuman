// `vp dev --mode daemon`: the dev server in front of the running daemon, so the page has hot reload
// and the real character. /v1 and the garment pictures at /thumbs are proxied, and sign-in works as
// it does on the daemon's own page.
import {readFileSync} from 'node:fs'
import type {ClientRequest, IncomingMessage} from 'node:http'
import {homedir} from 'node:os'
import {join} from 'node:path'
import type {Plugin, ProxyOptions} from 'vite-plus'

interface Daemon {
  readonly url: string
  readonly token: string
}

const readDaemon = (): Daemon => {
  const file = join(process.env.EXH_HOME ?? join(homedir(), '.exhuman'), 'daemon.json')
  try {
    const {url, token} = JSON.parse(readFileSync(file, 'utf8')) as Daemon
    return {url, token}
  } catch {
    throw new Error(`No daemon is running for ${file}. Start one with any exh command, e.g. \`exh daemon.status\`.`)
  }
}

export const daemonProxy = (): Plugin => {
  let daemon: Daemon
  return {
    name: 'exhuman:daemon-proxy',
    config() {
      daemon = readDaemon()
      // The daemon answers only its own origin. Requests from this dev server's pages are passed on
      // as its own; any other Origin stays as it is, and the daemon refuses it.
      const ownOrigin = (headers: {origin?: string | undefined; host?: string | undefined}) =>
        headers.origin === `http://${headers.host}`
      const proxy: ProxyOptions = {
        target: daemon.url,
        changeOrigin: true,
        ws: true,
        configure(server) {
          const passOn = (proxied: ClientRequest, request: IncomingMessage) => {
            if (ownOrigin(request.headers)) proxied.setHeader('origin', daemon.url)
          }
          server.on('proxyReq', passOn)
          server.on('proxyReqWs', passOn)
        },
      }
      return {
        server: {proxy: {'/v1': proxy, '/thumbs': proxy}},
        define: {'import.meta.env.VITE_EXH_BACKEND': JSON.stringify('socket')},
      }
    },
    configureServer(server) {
      const printLink = async () => {
        const response = await fetch(`${daemon.url}/v1/ui/code`, {
          method: 'POST',
          headers: {authorization: `Bearer ${daemon.token}`},
        })
        const {code} = (await response.json()) as {code: string}
        const address = server.httpServer?.address()
        const port = typeof address === 'object' && address !== null ? address.port : server.config.server.port
        server.config.logger.info(`\n  Sign in (works once, for 2 minutes): http://127.0.0.1:${port}/#login=${code}\n`)
      }
      server.httpServer?.once('listening', () => {
        printLink().catch((error: unknown) => server.config.logger.error(`No sign-in link: ${String(error)}`))
      })
    },
  }
}
