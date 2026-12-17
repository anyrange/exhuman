// Named snapshots: exact copies of the state to come back to.
import {GitCompare, RotateCcw, Trash2} from 'lucide-react'
import {useState} from 'react'
import {run} from '../../api/http.ts'
import {act} from '../../lib/edit.ts'
import {relativeTime} from '../../lib/format.ts'
import {useCommand} from '../../lib/query.ts'
import {Button, IconButton} from '../../ui/Button.tsx'
import {Empty} from '../../ui/Section.tsx'
import {toastError} from '../../ui/toast.ts'

interface Snap {
  name: string
  revision: number
  stateHash: string
  at: string
  note?: string
}
type Diff = {equal: boolean; diff: {path: string; from: unknown; to: unknown}[]}

const show = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v))

export function Snapshots({session}: {session: string}) {
  const {data} = useCommand(session, 'snapshot.list', {})
  const [name, setName] = useState('')
  const [diff, setDiff] = useState<{name: string; result: Diff} | null>(null)
  const snaps = (data?.snapshots ?? []) as Snap[]

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = name.trim() || `snapshot-${snaps.length + 1}`
    if (await act(session, 'snapshot.create', {name: n})) setName('')
  }
  const compare = async (snap: string) => {
    try {
      setDiff({name: snap, result: (await run('snapshot.diff', {name: snap}, {session})) as Diff})
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <div className="snapshots">
      <form className="inline-form" onSubmit={create}>
        <label htmlFor="snap-name" className="sr-only">
          Snapshot name
        </label>
        <input
          id="snap-name"
          value={name}
          placeholder={`snapshot-${snaps.length + 1}`}
          onChange={e => setName(e.target.value)}
          maxLength={64}
        />
        <Button type="submit" size="sm">
          Save snapshot
        </Button>
      </form>
      {!snaps.length && (
        <Empty title="No snapshots">
          Save one before trying something risky; restoring it is exact and can be undone.
        </Empty>
      )}
      <ul className="snap-list">
        {snaps.map(s => (
          <li key={s.name} className="snap">
            <div className="snap-main">
              <span className="snap-name">{s.name}</span>
              <span className="snap-meta">
                revision {s.revision}, {relativeTime(s.at)}
              </span>
            </div>
            <div className="snap-actions">
              <IconButton
                label={`Restore ${s.name}`}
                onClick={() => void act(session, 'snapshot.restore', {name: s.name})}
              >
                <RotateCcw size={14} />
              </IconButton>
              <IconButton label={`Compare ${s.name} with now`} onClick={() => void compare(s.name)}>
                <GitCompare size={14} />
              </IconButton>
              <IconButton
                label={`Delete ${s.name}`}
                onClick={() => {
                  if (confirm(`Delete snapshot "${s.name}"?`)) void act(session, 'snapshot.delete', {name: s.name})
                }}
              >
                <Trash2 size={14} />
              </IconButton>
            </div>
            {diff?.name === s.name && (
              <div className="snap-diff">
                {diff.result.equal ? (
                  <p className="muted">Identical to the current state.</p>
                ) : (
                  <table>
                    <caption className="sr-only">Differences from {s.name} to now</caption>
                    <thead>
                      <tr>
                        <th scope="col">Path</th>
                        <th scope="col">Snapshot</th>
                        <th scope="col">Now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diff.result.diff.map(d => (
                        <tr key={d.path}>
                          <td className="mono">{d.path}</td>
                          <td>{show(d.from)}</td>
                          <td>{show(d.to)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <Button size="sm" variant="quiet" onClick={() => setDiff(null)}>
                  Close comparison
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
