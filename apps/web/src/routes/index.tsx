import {RegistryContext, useAtomSet} from '@effect/atom-react'
import {createFileRoute, Link, useNavigate} from '@tanstack/react-router'
import * as Cause from 'effect/Cause'
import * as Exit from 'effect/Exit'
import {AsyncResult} from 'effect/reactivity'
import {Ellipsis, ImagePlus, Plus} from 'lucide-react'
import {useContext} from 'react'
import {ErrorCallout} from '~/components/common/ErrorCallout'
import {Button} from '~/components/ui/button'
import {DropdownMenu, DropdownMenuContent, DropdownMenuTrigger} from '~/components/ui/dropdown-menu'
import {Spinner} from '~/components/ui/spinner'
import {Empty, EmptyDescription, EmptyHeader, EmptyTitle} from '~/components/ui/empty'
import {useCommand, useQuery} from '~/hooks/useCommand'
import {describeError, errorMessage} from '~/rpc/errors'
import {SessionMenuItems, StatusDot} from '~/shell/session/SessionMenu'
import {freeName, type SessionRow} from '~/shell/session/sessions'
import {StatusMenu} from '~/shell/StatusMenu'
import {ThemeToggle, Wordmark} from '~/shell/TopBar'
import {agentPanelAtom, sessionDialogAtom} from '~/state/ui'

function SessionItem({row}: {readonly row: SessionRow}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b pr-1.5 last:border-b-0 hover:bg-accent/60">
      <Link
        to="/s/$session/body"
        params={{session: row.name}}
        className="grid grid-cols-[minmax(0,1fr)_4.5rem_3.5rem] items-baseline gap-3 rounded-md px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="font-mono text-sm">{row.name}</span>
          <span className="truncate text-xs text-muted-foreground">{row.characterName ?? row.preset}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <StatusDot status={row.status} />
          {row.status}
        </span>
        <span className="text-right font-mono text-2xs text-muted-foreground">rev {row.revision}</span>
        {row.status === 'crashed' && row.crashReason !== undefined ? (
          <span className="col-span-full text-2xs text-destructive">{row.crashReason}</span>
        ) : null}
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.name}`} />}>
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <SessionMenuItems row={row} />
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

/** The way in for someone who only has pictures: a new character, with the chat open beside it. */
function FromPhotos({taken}: {readonly taken: ReadonlyArray<string>}) {
  const navigate = useNavigate()
  const setPanel = useAtomSet(agentPanelAtom)
  const registry = useContext(RegistryContext)
  const {invoke, pending} = useCommand('home:photos')
  const begin = async () => {
    const exit = await invoke('session.open', {name: freeName(taken), preset: 'neutral'})
    if (Exit.isFailure(exit)) return
    const {name} = exit.value.output
    const {chatDraftAtom} = await import('~/state/agents')
    registry.update(chatDraftAtom(name), draft => ({...draft, preset: 'recreate' as const}))
    setPanel({open: true})
    void navigate({to: '/s/$session/body', params: {session: name}})
  }
  return (
    <section className="flex items-center gap-4 rounded-lg border bg-card p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="text-sm font-semibold">Turn photos into a character</h2>
        <p className="text-xs text-muted-foreground">Add photos of a person and watch agents recreate them.</p>
      </div>
      <Button size="lg" disabled={pending} onClick={() => void begin()}>
        {pending ? <Spinner data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />}
        {pending ? 'Getting ready' : 'Start from photos'}
      </Button>
    </section>
  )
}

function Sessions() {
  const result = useQuery('session.list', {})
  const setDialog = useAtomSet(sessionDialogAtom)
  const sessions = AsyncResult.isSuccess(result) ? result.value.output.sessions : undefined
  const error = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-background">
      <header className="flex h-10 items-center gap-1 border-b bg-card px-2">
        <Wordmark />
        <div className="flex-1" />
        <StatusMenu />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 py-10">
        {sessions === undefined ? null : <FromPhotos taken={sessions.map(row => row.name)} />}
        <div className="mt-3 flex items-baseline justify-between">
          <h1 className="text-base font-semibold tracking-tight">Sessions</h1>
          <Button size="sm" variant="outline" onClick={() => setDialog({_tag: 'Open'})}>
            <Plus data-icon="inline-start" />
            New session
          </Button>
        </div>
        {error instanceof Error ? <ErrorCallout error={describeError(error)} message={errorMessage(error)} /> : null}
        {sessions === undefined ? null : sessions.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No sessions yet</EmptyTitle>
              <EmptyDescription>Start a character from a preset or open a project file.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col overflow-hidden rounded-lg border bg-card">
            {sessions.map(row => (
              <SessionItem key={row.name} row={row} />
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Sessions live in the daemon. The <code className="font-mono">exh</code> CLI, MCP agents and this page all edit
          the same ones.
        </p>
      </main>
    </div>
  )
}

export const Route = createFileRoute('/')({component: Sessions})
