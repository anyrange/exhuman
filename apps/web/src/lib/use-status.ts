// daemon.status with GPU and setup checks; fetched on demand (it can take a moment).
import {run} from '../api/http.ts'
import {useQuery} from './query.ts'

export interface DaemonStatus {
  pid: number
  version?: string
  uptimeSeconds: number
  home: string
  viewers?: number
  engine: {url: string; gpuMode: string; viteMs: number; browserMs: number; chromeVersion?: string} | null
  gpu?: {renderer?: string; vendor?: string; gpuMode?: string; error?: string}
  setup?: {
    ready: boolean
    root?: string
    missing?: string[]
    error?: string
    tools?: {python: string | null; decoder: string}
  }
  sessions: {name: string; status: string; revision: number}[]
  idleShutdownSeconds: number
  sessionIdleSeconds: number
}

/** `setup: false` skips the character-file check, which can take a second. */
export function useDaemonStatus(enabled = true, setup = true) {
  return useQuery<DaemonStatus>(
    enabled ? `status|daemon.status|${setup}` : null,
    'status',
    () => run('daemon.status', {gpu: true, setup}) as unknown as Promise<DaemonStatus>,
  )
}
