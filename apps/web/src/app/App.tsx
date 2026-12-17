// Top level: connection gate, then the home screen or one session's workspace.
import {useEffect, useState} from 'react'
import {connection} from '../api/events.ts'
import {useRoute} from '../lib/route.ts'
import {useStore} from '../lib/store.ts'
import {CommandPalette} from '../features/palette/CommandPalette.tsx'
import {Home} from '../features/sessions/Home.tsx'
import {Toasts} from '../ui/Toasts.tsx'
import {ConnectionBanner, SignedOut, Splash} from './Gates.tsx'
import {TopBar} from './TopBar.tsx'
import {Workspace} from './Workspace.tsx'

export function App() {
  const {status} = useStore(connection)
  const route = useRoute()
  const [palette, setPalette] = useState(false)
  const [everOnline, setEverOnline] = useState(false)
  useEffect(() => {
    if (status === 'online') setEverOnline(true)
  }, [status])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette(open => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (status === 'signed-out') return <SignedOut />
  if (!everOnline)
    return status === 'offline' ? (
      <>
        <ConnectionBanner />
        <Splash offline />
      </>
    ) : (
      <Splash />
    )

  return (
    <div className="app">
      <TopBar session={route.session} onPalette={() => setPalette(true)} />
      {route.session ? <Workspace key={route.session} session={route.session} /> : <Home />}
      <ConnectionBanner />
      <CommandPalette open={palette} onClose={() => setPalette(false)} session={route.session} />
      <Toasts />
    </div>
  )
}
