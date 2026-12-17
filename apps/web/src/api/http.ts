// The daemon client. The UI is served by the daemon itself, so every call is
// same-origin and authenticated by the session cookie set at login (API.md).
import type {ChangeSummary, CommandInput, CommandName, CommandOutput} from './spec.ts'
import type {ApiErrorBody, Camera, CommandInfo, SessionInfo} from './types.ts'

export class ApiError extends Error {
  code: string
  hint?: string | undefined
  status: number
  details?: unknown
  constructor(body: ApiErrorBody, status: number) {
    super(body.message)
    this.code = body.code
    this.hint = body.hint
    this.status = status
    this.details = body.details
  }
}

/** Raised when the daemon cannot be reached at all (stopped, restarting). */
export class OfflineError extends ApiError {
  constructor(message: string) {
    super({code: 'daemon_unreachable', message, hint: 'Start it with any exh command, e.g. `exh ui`.'}, 0)
  }
}

type Listener = (error: ApiError) => void
const failureListeners = new Set<Listener>()
/** Lets the connection store notice 401s and network failures from any call. */
export function onApiFailure(listener: Listener) {
  failureListeners.add(listener)
  return () => failureListeners.delete(listener)
}

// Callers pass plain header objects, so they spread into the defaults.
type Init = Omit<RequestInit, 'headers'> & {headers?: Record<string, string>}

async function request(path: string, init: Init = {}): Promise<Response> {
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', ...init.headers},
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    const offline = new OfflineError('The exhuman daemon is not reachable.')
    failureListeners.forEach(l => l(offline))
    throw offline
  }
  if (!res.ok && res.status !== 204) {
    const data = await res.json().catch(() => ({error: {code: 'internal', message: `HTTP ${res.status}`}}))
    const error = new ApiError(data.error ?? {code: 'internal', message: `HTTP ${res.status}`}, res.status)
    if (res.status === 401) failureListeners.forEach(l => l(error))
    throw error
  }
  return res
}

async function json<T>(path: string, init?: Init): Promise<T> {
  return (await request(path, init)).json() as Promise<T>
}

export interface RunOptions {
  session?: string | undefined
  /** Merge with the previous step of the same key into one undo step (one slider drag). */
  coalesce?: string | undefined
  signal?: AbortSignal | undefined
}

export type RunResult<N extends CommandName> = CommandOutput<N> & Partial<ChangeSummary>

/** Run any command from the spec with a typed input. */
export async function run<N extends CommandName>(
  command: N,
  input: CommandInput<N>,
  options: RunOptions = {},
): Promise<RunResult<N>> {
  const data = await json<{result: RunResult<N>}>('/v1/run', {
    method: 'POST',
    signal: options.signal ?? null,
    body: JSON.stringify({command, input, session: options.session, coalesce: options.coalesce, client: 'web'}),
  })
  return data.result
}

/** Untyped variant for the command palette, which only knows names at runtime. */
export async function runDynamic(command: string, input: unknown, session?: string): Promise<unknown> {
  const data = await json<{result: unknown}>('/v1/run', {
    method: 'POST',
    body: JSON.stringify({command, input, session, client: 'web'}),
  })
  return data.result
}

export const api = {
  health: () => json<{ok: boolean; api: number; pid: number}>('/v1/health'),
  me: () => json<{ok: boolean; api: number}>('/v1/ui/me'),
  login: (code: string) => json<{ok: boolean}>('/v1/ui/login', {method: 'POST', body: JSON.stringify({code})}),
  logout: () => json<{ok: boolean}>('/v1/ui/logout', {method: 'POST'}),
  commands: () => json<{commands: CommandInfo[]}>('/v1/commands').then(d => d.commands),
  sessions: () => json<{sessions: SessionInfo[]}>('/v1/sessions').then(d => d.sessions),
  state: (session: string) =>
    json<{state: Record<string, unknown>}>(`/v1/sessions/${encodeURIComponent(session)}/state`).then(d => d.state),
}

/** URL of a file the daemon produced (renders, exports, saves). */
export function fileUrl(path: string, download = false): string {
  return `/v1/files?path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`
}

export interface FrameRequest {
  view?: string | undefined
  camera?: Camera | undefined
  width: number
  height: number
  format?: 'jpeg' | 'webp' | 'png'
  quality?: number
  /** One id per open viewport: the daemon drops this viewer's older queued frames. */
  viewer: string
}

export interface Frame {
  blob: Blob
  camera: Camera
  serverMs: number
  revision: number
}

/** A preview frame (latest-wins per viewer). Resolves null when superseded. */
export async function frame(session: string, input: FrameRequest, signal?: AbortSignal): Promise<Frame | null> {
  const res = await request(`/v1/sessions/${encodeURIComponent(session)}/frame`, {
    method: 'POST',
    body: JSON.stringify(input),
    signal: signal ?? null,
  })
  if (res.status === 204) return null
  return {
    blob: await res.blob(),
    camera: JSON.parse(res.headers.get('X-Exh-Camera') || 'null'),
    serverMs: Number(res.headers.get('X-Exh-Frame-Ms')) || 0,
    revision: Number(res.headers.get('X-Exh-Revision')) || 0,
  }
}
