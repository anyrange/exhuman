// A minimal observable value for client-only state (connection, activity,
// toasts). Server state lives in the query cache (query.ts).
import {useSyncExternalStore} from 'react'

export class Store<T> {
  private value: T
  private listeners = new Set<() => void>()
  constructor(value: T) {
    this.value = value
  }
  get = (): T => this.value
  set(next: T | ((current: T) => T)) {
    const value = typeof next === 'function' ? (next as (current: T) => T)(this.value) : next
    if (Object.is(value, this.value)) return
    this.value = value
    this.listeners.forEach(l => l())
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get)
}
