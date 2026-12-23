import {useAtom} from '@effect/atom-react'
import {Sparkles} from 'lucide-react'
import {useTalks, workOf} from '~/components/agent/useTalks'
import {WorkDot} from '~/components/agent/WorkDot'
import {Button} from '~/components/ui/button'
import {Kbd} from '~/components/ui/kbd'
import {Tooltip, TooltipContent, TooltipTrigger} from '~/components/ui/tooltip'
import {agentPanelAtom} from '~/state/ui'

const LINES = {idle: 'Chat', working: 'Agent at work', waiting: 'Agent waits for you'} as const

/** Opens the chat, and says what the agents do while it is closed. */
export function AgentButton({session}: {readonly session: string}) {
  const [panel, setPanel] = useAtom(agentPanelAtom)
  const work = workOf(useTalks(session) ?? [])
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant={panel.open ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={panel.open}
              onClick={() => setPanel({open: !panel.open, focus: !panel.open})}
            />
          }
        >
          {work === 'idle' ? (
            <Sparkles data-icon="inline-start" />
          ) : (
            <span aria-hidden data-icon="inline-start" className="grid size-3 place-items-center">
              <WorkDot work={work} />
            </span>
          )}
          {LINES[work]}
        </TooltipTrigger>
        <TooltipContent>
          {panel.open ? 'Close the chat' : 'Chat with an agent about the character'} <Kbd>⌘J</Kbd>
        </TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">
        {work === 'idle' ? '' : LINES[work]}
      </span>
    </>
  )
}
