import type {Session} from '../../src/daemon/session.ts'

/** Run a function in a live session's engine page, where `window.exh*` are the engine's debugging handles. */
export function inPage<T>(session: Session, fn: () => T | Promise<T>): Promise<T> {
  const {page} = session as unknown as {page: {evaluate: (fn: () => T | Promise<T>) => Promise<T>}}
  return page.evaluate(fn)
}
