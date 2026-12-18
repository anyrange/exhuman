// Signing in to the daemon that serves this page. `exh ui --next` opens the page with a one-time code
// in the URL fragment. It is exchanged for an HttpOnly cookie before anything connects; the socket's
// upgrade request then carries that cookie. The daemon's token never reaches the browser.
import * as Effect from 'effect/Effect'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'

export type Access = 'granted' | 'signedOut'

class DaemonUnreachable extends Schema.TaggedError<DaemonUnreachable>()('DaemonUnreachable', {}) {}

let pendingCode: string | undefined

/** What a sign-in link asks for, or undefined when the fragment is not one. */
export const parseSignInLink = (hash: string) => {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const code = params.get('login')
  if (code === null) return undefined
  return {code, session: params.get('session') ?? undefined}
}

/** Keep the code in memory and take it out of the address bar and the history. */
export const openSignInLink = () => {
  const link = parseSignInLink(window.location.hash)
  if (link !== undefined) {
    pendingCode = link.code
    const base = import.meta.env.BASE_URL
    const path = link.session === undefined ? base : `${base}s/${encodeURIComponent(link.session)}`
    window.history.replaceState(null, '', `${path}${window.location.search}`)
  }
  // A second link opened in this tab only changes the fragment, which loads nothing by itself.
  window.addEventListener('hashchange', () => {
    if (parseSignInLink(window.location.hash) !== undefined) window.location.reload()
  })
}

const ask = (path: string, init?: RequestInit) =>
  Effect.tryPromise({
    try: signal => fetch(path, {credentials: 'same-origin', signal, ...init}),
    catch: () => new DaemonUnreachable(),
  })

/** Redeem a code when the page came with one, then ask who we are. Waits for a daemon that is down. */
export const signIn: Effect.Effect<Access> = Effect.gen(function* () {
  if (pendingCode !== undefined) {
    const body = JSON.stringify({code: pendingCode})
    yield* ask('/v1/ui/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body})
    pendingCode = undefined
  }
  // A used or expired code is no reason to stop: the cookie from last time may still be good.
  const me = yield* ask('/v1/ui/me')
  if (me.status === 401) return 'signedOut'
  if (!me.ok) return yield* new DaemonUnreachable()
  return 'granted'
}).pipe(Effect.retry(Schedule.spaced('2 seconds')), Effect.orDie)
