import type {LiveSession} from '../../src/services/LiveSession.ts'

/** Run a function in a live session's engine page, where `window.exh*` are the engine's debugging handles. */
export function inPage<T>(session: LiveSession, fn: () => T | Promise<T>): Promise<T> {
  const page = session.page()
  if (page === null) throw new Error(`Session "${session.name}" has no page.`)
  return page.evaluate(fn)
}
