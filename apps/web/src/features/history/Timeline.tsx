// The left rail: what is happening (activity), what can be undone (history),
// and named snapshots.
import clsx from 'clsx'
import {useState} from 'react'
import {ActivityFeed} from '../activity/ActivityFeed.tsx'
import {HistoryList} from './HistoryList.tsx'
import {Snapshots} from './Snapshots.tsx'

const TABS = [
  {id: 'activity', label: 'Activity'},
  {id: 'history', label: 'History'},
  {id: 'snapshots', label: 'Snapshots'},
] as const

export function Timeline({session}: {session: string}) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('activity')
  return (
    <aside className="rail" aria-label="Session timeline">
      <div className="rail-tabs" role="tablist">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`rail-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="rail-panel"
            className={clsx('rail-tab', tab === t.id && 'is-on')}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="rail-panel" role="tabpanel" id="rail-panel" aria-labelledby={`rail-${tab}`}>
        {tab === 'activity' && <ActivityFeed session={session} />}
        {tab === 'history' && <HistoryList session={session} />}
        {tab === 'snapshots' && <Snapshots session={session} />}
      </div>
    </aside>
  )
}
