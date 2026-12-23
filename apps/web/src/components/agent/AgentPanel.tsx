import {useAtomSet} from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import {AsyncResult} from 'effect/reactivity'
import {X} from 'lucide-react'
import {ErrorCallout} from '~/components/common/ErrorCallout'
import {Button} from '~/components/ui/button'
import {Spinner} from '~/components/ui/spinner'
import {useQuery} from '~/hooks/useCommand'
import {describeError, errorMessage} from '~/rpc/errors'
import {agentPanelAtom} from '~/state/ui'
import {Chat} from './Chat'
import {NoAgent} from './NoAgent'
import {useTalks} from './useTalks'

/** The chat beside the character. */
export function AgentPanel({session}: {readonly session: string}) {
  const setPanel = useAtomSet(agentPanelAtom)
  const models = useQuery('agent.models', {})
  const talks = useTalks(session)
  const close = () => setPanel({open: false})
  const found = AsyncResult.isSuccess(models) ? models.value.output : undefined
  const error = AsyncResult.isFailure(models) ? Cause.squash(models.cause) : undefined
  // Earlier chats can still be read when nobody can work now.
  const nobody = found?.harnesses.every(harness => !harness.ready) === true && talks?.length === 0

  if (found !== undefined && talks !== undefined && !nobody)
    return <Chat session={session} talks={talks} models={found} onClose={close} />
  return (
    <>
      <div className="flex h-10 shrink-0 items-center border-b px-1.5">
        <span className="flex-1 pl-1.5 text-sm font-semibold">Chat</span>
        <Button variant="ghost" size="icon-sm" aria-label="Close the chat" title="Close the chat" onClick={close}>
          <X />
        </Button>
      </div>
      {error instanceof Error ? (
        <div className="p-3">
          <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
        </div>
      ) : nobody && found !== undefined ? (
        <NoAgent harnesses={found.harnesses} />
      ) : (
        <div className="grid flex-1 place-items-center">
          <Spinner aria-label="Looking for your agents" />
        </div>
      )}
    </>
  )
}
