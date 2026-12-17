// Hash routes: #/ (session picker) and #/s/<session> (deep link to a session).
import {useSyncExternalStore} from 'react'

export interface Route {
  session: string | null
}

export function parseRoute(hash: string): Route {
  const match = /^#\/s\/([^/?#]+)/.exec(hash)
  return {session: match ? decodeURIComponent(match[1]!) : null}
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  return parseRoute(hash)
}

export function sessionHref(name: string): string {
  return `#/s/${encodeURIComponent(name)}`
}

export function openSession(name: string | null) {
  window.location.hash = name ? sessionHref(name) : '#/'
}
