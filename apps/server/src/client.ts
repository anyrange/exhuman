// Talks to the daemon over loopback HTTP; starts it on first use (like baku's `ba`).
import {spawn} from 'node:child_process'
import {openSync} from 'node:fs'
import {mkdir, readFile} from 'node:fs/promises'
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
  /** The engine's Vite port, once the engine has started. */
  vitePort?: number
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
    const res = await fetch(`${info.url}/v1/health`, {signal: AbortSignal.timeout(timeout)})
    const data = (await res.json()) as {ok?: boolean; pid?: number}
    return !!data.ok && data.pid === info.pid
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
  child.unref()
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    const info = await readDaemonFile()
    if (info && (await healthy(info))) return info
    if (child.exitCode !== null) break
    await new Promise(resolve => setTimeout(resolve, 100))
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
}

export async function runRemote(command: string, input: unknown, options: RunOptions = {}): Promise<unknown> {
  const info = await connect()
  const res = await fetch(`${info!.url}/v1/run`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${info!.token}`},
    body: JSON.stringify({
      command,
      input,
      session: options.session,
      cwd: options.cwd ?? process.cwd(),
      includeImage: options.includeImage,
      client: options.client ?? 'cli',
    }),
  }).catch(error => {
    throw new ExhError(
      'daemon_unreachable',
      `Lost the daemon connection: ${error.message}`,
      'Check `exh daemon.logs`; the next command restarts it.',
    )
  })
  const data = (await res.json()) as {result?: unknown; error?: ErrorBody}
  if (data.error) throw new ExhError(data.error.code, data.error.message, data.error.hint, data.error.details)
  return data.result
}
