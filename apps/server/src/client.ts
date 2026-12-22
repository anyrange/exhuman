// Talks to the daemon over loopback HTTP; starts it on first use (like baku's `ba`).
// Uses node:http directly rather than global fetch (undici) to avoid ~30-45 ms of
// cold-start overhead on short-lived CLI invocations while keeping the full
// GET /v1/health PID identity check and Bearer token auth.
import {spawn} from 'node:child_process'
import {closeSync, openSync} from 'node:fs'
import {mkdir, readFile} from 'node:fs/promises'
import {request} from 'node:http'
import {fileURLToPath} from 'node:url'
import {ExhError, type ErrorBody} from './errors.ts'
import {paths} from './paths.ts'

export interface DaemonInfo {
  pid: number
  port: number
  token: string
  url: string
  api: number
  startedAt: string
  home?: string
  /** The engine page server's port, once the engine has started. */
  enginePort?: number
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

function loopbackUrl(baseUrl: string, pathname: string): URL | null {
  try {
    const target = new URL(pathname, baseUrl)
    if (target.protocol !== 'http:' || !LOOPBACK_HOSTS.has(target.hostname)) return null
    return target
  } catch {
    return null
  }
}

function httpJson(
  target: URL,
  options: {
    method: 'GET' | 'POST'
    headers?: Record<string, string | number> | undefined
    body?: string | undefined
    timeout?: number | undefined
  },
): Promise<{status: number; data: unknown}> {
  return new Promise((resolve, reject) => {
    const req = request(
      target,
      {
        method: options.method,
        agent: false,
        ...(options.headers ? {headers: options.headers} : {}),
        ...(options.timeout !== undefined ? {timeout: options.timeout} : {}),
      },
      res => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('error', reject)
        res.on('end', () => {
          if (!res.complete) {
            reject(new Error('Response truncated before completion'))
            return
          }
          const text = Buffer.concat(chunks).toString('utf8')
          try {
            resolve({status: res.statusCode ?? 0, data: text ? JSON.parse(text) : null})
          } catch (error) {
            reject(error)
          }
        })
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error(`Timed out after ${options.timeout}ms`))
    })
    req.on('error', reject)
    req.end(options.body)
  })
}

export async function readDaemonFile(): Promise<DaemonInfo | null> {
  try {
    return JSON.parse(await readFile(paths().daemonFile, 'utf8'))
  } catch {
    return null
  }
}

export async function healthy(info: DaemonInfo, timeout = 1500): Promise<boolean> {
  try {
    if (!info?.url || typeof info.pid !== 'number') return false
    const target = loopbackUrl(info.url, '/v1/health')
    if (!target) return false
    const {status, data} = await httpJson(target, {method: 'GET', timeout})
    if (status !== 200 || !data || typeof data !== 'object') return false
    const body = data as {ok?: boolean; pid?: number}
    return body.ok === true && body.pid === info.pid
  } catch {
    return false
  }
}

const daemonEntry = fileURLToPath(new URL('./daemon/main.ts', import.meta.url))

export async function startDaemon(): Promise<DaemonInfo> {
  const p = paths()
  await mkdir(p.home, {recursive: true, mode: 0o700})
  const log = openSync(p.daemonLog, 'a')
  const child = spawn(process.execPath, [daemonEntry], {
    detached: true,
    stdio: ['ignore', log, log],
    env: {...process.env, EXH_DAEMON: '1'},
  })
  closeSync(log)
  child.unref()
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    const info = await readDaemonFile()
    if (info && (await healthy(info))) return info
    if (child.exitCode !== null) break
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new ExhError(
    'daemon_unreachable',
    'The exhuman daemon did not start.',
    `See ${p.daemonLog} (\`exh daemon.logs\`).`,
  )
}

export async function connect({start = true} = {}): Promise<DaemonInfo | null> {
  const info = await readDaemonFile()
  if (info && (await healthy(info))) return info
  if (!start) return null
  return startDaemon()
}

export interface RunOptions {
  session?: string | undefined
  cwd?: string | undefined
  includeImage?: boolean | undefined
  /** Shown in the session history and activity feed: cli, mcp, ... */
  client?: string | undefined
  /** A named agent: shown instead of `client`, and `undo` takes back only its steps. */
  agent?: string | undefined
}

function lostConnection(error: Error) {
  return new ExhError(
    'daemon_unreachable',
    `Lost the daemon connection: ${error.message}`,
    'Check `exh daemon.logs`; the next command restarts it.',
  )
}

/** What the journal calls the caller. */
function clientLabel({agent, client = 'cli'}: RunOptions): string {
  if (agent === undefined) return client
  if (/^[\w.-]{1,24}$/.test(agent)) return `agent.${agent}`
  throw new ExhError(
    'invalid_input',
    `"${agent}" is not an agent name.`,
    'Use 1 to 24 letters, digits, "_", "." or "-".',
  )
}

type RunReply = {result?: unknown; error?: ErrorBody}

export async function runRemote(command: string, input: unknown, options: RunOptions = {}): Promise<unknown> {
  const client = clientLabel(options)
  const info = await connect()
  const target = info ? loopbackUrl(info.url, '/v1/run') : null
  if (!info || !target) {
    throw new ExhError(
      'daemon_unreachable',
      'The daemon record did not provide a valid loopback URL.',
      'Check `exh daemon.logs`; the next command restarts it.',
    )
  }
  const body = JSON.stringify({
    command,
    input,
    session: options.session,
    cwd: options.cwd ?? process.cwd(),
    includeImage: options.includeImage,
    client,
  })
  // Dispatch once after connect() verified the daemon PID over HTTP: never replay after an
  // uncertain dispatch or lost reply, because an edit may already have run in the daemon.
  let data: RunReply
  try {
    const res = await httpJson(target, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        Authorization: `Bearer ${info.token}`,
      },
      body,
    })
    if (!res.data || typeof res.data !== 'object') {
      throw new Error(`Unexpected response (HTTP ${res.status})`)
    }
    data = res.data as RunReply
  } catch (error) {
    throw lostConnection(error instanceof Error ? error : new Error(String(error)))
  }
  if (data.error) throw new ExhError(data.error.code, data.error.message, data.error.hint, data.error.details)
  return data.result
}
