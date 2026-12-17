import clsx from 'clsx'
import type {SessionInfo} from '../../api/types.ts'

const LABEL: Record<string, string> = {
  ready: 'Ready',
  busy: 'Working',
  parked: 'Parked',
  crashed: 'Crashed',
  starting: 'Starting',
  closed: 'Closed',
}

export function sessionState(info: Pick<SessionInfo, 'status' | 'busy'>): string {
  return info.status === 'ready' && info.busy ? 'busy' : info.status
}

export function StatusDot({info, withLabel}: {info: Pick<SessionInfo, 'status' | 'busy'>; withLabel?: boolean}) {
  const state = sessionState(info)
  return (
    <span className={clsx('status', `status-${state}`)} title={LABEL[state]}>
      <span className="status-dot" aria-hidden />
      {withLabel ? <span>{LABEL[state]}</span> : <span className="sr-only">{LABEL[state]}</span>}
    </span>
  )
}
