import {useAtomValue} from '@effect/atom-react'
import {createRootRoute, Link, Outlet} from '@tanstack/react-router'
import {useEffect} from 'react'
import {Button} from '~/components/ui/button'
import {Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle} from '~/components/ui/empty'
import {TooltipProvider} from '~/components/ui/tooltip'
import {applyTheme, themeAtom} from '~/lib/theme'
import {SessionDialogHost} from '~/shell/session/SessionDialogHost'
import {SignInGate} from '~/shell/SignInGate'
import {Toasts} from '~/shell/Toasts'

function ThemeSync() {
  const theme = useAtomValue(themeAtom)
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [theme])
  return null
}

function RootLayout() {
  return (
    <TooltipProvider delay={400}>
      <ThemeSync />
      <SignInGate>
        <Outlet />
        <SessionDialogHost />
        <Toasts />
      </SignInGate>
    </TooltipProvider>
  )
}

function NotFound() {
  return (
    <Empty className="h-dvh">
      <EmptyHeader>
        <EmptyTitle>Nothing here</EmptyTitle>
        <EmptyDescription>This address does not match a session or a section.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" render={<Link to="/" />}>
          Go to sessions
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export const Route = createRootRoute({component: RootLayout, notFoundComponent: NotFound})
