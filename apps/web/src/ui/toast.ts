// Transient messages: errors from the daemon (with their hint) and confirmations.
import {ApiError} from '../api/http.ts'
import {Store} from '../lib/store.ts'

export interface Toast {
  id: number
  tone: 'error' | 'info'
  title: string
  detail?: string | undefined
}

let seq = 0
export const toasts = new Store<Toast[]>([])

export function dismiss(id: number) {
  toasts.set(list => list.filter(t => t.id !== id))
}

export function toast(title: string, detail?: string, tone: Toast['tone'] = 'info') {
  const id = ++seq
  toasts.set(list => [...list.slice(-3), {id, tone, title, detail}])
  setTimeout(() => dismiss(id), tone === 'error' ? 9000 : 3500)
}

export function toastError(error: unknown) {
  if (error instanceof ApiError) toast(error.message, error.hint, 'error')
  else toast(String((error as Error)?.message ?? error), undefined, 'error')
}
