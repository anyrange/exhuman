// Watch your agent work: every command that reaches this session, from any
// client, as it happens, with what it changed or why it failed.
import clsx from 'clsx'
import {useState} from 'react'
import {clientName, clockTime, inputSummary, isAgent} from '../../lib/format.ts'
import {useStore} from '../../lib/store.ts'
import {Toggle} from '../../ui/Fields.tsx'
import {Empty} from '../../ui/Section.tsx'
import {activity, type ActivityItem} from './activity.ts'

// The daemon prunes large values to `<array 8485 chars>`; those say nothing to
// a person, so such a row shows only the path that changed.
const BLOB = /^<(array|object|string) \d+ chars>$/
const opaque = (v: unknown) => typeof v === 'string' && BLOB.test(v)
const brief = (v: unknown) => {
  const text = v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v)
  return text.length > 28 ? text.slice(0, 27) + '…' : text
}

function DiffRow({d}: {d: {path: string; from: unknown; to: unknown}}) {
  if (opaque(d.from) || opaque(d.to))
    return (
      <li>
        <span className="mono">{d.path}</span> <span className="muted">updated</span>
      </li>
    )
  return (
    <li>
      <span className="mono">{d.path}</span> {brief(d.from)} → {brief(d.to)}
    </li>
  )
}

function Entry({item}: {item: ActivityItem}) {
  if (item.type !== 'command') {
    const text =
      item.type === 'session.crashed'
        ? `Session crashed: ${item.reason}`
        : item.type === 'session.opened'
          ? 'Session opened'
          : 'Session closed'
    return (
      <li className={clsx('act act-session', item.type === 'session.crashed' && 'is-error')}>
        <span className="act-time">{clockTime(item.at)}</span>
        <span>{text}</span>
      </li>
    )
  }
  return (
    <li className={clsx('act', !item.ok && 'is-error', isAgent(item.client) && 'is-agent', item.readOnly && 'is-read')}>
      <div className="act-head">
        <span className="act-who">{clientName(item.client)}</span>
        <span className="mono act-command">{item.command}</span>
        {item.steps && item.steps > 1 ? (
          <span className="act-steps" title="One drag, one undo step">
            {item.steps} updates
          </span>
        ) : null}
        <span className="act-time" title={`${item.ms} ms`}>
          {clockTime(item.at)}
        </span>
      </div>
      {inputSummary(item.input) && <p className="act-input mono">{inputSummary(item.input, 140)}</p>}
      {item.error && (
        <p className="act-error">
          {item.error.message}
          {item.error.hint ? <span className="act-hint"> {item.error.hint}</span> : null}
        </p>
      )}
      {item.diff && item.diff.length > 0 && (
        <ul className="act-diff">
          {item.diff.slice(0, 4).map(d => (
            <DiffRow key={d.path} d={d} />
          ))}
          {item.diff.length > 4 && <li className="muted">+{item.diff.length - 4} more</li>}
        </ul>
      )}
      {item.ok && !item.readOnly && item.changed && !item.changed.length && (
        <p className="muted act-input">No change</p>
      )}
    </li>
  )
}

export function ActivityFeed({session}: {session: string}) {
  const all = useStore(activity)
  const [reads, setReads] = useState(false)
  const items = all.filter(
    i => i.session === session && (reads || i.type !== 'command' || !i.readOnly || !i.ok || i.client !== 'web'),
  )
  return (
    <div className="activity">
      <div className="activity-filter">
        <Toggle label="Include this window's reads" checked={reads} onChange={setReads} />
      </div>
      {!items.length && (
        <Empty title="Waiting for activity">
          Commands from this window, the CLI and MCP agents appear here as they run. Try{' '}
          <code>exh --session {session} hair.color '#6b3b2a'</code>.
        </Empty>
      )}
      <ol className="act-list" aria-live="polite" aria-label="Activity, newest first">
        {items.map(i => (
          <Entry key={i.id} item={i} />
        ))}
      </ol>
    </div>
  )
}
