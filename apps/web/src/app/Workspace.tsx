// One session: timeline rail | viewport | inspector.
import {useSessionInfo, useSessions} from '../lib/use-session.ts'
import {Inspector} from '../features/inspector/Inspector.tsx'
import {Timeline} from '../features/history/Timeline.tsx'
import {MissingSession} from '../features/sessions/MissingSession.tsx'
import {Viewport} from '../features/viewport/Viewport.tsx'

export function Workspace({session}: {session: string}) {
  const {data, loading} = useSessions()
  const info = useSessionInfo(session)
  if (!loading && data && !info) return <MissingSession name={session} />
  return (
    <main className="workspace">
      <Timeline session={session} />
      <Viewport session={session} info={info} />
      <Inspector session={session} />
    </main>
  )
}
