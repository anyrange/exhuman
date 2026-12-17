// A small server-state cache: queries keyed by string, grouped by a scope
// (a session name, or "daemon"), deduplicated while in flight, kept while
// refetching (no flicker), and invalidated by daemon events (events.ts) —
// never mutated by hand. Components read with useQuery.
import {useCallback, useEffect, useSyncExternalStore} from 'react'
import {ApiError} from '../api/http.ts'
import {run} from '../api/http.ts'
import type {CommandInput, CommandName, CommandOutput} from '../api/spec.ts'

export interface QueryState<T> {
  data?: T | undefined
  error?: ApiError | undefined
  loading: boolean
  /** True while a request runs (also when stale data is shown). */
  fetching: boolean
  updatedAt: number
}

interface Entry {
  state: QueryState<unknown>
  scope: string
  fetcher: () => Promise<unknown>
  inflight: Promise<void> | null
  stale: boolean
  listeners: Set<() => void>
}

const EMPTY: QueryState<never> = {loading: true, fetching: false, updatedAt: 0}

export class QueryCache {
  private entries = new Map<string, Entry>()

  private entry(key: string, scope: string, fetcher: () => Promise<unknown>): Entry {
    let e = this.entries.get(key)
    if (!e) {
      e = {state: EMPTY, scope, fetcher, inflight: null, stale: true, listeners: new Set()}
      this.entries.set(key, e)
    }
    e.fetcher = fetcher
    return e
  }

  private update(e: Entry, patch: Partial<QueryState<unknown>>) {
    e.state = {...e.state, ...patch}
    e.listeners.forEach(l => l())
  }

  snapshot(key: string): QueryState<unknown> {
    return this.entries.get(key)?.state ?? EMPTY
  }

  subscribe(key: string, scope: string, fetcher: () => Promise<unknown>, listener: () => void): () => void {
    const e = this.entry(key, scope, fetcher)
    e.listeners.add(listener)
    if (e.stale) void this.fetch(key)
    return () => {
      e.listeners.delete(listener)
    }
  }

  fetch(key: string): Promise<void> {
    const e = this.entries.get(key)
    if (!e) return Promise.resolve()
    if (e.inflight) {
      // A refetch requested mid-flight runs once more afterwards.
      e.stale = true
      return e.inflight
    }
    e.stale = false
    this.update(e, {fetching: true})
    e.inflight = e
      .fetcher()
      .then(
        data => this.update(e, {data, error: undefined, loading: false, fetching: false, updatedAt: Date.now()}),
        error =>
          this.update(e, {
            error: error instanceof ApiError ? error : new ApiError({code: 'internal', message: String(error)}, 0),
            loading: false,
            fetching: false,
          }),
      )
      .finally(() => {
        e.inflight = null
        if (e.stale && e.listeners.size) void this.fetch(key)
      })
    return e.inflight
  }

  /** Mark matching queries stale; the ones on screen refetch at once. */
  invalidate(scope?: string) {
    for (const [key, e] of this.entries) {
      if (scope !== undefined && e.scope !== scope) continue
      e.stale = true
      if (e.listeners.size) void this.fetch(key)
    }
  }

  /** Forget a scope entirely (a closed or deleted session). */
  drop(scope: string) {
    for (const [key, e] of this.entries) if (e.scope === scope && !e.listeners.size) this.entries.delete(key)
  }
}

export const queries = new QueryCache()

/** Subscribe to one query. `key: null` disables it. */
export function useQuery<T>(
  key: string | null,
  scope: string,
  fetcher: () => Promise<T>,
): QueryState<T> & {refetch: () => void} {
  const subscribe = useCallback(
    (listener: () => void) => (key ? queries.subscribe(key, scope, fetcher, listener) : () => {}),
    // The fetcher is a closure over the key's inputs; the key identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, scope],
  )
  const state = useSyncExternalStore(subscribe, () => (key ? queries.snapshot(key) : EMPTY)) as QueryState<T>
  useEffect(() => {
    if (key && queries.snapshot(key) === EMPTY) void queries.fetch(key)
  }, [key])
  return {
    ...state,
    refetch: () => {
      if (key) void queries.fetch(key)
    },
  }
}

/** A read-only command of one session, refreshed whenever that session changes. */
export function useCommand<N extends CommandName>(
  session: string | null | undefined,
  command: N,
  input: CommandInput<N>,
  enabled = true,
) {
  const key = session && enabled ? `${session}|${command}|${JSON.stringify(input)}` : null
  return useQuery<CommandOutput<N>>(
    key,
    session ?? '',
    () => run(command, input, {session: session!}) as Promise<CommandOutput<N>>,
  )
}
