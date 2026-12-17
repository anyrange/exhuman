// The session menu in the top bar: switch, and the current session's actions.
import {ChevronDown, Plus} from 'lucide-react'
import {useRef} from 'react'
import {openSession, sessionHref} from '../../lib/route.ts'
import {useSessions} from '../../lib/use-session.ts'
import {relativeTime} from '../../lib/format.ts'
import {StatusDot} from './StatusDot.tsx'

export function SessionSwitcher({current}: {current: string | null}) {
  const {data} = useSessions()
  const menu = useRef<HTMLDivElement>(null)
  const info = data?.find(s => s.name === current)
  const close = () => menu.current?.hidePopover()
  return (
    <>
      <button type="button" className="switcher" popoverTarget="session-menu" aria-haspopup="menu">
        {info ? <StatusDot info={info} /> : null}
        <span className="switcher-name">{current ?? 'Characters'}</span>
        {info?.characterName && <span className="switcher-sub">{info.characterName}</span>}
        <ChevronDown size={14} aria-hidden />
      </button>
      <div id="session-menu" ref={menu} popover="auto" className="popover session-menu" role="menu">
        <p className="popover-title">Sessions</p>
        <ul>
          {(data ?? []).map(s => (
            <li key={s.name}>
              <a
                role="menuitem"
                href={sessionHref(s.name)}
                className={s.name === current ? 'is-current' : undefined}
                onClick={close}
              >
                <StatusDot info={s} />
                <span className="session-menu-name">{s.name}</span>
                <span className="session-menu-meta">{s.characterName ?? s.preset}</span>
                <span className="session-menu-time">{relativeTime(s.lastUsed ?? s.createdAt)}</span>
              </a>
            </li>
          ))}
        </ul>
        <button
          type="button"
          role="menuitem"
          className="session-menu-new"
          onClick={() => {
            close()
            openSession(null)
          }}
        >
          <Plus size={14} aria-hidden /> New or open character…
        </button>
      </div>
    </>
  )
}
