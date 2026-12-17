// The inspector: one panel per area, each built from the daemon's own
// *.params / catalog commands rather than hard-coded control lists.
import clsx from 'clsx'
import {useEffect, useState} from 'react'
import {useStore} from '../../lib/store.ts'
import {lastAgentChange} from '../activity/activity.ts'
import {BodyPanel} from './BodyPanel.tsx'
import {ClothingPanel} from './ClothingPanel.tsx'
import {tabForPath} from './data.ts'
import {ExportPanel} from './ExportPanel.tsx'
import {FacePanel} from './FacePanel.tsx'
import {HairPanel} from './HairPanel.tsx'
import {LookPanel} from './LookPanel.tsx'
import {PosePanel} from './PosePanel.tsx'
import {ScenePanel} from './ScenePanel.tsx'

const TABS = [
  {id: 'body', label: 'Body', Panel: BodyPanel},
  {id: 'face', label: 'Face', Panel: FacePanel},
  {id: 'look', label: 'Skin & eyes', Panel: LookPanel},
  {id: 'hair', label: 'Hair', Panel: HairPanel},
  {id: 'clothing', label: 'Clothing', Panel: ClothingPanel},
  {id: 'pose', label: 'Pose', Panel: PosePanel},
  {id: 'scene', label: 'Scene', Panel: ScenePanel},
  {id: 'export', label: 'Export', Panel: ExportPanel},
] as const

type TabId = (typeof TABS)[number]['id']

export function Inspector({session}: {session: string}) {
  const [tab, setTab] = useState<TabId>(() => (sessionStorage.getItem('exh.tab') as TabId) || 'body')
  useEffect(() => sessionStorage.setItem('exh.tab', tab), [tab])
  const change = useStore(lastAgentChange)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!change) return
    const t = setTimeout(() => tick(n => n + 1), 10_000)
    return () => clearTimeout(t)
  }, [change])
  const touched = new Set(
    change && change.session === session && Date.now() - change.at < 10_000 ? change.changed.map(tabForPath) : [],
  )
  const Panel = TABS.find(t => t.id === tab)!.Panel

  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="inspector-tabs" role="tablist" aria-orientation="vertical">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="inspector-panel"
            tabIndex={tab === t.id ? 0 : -1}
            className={clsx('inspector-tab', tab === t.id && 'is-on')}
            onClick={() => setTab(t.id)}
            onKeyDown={e => {
              const next =
                e.key === 'ArrowDown'
                  ? TABS[(i + 1) % TABS.length]
                  : e.key === 'ArrowUp'
                    ? TABS[(i - 1 + TABS.length) % TABS.length]
                    : null
              if (next) {
                e.preventDefault()
                setTab(next.id)
                document.getElementById(`tab-${next.id}`)?.focus()
              }
            }}
          >
            {t.label}
            {touched.has(t.id) && <span className="agent-mark" title="Just changed by an agent" />}
          </button>
        ))}
      </div>
      <div className="inspector-panel" role="tabpanel" id="inspector-panel" aria-labelledby={`tab-${tab}`}>
        <Panel session={session} />
      </div>
    </aside>
  )
}
