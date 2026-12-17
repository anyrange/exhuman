// The session list and the current session's info, as cached queries.
import {api} from '../api/http.ts'
import type {SessionInfo} from '../api/types.ts'
import {useQuery} from './query.ts'

export function useSessions() {
  return useQuery<SessionInfo[]>('daemon|sessions', 'daemon', api.sessions)
}

export function useSessionInfo(name: string | null): SessionInfo | undefined {
  const {data} = useSessions()
  return name ? data?.find(s => s.name === name) : undefined
}
