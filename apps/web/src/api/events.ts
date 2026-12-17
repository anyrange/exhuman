// One EventSource on /v1/events for the whole app. It drives the connection
// status, invalidates cached queries when a session changes (whoever changed
// it: this tab, the CLI or an agent over MCP), and feeds the activity log.
import {queries} from '../lib/query.ts'
import {Store} from '../lib/store.ts'
import {api, onApiFailure} from './http.ts'
import {EVENT_TYPES, type DaemonEvent} from './types.ts'

export type ConnectionStatus = 'connecting' | 'online' | 'offline' | 'signed-out'

export const connection = new Store<{status: ConnectionStatus; since: number; attempts: number}>({
  status: 'connecting',
  since: Date.now(),
  attempts: 0,
})

type Listener = (event: DaemonEvent) => void
const listeners = new Set<Listener>()
export function onEvent(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

let source: EventSource | null = null
let retry: ReturnType<typeof setTimeout> | null = null

function setStatus(status: ConnectionStatus) {
  const current = connection.get()
  if (current.status === status) return
  connection.set({status, since: Date.now(), attempts: status === 'online' ? 0 : current.attempts})
}

let sessionsTimer: ReturnType<typeof setTimeout> | null = null
function refreshSessions() {
  if (sessionsTimer) return
  sessionsTimer = setTimeout(() => {
    sessionsTimer = null
    queries.invalidate('daemon')
  }, 250)
}

function dispatch(event: DaemonEvent) {
  if (event.type === 'state.changed' || event.type === 'session.recovered' || event.type === 'snapshot.created') {
    if (event.session) queries.invalidate(event.session)
  }
  // The session list (status, revision, busy) follows every command, throttled.
  if (event.type !== 'render' && event.type !== 'export') refreshSessions()
  listeners.forEach(l => l(event))
}

function scheduleReconnect() {
  if (retry) return
  const attempts = connection.get().attempts + 1
  connection.set(c => ({...c, attempts}))
  const delay = Math.min(10_000, 500 * 2 ** Math.min(attempts, 5))
  retry = setTimeout(() => {
    retry = null
    void connect()
  }, delay)
}

export async function connect() {
  source?.close()
  source = null
  try {
    await api.me()
  } catch (error) {
    const code = (error as {code?: string}).code
    setStatus(code === 'unauthorized' ? 'signed-out' : 'offline')
    if (code !== 'unauthorized') scheduleReconnect()
    return
  }
  const es = new EventSource('/v1/events')
  source = es
  es.addEventListener('hello', () => {
    const wasDown = connection.get().status !== 'online'
    setStatus('online')
    // Anything may have changed while we were away.
    if (wasDown) queries.invalidate()
  })
  for (const type of EVENT_TYPES) {
    es.addEventListener(type, message => {
      try {
        dispatch(JSON.parse((message as MessageEvent).data))
      } catch {
        /* ignore malformed */
      }
    })
  }
  es.onerror = () => {
    if (source !== es) return
    es.close()
    source = null
    setStatus('offline')
    scheduleReconnect()
  }
}

onApiFailure(error => {
  if (error.code === 'unauthorized') setStatus('signed-out')
  else if (error.code === 'daemon_unreachable' && connection.get().status === 'online') {
    setStatus('offline')
    void connect()
  }
})
