// Screens and banners for when the app cannot work normally.
import {RefreshCw} from 'lucide-react'
import {connect, connection} from '../api/events.ts'
import {useStore} from '../lib/store.ts'
import {Button} from '../ui/Button.tsx'
import {loginError} from './login.ts'

export function Splash({offline}: {offline?: boolean}) {
  return (
    <div className="gate">
      <Mark />
      <p className="gate-lead">{offline ? 'Waiting for the exhuman daemon…' : 'Connecting…'}</p>
      {offline && (
        <p className="gate-text">
          Start it with <code>exh ui</code> in a terminal. This page reconnects by itself.
        </p>
      )}
    </div>
  )
}

export function SignedOut() {
  const error = useStore(loginError)
  return (
    <div className="gate">
      <Mark />
      <h1 className="gate-title">Open exhuman from your terminal</h1>
      <p className="gate-text">
        {error ? `${error} ` : 'This browser is not signed in to the daemon. '}
        Run <code>exh ui</code> (or <code>exh --session NAME ui</code>) to open the editor with a fresh one-time link.
      </p>
    </div>
  )
}

export function ConnectionBanner() {
  const {status, attempts} = useStore(connection)
  if (status !== 'offline') return null
  return (
    <div className="banner" role="alert">
      <span>
        The daemon is not reachable{attempts > 1 ? ` (tried ${attempts}×)` : ''}. Reconnecting automatically;{' '}
        <code>exh ui</code> starts it.
      </span>
      <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => void connect()}>
        Retry now
      </Button>
    </div>
  )
}

export function Mark({size = 28}: {size?: number}) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="4" r="2.5" fill="var(--tape)" />
      <rect x="5" y="7.5" width="6" height="7.5" rx="2.5" fill="var(--tape)" />
    </svg>
  )
}
