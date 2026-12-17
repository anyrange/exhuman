// #/ — every session with its live status, and a form to open a new one.
import {ArrowUpRight, Trash2} from 'lucide-react'
import {act} from '../../lib/edit.ts'
import {relativeTime} from '../../lib/format.ts'
import {sessionHref} from '../../lib/route.ts'
import {useSessions} from '../../lib/use-session.ts'
import {IconButton} from '../../ui/Button.tsx'
import {Empty} from '../../ui/Section.tsx'
import {SetupNotice} from '../status/SetupNotice.tsx'
import {NewSession} from './NewSession.tsx'
import {StatusDot, sessionState} from './StatusDot.tsx'

export function Home() {
  const {data, loading} = useSessions()
  const sessions = data ?? []
  return (
    <main className="home">
      <div className="home-inner">
        <SetupNotice />
        <section className="home-list" aria-labelledby="home-sessions">
          <h1 id="home-sessions" className="home-title">
            Characters
          </h1>
          <p className="home-lead">
            Each session is one live character in the daemon. Agents using <code>exh</code> or MCP edit the same
            sessions you see here.
          </p>
          {!loading && !sessions.length && (
            <Empty title="No sessions yet">
              Open a new character on the right, or from a terminal:{' '}
              <code>exh --session hero session.open --preset asian</code>
            </Empty>
          )}
          {sessions.length > 0 && (
            <table className="sessions-table">
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  <th scope="col">Character</th>
                  <th scope="col">State</th>
                  <th scope="col" className="num">
                    Revision
                  </th>
                  <th scope="col">Last used</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map(s => (
                  <tr key={s.name}>
                    <td>
                      <a className="sessions-name" href={sessionHref(s.name)}>
                        {s.name}
                      </a>
                    </td>
                    <td>{s.characterName ?? '—'}</td>
                    <td>
                      <StatusDot info={s} withLabel />
                      {sessionState(s) === 'crashed' && s.crashReason ? (
                        <span className="sessions-why">{s.crashReason}</span>
                      ) : null}
                    </td>
                    <td className="num">{s.revision}</td>
                    <td>{relativeTime(s.lastUsed ?? s.createdAt)}</td>
                    <td className="sessions-actions">
                      <a className="btn btn-sm btn-quiet" href={sessionHref(s.name)}>
                        <span>Open</span>
                        <ArrowUpRight size={13} aria-hidden />
                      </a>
                      <IconButton
                        label={`Delete ${s.name}`}
                        onClick={() => {
                          if (
                            confirm(`Delete session "${s.name}" with its history and snapshots? This cannot be undone.`)
                          )
                            void act(s.name, 'session.close', {name: s.name, forget: true})
                        }}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <NewSession />
      </div>
    </main>
  )
}
