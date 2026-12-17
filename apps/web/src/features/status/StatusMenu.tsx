// Daemon, GPU and setup state, from daemon.status.
import clsx from 'clsx'
import {useState} from 'react'
import {connection} from '../../api/events.ts'
import {useStore} from '../../lib/store.ts'
import {useDaemonStatus} from '../../lib/use-status.ts'

function uptime(s: number) {
  if (s < 90) return `${s} s`
  if (s < 5400) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}

export function StatusMenu() {
  const {status} = useStore(connection)
  const [opened, setOpened] = useState(false)
  const quick = useDaemonStatus(opened, false)
  const full = useDaemonStatus(opened)
  const data = full.data ?? quick.data
  const error = full.data ? null : quick.error
  const setup = full.data?.setup
  const label = status === 'online' ? 'Connected' : status === 'offline' ? 'Offline' : 'Connecting'
  return (
    <>
      <button
        type="button"
        className={clsx('conn', `conn-${status}`)}
        popoverTarget="status-menu"
        onClick={() => setOpened(true)}
      >
        <span className="conn-dot" aria-hidden />
        <span>{label}</span>
      </button>
      <div id="status-menu" popover="auto" className="popover status-menu">
        <p className="popover-title">Daemon</p>
        {!data && !error && <p className="muted">Asking the daemon…</p>}
        {error && <p className="error-text">{error.message}</p>}
        {data && (
          <dl className="kv">
            <dt>Process</dt>
            <dd>
              pid {data.pid}, up {uptime(data.uptimeSeconds)}
            </dd>
            <dt>Version</dt>
            <dd>{data.version ?? '—'}</dd>
            <dt>Engine</dt>
            <dd>
              {data.engine
                ? `Chrome ${data.engine.chromeVersion ?? ''}`
                : 'Not started (starts with the first session)'}
            </dd>
            <dt>GPU</dt>
            <dd>
              {data.gpu?.renderer ?? data.gpu?.error ?? '—'}
              {data.gpu?.gpuMode ? <span className="muted"> ({data.gpu.gpuMode})</span> : null}
            </dd>
            <dt>Character files</dt>
            <dd>
              {!setup ? (
                <span className="muted">Checking…</span>
              ) : setup.ready ? (
                'Installed'
              ) : (
                <span className="error-text">
                  Missing{setup.missing?.length ? `: ${setup.missing.join(', ')}` : ''}. Run <code>exh setup</code>.
                </span>
              )}
            </dd>
            <dt>State</dt>
            <dd className="mono">{data.home}</dd>
            <dt>Sessions</dt>
            <dd>
              {data.sessions.filter(s => s.status === 'ready').length} live,{' '}
              {data.sessions.filter(s => s.status === 'parked').length} parked
            </dd>
            <dt>Open UIs</dt>
            <dd>{data.viewers ?? '—'}</dd>
            <dt>Idle stop</dt>
            <dd>
              {data.idleShutdownSeconds
                ? `after ${uptime(data.idleShutdownSeconds)} without sessions or open UIs`
                : 'never'}
            </dd>
          </dl>
        )}
      </div>
    </>
  )
}
