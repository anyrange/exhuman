// Shared data hooks for the inspector panels.
import {api, run} from '../../api/http.ts'
import type {CommandInput} from '../../api/spec.ts'
import {useQuery} from '../../lib/query.ts'
import {useStore} from '../../lib/store.ts'
import {lastAgentChange} from '../activity/activity.ts'

type Kind = NonNullable<CommandInput<'catalog.list'>['kind']>

/** One catalog (ids for pickers). Catalogs do not change with edits, so they are not refetched on every change. */
export function useCatalog<T = {id: string; name?: string}>(session: string, kind: Kind) {
  const q = useQuery<Record<string, T[]>>(
    `${session}#catalog|${kind}`,
    `${session}#catalog`,
    () => run('catalog.list', {kind}, {session}) as Promise<Record<string, T[]>>,
  )
  return q.data?.[kind] ?? []
}

/** The full editor state (~20 KB), for the few values no params command reports. */
export function useSessionState(session: string) {
  return useQuery<Record<string, any>>(`${session}|state`, session, () => api.state(session))
}

const FLASH_MS = 4000

/** True for a few seconds after an agent (not this UI) changed one of these state paths. */
export function useAgentTouched(session: string, match: (path: string) => boolean): boolean {
  const change = useStore(lastAgentChange)
  if (!change || change.session !== session || Date.now() - change.at > FLASH_MS) return false
  return change.changed.some(match)
}

/** Which inspector tab a changed state path belongs to. */
export function tabForPath(path: string): string | null {
  const [top, second = ''] = path.split('.')
  if (top === 'targets' || top === 'detail' || top === 'ranges') return 'body'
  if (top === 'wardrobe') return 'clothing'
  if (['pose', 'amount', 'correctives', 'angles', 'translations', 'digits', 'poseOffsets', 'poseGround'].includes(top!))
    return 'pose'
  if (top === 'head') return second === 'lashes' ? 'hair' : 'face'
  if (top === 'attachments' && second === 'groom') return 'hair'
  if (top === 'look') {
    if (/^(hair|groom|brow|creatorLashes)/.test(second)) return 'hair'
    if (second === 'clothing') return 'clothing'
    if (/^(light|backdrop|floor|exposure|key|fill|edge|ambient|rim)/.test(second)) return 'scene'
    return 'look'
  }
  return null
}
