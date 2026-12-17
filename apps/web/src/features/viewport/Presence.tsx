// "An agent just did this": a short-lived note over the viewport when a change
// comes from the CLI or MCP rather than this UI.
import {useEffect, useState} from 'react'
import {clientName} from '../../lib/format.ts'
import {useStore} from '../../lib/store.ts'
import {lastAgentChange} from '../activity/activity.ts'

export function Presence({session}: {session: string}) {
  const change = useStore(lastAgentChange)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!change) return
    const t = setTimeout(() => tick(n => n + 1), 6000)
    return () => clearTimeout(t)
  }, [change])
  if (!change || change.session !== session || Date.now() - change.at > 6000) return null
  return (
    <div className="presence" role="status">
      <span className="presence-who">{clientName(change.client)}</span>
      <span className="mono">{change.command}</span>
      {change.changed.length > 0 && (
        <span className="presence-what">
          {change.changed.slice(0, 2).join(', ')}
          {change.changed.length > 2 ? ` +${change.changed.length - 2}` : ''}
        </span>
      )}
    </div>
  )
}
