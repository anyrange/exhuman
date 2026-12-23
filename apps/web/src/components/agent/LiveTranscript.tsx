import {useAtomValue} from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import {AsyncResult} from 'effect/reactivity'
import {Spinner} from '~/components/ui/spinner'
import {errorMessage} from '~/rpc/errors'
import {conversationAtom} from '~/state/agents'
import {Transcript} from './Transcript'

/** A conversation by its id, live. */
export function LiveTranscript({
  thread,
  label,
  onAgain,
}: {
  readonly thread: string
  readonly label: string
  readonly onAgain?: (() => void) | undefined
}) {
  const result = useAtomValue(conversationAtom(thread))
  if (AsyncResult.isSuccess(result)) return <Transcript timeline={result.value} label={label} onAgain={onAgain} />
  const error = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined
  return (
    <div className="grid min-h-24 flex-1 place-items-center p-4 text-center text-xs text-muted-foreground">
      {error === undefined ? <Spinner /> : error instanceof Error ? errorMessage(error) : String(error)}
    </div>
  )
}
