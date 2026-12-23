import {useAtom, useAtomSet, useAtomValue} from '@effect/atom-react'
import {Link} from '@tanstack/react-router'
import {AsyncResult} from 'effect/reactivity'
import {Download, Moon, Redo2, Search, Sun, Undo2} from 'lucide-react'
import {Button} from '~/components/ui/button'
import {Kbd} from '~/components/ui/kbd'
import {Separator} from '~/components/ui/separator'
import {Tooltip, TooltipContent, TooltipTrigger} from '~/components/ui/tooltip'
import {useCommand} from '~/hooks/useCommand'
import {applyTheme, isDark, nextTheme, themeAtom} from '~/lib/theme'
import {sessionInfoAtom} from '~/state/daemon'
import {exportOpenAtom, paletteAtom} from '~/state/ui'
import {SessionSwitcher} from './SessionSwitcher'
import {AgentButton} from './AgentButton'
import {StatusMenu} from './StatusMenu'

export function Wordmark() {
  return (
    <Link
      to="/"
      className="flex items-center gap-1.5 rounded-sm px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <img src={`${import.meta.env.BASE_URL}favicon.svg#mark`} className="size-5 dark:invert" alt="" />
      <span className="text-sm font-semibold tracking-tight">exhuman</span>
    </Link>
  )
}

export function ThemeToggle() {
  const [theme, setTheme] = useAtom(themeAtom)
  const dark = isDark(theme)
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      onClick={() => {
        const next = nextTheme(theme)
        applyTheme(next)
        setTheme(next)
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

export function TopBar({session}: {readonly session: string}) {
  const info = useAtomValue(sessionInfoAtom(session))
  const setPalette = useAtomSet(paletteAtom)
  const setExport = useAtomSet(exportOpenAtom)
  const {invoke, pending} = useCommand('topbar:history')
  const current = AsyncResult.isSuccess(info) ? info.value : undefined
  const live = current?.status === 'ready'
  return (
    <header className="flex h-10 items-center gap-1 border-b bg-card px-2">
      <Wordmark />
      <Separator orientation="vertical" className="mx-1.5 my-auto h-5" />
      <SessionSwitcher session={session} character={current?.characterName} />
      <div className="flex items-center">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Undo"
                disabled={!live || pending || (current?.undo ?? 0) === 0}
                onClick={() => void invoke('undo', {}, {session})}
              />
            }
          >
            <Undo2 />
          </TooltipTrigger>
          <TooltipContent>
            Undo <Kbd>⌘Z</Kbd>
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Redo"
                disabled={!live || pending || (current?.redo ?? 0) === 0}
                onClick={() => void invoke('redo', {}, {session})}
              />
            }
          >
            <Redo2 />
          </TooltipTrigger>
          <TooltipContent>
            Redo <Kbd>⇧⌘Z</Kbd>
          </TooltipContent>
        </Tooltip>
        {current !== undefined ? (
          <span className="ml-1 font-mono text-2xs text-muted-foreground" title="Journal revision">
            rev {current.revision}
          </span>
        ) : null}
      </div>
      <div className="flex-1" />
      <Button
        variant="outline"
        size="sm"
        className="w-56 justify-start text-muted-foreground"
        onClick={() => setPalette({open: true, command: undefined})}
      >
        <Search data-icon="inline-start" />
        Run a command
        <Kbd className="ml-auto">⌘K</Kbd>
      </Button>
      <StatusMenu />
      <Button variant="ghost" size="sm" disabled={!live} onClick={() => setExport(true)}>
        <Download data-icon="inline-start" />
        Export
      </Button>
      <ThemeToggle />
      {live ? <AgentButton session={session} /> : null}
    </header>
  )
}
