import {useAtomRefresh, useAtomValue} from '@effect/atom-react'
import {AsyncResult} from 'effect/reactivity'
import {useEffect, type ReactNode} from 'react'
import {Empty, EmptyDescription, EmptyHeader, EmptyTitle} from '~/components/ui/empty'
import {Spinner} from '~/components/ui/spinner'
import {connectionAtom} from '~/state/events'
import {accessAtom} from '~/state/runtime'

/** A refused socket looks like a daemon that is down, so ask over HTTP when the connection is lost. */
function AccessWatch() {
  const connection = useAtomValue(connectionAtom)
  const refresh = useAtomRefresh(accessAtom)
  useEffect(() => {
    if (connection === 'offline') refresh()
  }, [connection, refresh])
  return null
}

/** Nothing below this connects until the daemon knows this browser. */
export function SignInGate({children}: {readonly children: ReactNode}) {
  const access = useAtomValue(accessAtom)
  if (!AsyncResult.isSuccess(access)) {
    return (
      <div className="grid h-dvh place-items-center text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <Spinner /> Connecting to the daemon
        </span>
      </div>
    )
  }
  if (access.value === 'signedOut') {
    return (
      <Empty className="h-dvh">
        <EmptyHeader>
          <EmptyTitle>Sign in from the terminal</EmptyTitle>
          <EmptyDescription>
            Run <code className="font-mono">exh ui --next</code>. It opens this page signed in. Each link works once,
            for two minutes.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <>
      <AccessWatch />
      {children}
    </>
  )
}
