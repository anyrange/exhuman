import {cn} from '~/lib/utils'
import type {Work} from './useTalks'

/** Whether an agent is at work (it beats) or waits for the person (it stands still). */
export function WorkDot({work, className}: {readonly work: Work; readonly className?: string}) {
  if (work === 'idle') return null
  const waits = work === 'waiting'
  return (
    <span
      role="img"
      aria-label={waits ? 'Waits for you' : 'At work'}
      className={cn('relative size-2 shrink-0 rounded-full', waits ? 'bg-tape' : 'bg-source-mcp', className)}
    >
      {waits ? null : <span className="absolute inset-0 animate-ping rounded-full bg-source-mcp opacity-60" />}
    </span>
  )
}
