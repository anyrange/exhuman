/**
 * Minimal opt-in entry script wired alongside `src/host/boot.ts` in `packages/engine/index.html`.
 *
 * When the daemon boots a page with `EXH_ENGINE_RPC=1`, it injects `window.__EXH_ENGINE_RPC__`
 * via Playwright `addInitScript` (never in the URL). This script reads and immediately deletes
 * that one-time bootstrap object, waits for `boot.ts` to signal `data-ready="true"`, and dials
 * the daemon's authenticated local Effect RPC WebSocket.
 *
 * When `window.__EXH_ENGINE_RPC__` is absent (default path or `EXH_ENGINE_HOST=1` without RPC),
 * this module does nothing at all.
 */
import {ENGINE_PROTOCOL, EngineTransportBootstrap} from '@exhuman/contracts'
import * as Exit from 'effect/Exit'
import * as Schema from 'effect/Schema'
import {
  createWindowBackend,
  startEngineTransport,
  type EnginePageWindow,
  type EngineTransportHandle,
} from './transport.ts'

export interface EngineTransportStatus {
  readonly connected: boolean
  readonly protocol: typeof ENGINE_PROTOCOL
  readonly url: string
  readonly error?: string
  readonly close: () => Promise<void>
}

interface TransportBootstrapWindow extends Window, EnginePageWindow {
  __EXH_ENGINE_RPC__?: unknown
  exhTransport?: EngineTransportStatus
}

const decodeBootstrap = Schema.decodeUnknownExit(EngineTransportBootstrap)

function takeBootstrap(win: TransportBootstrapWindow): EngineTransportBootstrap | null {
  const raw = win.__EXH_ENGINE_RPC__
  if (raw === undefined) return null
  try {
    delete win.__EXH_ENGINE_RPC__
  } catch {
    win.__EXH_ENGINE_RPC__ = undefined
  }
  const exit = decodeBootstrap(raw)
  return Exit.isSuccess(exit) ? exit.value : null
}

function bootFailureText(): string | null {
  const loading = document.querySelector('#loading h2')
  if (loading && /could not open/i.test(loading.textContent ?? '')) {
    return document.querySelector('#loading span')?.textContent || loading.textContent || 'Boot failed.'
  }
  const pack = document.querySelector('.pack-message')
  if (pack) return (pack.textContent ?? '').trim().slice(0, 300) || 'Local character data required.'
  return null
}

function waitForHostReady(win: TransportBootstrapWindow): Promise<void> {
  if (document.documentElement.dataset.ready === 'true' && win.exh && win.exhuman) {
    return Promise.resolve()
  }
  const failed = bootFailureText()
  if (failed !== null) {
    return Promise.reject(new Error(failed))
  }
  return new Promise<void>((resolve, reject) => {
    const check = () => {
      if (document.documentElement.dataset.ready === 'true' && win.exh && win.exhuman) {
        cleanup()
        resolve()
        return true
      }
      const err = bootFailureText()
      if (err !== null) {
        cleanup()
        reject(new Error(err))
        return true
      }
      return false
    }

    const attrObserver = new MutationObserver(() => {
      check()
    })
    const domObserver = new MutationObserver(() => {
      check()
    })
    const cleanup = () => {
      attrObserver.disconnect()
      domObserver.disconnect()
    }

    attrObserver.observe(document.documentElement, {attributes: true, attributeFilter: ['data-ready']})
    const root = document.querySelector('#app') ?? document.body
    if (root) domObserver.observe(root, {childList: true, subtree: true})
    check()
  })
}

async function startIfConfigured(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const win = window as TransportBootstrapWindow
  const bootstrap = takeBootstrap(win)
  if (!bootstrap) return

  let handle: EngineTransportHandle | null = null
  try {
    await waitForHostReady(win)
    handle = await startEngineTransport({
      bootstrap,
      backend: createWindowBackend(win),
      onDisconnect: () => {
        if (win.exhTransport) {
          win.exhTransport = {...win.exhTransport, connected: false}
        }
      },
    })
    win.exhTransport = {
      connected: true,
      protocol: handle.protocol,
      url: handle.url,
      close: () => handle?.close() ?? Promise.resolve(),
    }
    win.addEventListener(
      'pagehide',
      () => {
        void handle?.close()
      },
      {once: true},
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    win.exhTransport = {
      connected: false,
      protocol: bootstrap.protocol,
      url: bootstrap.url,
      error: message,
      close: () => handle?.close() ?? Promise.resolve(),
    }
    console.error('[exh-engine-rpc]', message)
  }
}

if (typeof document !== 'undefined' && document.querySelector('#app[data-entry="headless"]')) {
  void startIfConfigured()
}
