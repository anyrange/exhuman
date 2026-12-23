import {useAtomSet, useAtomValue} from '@effect/atom-react'
import {useRouterState} from '@tanstack/react-router'
import * as Cause from 'effect/Cause'
import {AsyncResult} from 'effect/reactivity'
import {lazy, Suspense, type ReactNode} from 'react'
import {Viewport} from '~/components/viewport/Viewport'
import {Dock} from '~/components/dock/Dock'
import {Button} from '~/components/ui/button'
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from '~/components/ui/empty'
import {Spinner} from '~/components/ui/spinner'
import {useCommand} from '~/hooks/useCommand'
import {cn} from '~/lib/utils'
import {sessionInfoAtom} from '~/state/daemon'
import {agentPanelAtom, exportOpenAtom, paletteAtom, sessionDialogAtom} from '~/state/ui'
import {Deferred} from './Deferred'
import {Rail} from './Rail'
import {TopBar} from './TopBar'
import {useShortcuts} from './useShortcuts'

const CommandPalette = lazy(() => import('./CommandPalette').then(module => ({default: module.CommandPalette})))
const AgentPanel = lazy(() => import('~/components/agent/AgentPanel').then(module => ({default: module.AgentPanel})))
const ExportDialog = lazy(() => import('./ExportDialog').then(module => ({default: module.ExportDialog})))

function NotLive({session, status}: {readonly session: string; readonly status: string | undefined}) {
  const {invoke, pending} = useCommand('resume')
  const setDialog = useAtomSet(sessionDialogAtom)
  const missing = status === undefined
  return (
    <Empty className="col-span-2 border-0">
      <EmptyHeader>
        <EmptyTitle>{missing ? `No session named ${session}` : `${session} is ${status}`}</EmptyTitle>
        <EmptyDescription>
          {missing
            ? 'Start one with this name, or pick another session from the switcher.'
            : 'Its journal is kept on disk. Resume it to load the character in the editor again.'}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {missing ? (
          <Button size="sm" onClick={() => setDialog({_tag: 'Open', name: session})}>
            New session
          </Button>
        ) : (
          <Button size="sm" disabled={pending} onClick={() => void invoke('session.open', {name: session})}>
            {pending ? <Spinner data-icon="inline-start" /> : null}
            Resume {session}
          </Button>
        )}
      </EmptyContent>
    </Empty>
  )
}

const sectionOf = (pathname: string) => pathname.split('/')[3]

export function AppShell({session, children}: {readonly session: string; readonly children: ReactNode}) {
  const info = useAtomValue(sessionInfoAtom(session))
  const pathname = useRouterState({select: state => state.location.pathname})
  const section = sectionOf(pathname)
  const status = AsyncResult.isSuccess(info) ? info.value.status : undefined
  const live = status === 'ready'
  const missing = AsyncResult.isFailure(info) && Cause.squash(info.cause) instanceof Error
  const palette = useAtomValue(paletteAtom)
  const exporting = useAtomValue(exportOpenAtom)
  const agents = useAtomValue(agentPanelAtom)
  const beside = live && agents.open
  useShortcuts(session, live)

  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-background text-foreground">
      <TopBar session={session} />
      <div
        className={cn(
          'grid min-h-0',
          beside
            ? 'grid-cols-[3.5rem_clamp(22rem,24vw,28rem)_minmax(0,1fr)_clamp(26rem,28vw,38rem)]'
            : 'grid-cols-[3.5rem_clamp(22rem,26vw,30rem)_minmax(0,1fr)]',
        )}
      >
        <Rail session={session} active={section} />
        {live ? (
          <>
            <aside aria-label="Controls" className="min-h-0 border-r bg-card">
              {children}
            </aside>
            <main className="grid min-h-0 grid-rows-[minmax(0,1fr)_auto]">
              <Viewport key={session} session={session} />
              <Dock session={session} />
            </main>
            {beside ? (
              <aside aria-label="Chat" className="flex min-h-0 min-w-0 flex-col border-l bg-card">
                <Suspense
                  fallback={
                    <div className="grid flex-1 place-items-center">
                      <Spinner />
                    </div>
                  }
                >
                  <AgentPanel key={session} session={session} />
                </Suspense>
              </aside>
            ) : null}
          </>
        ) : AsyncResult.isInitial(info) ? (
          <div className="col-span-2 grid place-items-center">
            <Spinner />
          </div>
        ) : (
          <NotLive session={session} status={missing ? undefined : status} />
        )}
      </div>
      <Deferred open={palette.open}>
        <CommandPalette session={live ? session : undefined} />
      </Deferred>
      {live ? (
        <Deferred open={exporting}>
          <ExportDialog session={session} />
        </Deferred>
      ) : null}
    </div>
  )
}
