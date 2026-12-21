import {web} from './host.ts'

/** The page's Companion connection, installed by the desktop pairing code (dropped in exhuman). */
export interface CompanionClient {
  connected?: boolean
  /** Versions of the Companion services (content.ts reads `packages`). */
  services: {packages?: unknown}
  enabled(key: string): boolean
  backend(key: string): string | null | undefined
  ensure(key: string, options: {signal?: AbortSignal | null; interactive?: boolean}): Promise<boolean>
  request(key: string, url: string, options: RequestInit): Promise<Response>
}
/** What a worker last heard from its page about each Companion backend. */
type CompanionState = Record<string, {available: boolean; backend: string | null} | undefined>
/** A worker's request to its page: a fetch when `url` is set, otherwise an ensure. */
interface CompanionRequest {
  key: string
  interactive: boolean
  url?: string
  init?: RequestInit
}
/**
 * This module runs in the page and in dedicated workers, so it is checked with both the DOM and
 * the WebWorker library; these name the members it uses from each global scope.
 */
interface WorkerScope {
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
    options?: boolean | AddEventListenerOptions,
  ): void
  postMessage(message: unknown, transfer: Transferable[]): void
}
declare const self: WorkerScope
declare const window: EventTarget
declare const DedicatedWorkerGlobalScope: new () => object

// Keep the same entry points in the desktop editor, the web page and its
// dedicated bake workers. Only the page owns credentials and can pair.
let client: CompanionClient | undefined
export function currentCompanion(): CompanionClient | undefined {
  return client
}
export function installCompanion(connection: CompanionClient | undefined): void {
  client = connection
}
const worker = web && typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope
let state: CompanionState = {}
const clothKeys = ['cloth', 'garment']
const cancelled = (): DOMException => new DOMException('Companion connection cancelled.', 'AbortError')

export function companionEnabled(key: string): boolean {
  if (!web) return true
  return worker ? !!state[key]?.available : !!client?.enabled(key)
}

export function companionBackend(key: string): string | null {
  return (worker ? state[key]?.backend : client?.backend(key)) ?? null
}

export function ensureCompanion(
  key: string,
  {signal, interactive = true}: {signal?: AbortSignal | null; interactive?: boolean} = {},
): Promise<boolean> {
  if (!web) return Promise.resolve(true)
  if (signal?.aborted) return Promise.resolve(false)
  if (worker) return (ask({key, interactive}, signal) as Promise<boolean>).catch(() => false)
  return client!.ensure(key, {signal, interactive})
}

export async function localFetch(
  key: string,
  url: string,
  options: RequestInit = {},
  {interactive = true}: {interactive?: boolean} = {},
): Promise<Response> {
  if (!web) return fetch(url, options)
  const {signal, ...init} = options
  signal?.throwIfAborted()
  if (worker) return ask({key, url, init, interactive}, signal) as Promise<Response>
  if (!(await ensureCompanion(key, {signal, interactive}))) throw cancelled()
  signal?.throwIfAborted()
  return client!.request(key, url, options)
}

// The preview worker can only ask its own window for cloth jobs. Transfer
// the progress stream back to the worker without buffering a whole bake.
const tag = 'humanoit-companion'
if (worker)
  self.addEventListener(
    'message',
    event => {
      if (event.data?.type !== tag) return
      event.stopImmediatePropagation()
      state = event.data.state
    },
    true,
  )

function ask(request: CompanionRequest, signal?: AbortSignal | null): Promise<Response | boolean> {
  return new Promise<Response | boolean>((resolve, reject) => {
    const {port1, port2} = new MessageChannel()
    function close() {
      signal?.removeEventListener('abort', abort)
      port1.close()
    }
    function abort() {
      port1.postMessage('cancel')
      close()
      reject(cancelled())
    }
    signal?.addEventListener('abort', abort, {once: true})
    port1.onmessage = ({data}) => {
      close()
      state = data.state
      if (data.error) return reject(data.cancelled ? cancelled() : Error(data.error))
      resolve(request.url ? new Response(data.body, data.response) : data.ok)
    }
    self.postMessage({type: tag, ...request}, [port2])
  })
}

export function attachCompanionWorker(
  target: Worker,
  {interactive = () => true, signal}: {interactive?: () => boolean; signal?: AbortSignal} = {},
): void {
  if (!web || signal?.aborted) return
  const snapshot = () =>
    Object.fromEntries(
      clothKeys.map(key => [
        key,
        {
          available: companionEnabled(key),
          backend: companionBackend(key),
        },
      ]),
    )
  const update = () => target.postMessage({type: tag, state: snapshot()})
  update()
  window.addEventListener('humanoit-companion-changed', update, {signal})
  target.addEventListener(
    'message',
    async event => {
      if (event.data?.type !== tag) return
      event.stopImmediatePropagation()
      const [port] = event.ports
      const {key, url, init} = event.data
      const controller = new AbortController()
      port.onmessage = () => controller.abort()
      const job = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
      const options = {interactive: !!event.data.interactive && interactive(), signal: job}
      try {
        if (!clothKeys.includes(key)) throw cancelled()
        if (!url) {
          const ok = await ensureCompanion(key, options)
          port.postMessage({ok, state: snapshot()})
        } else {
          const result = await localFetch(key, url, {...init, signal: job}, options)
          const {status, body, headers} = result
          port.postMessage({state: snapshot(), body, response: {status, headers: [...headers]}}, body ? [body] : [])
        }
      } catch (e) {
        port.postMessage({
          state: snapshot(),
          error: (e as Error).message,
          cancelled: (e as Error).name === 'AbortError',
        })
      } finally {
        port.close()
      }
    },
    {capture: true, signal},
  )
}
