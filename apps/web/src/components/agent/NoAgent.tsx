import {useAtomRefresh} from '@effect/atom-react'
import {RefreshCw} from 'lucide-react'
import {useState} from 'react'
import {Button} from '~/components/ui/button'
import {Spinner} from '~/components/ui/spinner'
import {useCommand} from '~/hooks/useCommand'
import {commandQueryAtom} from '~/state/commands'
import type {Models} from './ModelPicker'

const OFFERS = [
  {name: 'Claude Code', href: 'https://claude.com/product/claude-code', needs: 'a Claude plan'},
  {name: 'Codex', href: 'https://openai.com/codex/', needs: 'a ChatGPT plan'},
]

/** Nobody can work yet: how to change that, for someone who never had a coding agent. */
export function NoAgent({harnesses}: {readonly harnesses: Models['harnesses']}) {
  const {invoke, pending} = useCommand('agent.models')
  const reread = useAtomRefresh(commandQueryAtom('agent.models', {}))
  const [checked, setChecked] = useState(false)
  const check = async () => {
    await invoke('agent.models', {refresh: true})
    reread()
    setChecked(true)
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-sm">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-base font-semibold tracking-tight">Connect an agent first</h2>
        <p className="text-muted-foreground">
          exhuman works with the AI agent you already have on this computer, on your own plan. It needs one of these,
          installed and signed in.
        </p>
      </div>
      <ul className="flex flex-col overflow-hidden rounded-lg border bg-background">
        {OFFERS.map(({name, href, needs}) => {
          const problem = harnesses.find(harness => harness.name === name)?.problem
          return (
            <li key={name} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{name}</span>
                <span className="text-xs text-muted-foreground">{problem ?? `Works with ${needs}.`}</span>
              </div>
              <a
                href={href}
                target="_blank"
                rel="noreferrer noopener"
                className="shrink-0 text-xs font-medium underline underline-offset-2"
              >
                {problem === undefined ? 'Get it' : 'Help'}
              </a>
            </li>
          )
        })}
      </ul>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-muted-foreground">
        <li>Install one of them on this computer.</li>
        <li>Open it once and sign in.</li>
        <li>Come back here and check again.</li>
      </ol>
      <div className="flex items-center gap-2.5">
        <Button size="lg" disabled={pending} onClick={() => void check()}>
          {pending ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          Check again
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {checked && !pending ? 'None is ready yet.' : ''}
        </span>
      </div>
    </div>
  )
}
