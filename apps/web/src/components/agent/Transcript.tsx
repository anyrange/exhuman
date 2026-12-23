import {ArrowDown, Brain, ChevronRight, CircleAlert, Image as ImageIcon, Wrench} from 'lucide-react'
import {memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {Button} from '~/components/ui/button'
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '~/components/ui/collapsible'
import {Spinner} from '~/components/ui/spinner'
import {cn} from '~/lib/utils'
import {isOver, troubleOf, withoutPaths, type Timeline, type Turn, type TurnItem} from './conversation'
import {MarkdownText} from './MarkdownText'
import {Pictures} from './Pictures'
import {picturesIn, toolDetails, toolLine} from './toolWords'

type Tool = Extract<TurnItem, {readonly kind: 'tool'}>['tool']

function Fold({
  icon,
  line,
  failed = false,
  children,
}: {
  readonly icon: ReactNode
  readonly line: string
  readonly failed?: boolean
  readonly children: ReactNode
}) {
  return (
    <Collapsible className="flex min-w-0 flex-col">
      <CollapsibleTrigger
        className={cn(
          'group/fold -mx-1 flex min-h-6 items-center gap-1.5 rounded-sm px-1 text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:size-3 [&_svg]:shrink-0',
          failed && 'text-destructive hover:text-destructive',
        )}
      >
        {icon}
        <span className="min-w-0 truncate">{line}</span>
        <ChevronRight className="opacity-50 transition-transform group-data-panel-open/fold:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1 mb-1.5 ml-1.5 flex min-w-0 flex-col gap-1.5 border-l pl-2.5">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Raw({label, text}: {readonly label: string; readonly text: string}) {
  if (text === '') return null
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-2xs text-muted-foreground">{label}</span>
      <pre className="max-h-56 overflow-auto rounded-md bg-muted px-2 py-1.5 font-mono text-2xs whitespace-pre-wrap [overflow-wrap:anywhere]">
        {text}
      </pre>
    </div>
  )
}

function ToolLine({tool}: {readonly tool: Tool}) {
  const line = toolLine(tool)
  const details = toolDetails(tool)
  const pictures = picturesIn(tool).map(path => ({path, name: line}))
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Fold
        icon={tool.status === 'running' ? <Spinner aria-label="At work" /> : <Wrench />}
        line={line}
        failed={tool.status === 'failed'}
      >
        <Raw label="What it ran" text={details.input} />
        <Raw label="What came back" text={details.output} />
      </Fold>
      <Pictures pictures={pictures} layout="thumbs" />
    </div>
  )
}

const LONG = 480

/** What was asked. The briefs that a recreation gives its agents are long, and only begin here. */
export function Asked({
  text,
  pictures = 0,
  paths = [],
}: {
  readonly text: string
  readonly pictures?: number
  readonly paths?: ReadonlyArray<string>
}) {
  const [whole, setWhole] = useState(false)
  const long = text.length > LONG
  return (
    <div className="ml-6 flex flex-col items-end gap-1 self-end">
      <div className="max-w-full rounded-lg bg-secondary px-2.5 py-1.5 text-secondary-foreground">
        <span className="sr-only">You: </span>
        <p className={cn('whitespace-pre-line [overflow-wrap:anywhere]', long && !whole && 'line-clamp-4')}>{text}</p>
        {long ? (
          <Button variant="link" size="xs" aria-expanded={whole} onClick={() => setWhole(!whole)}>
            {whole ? 'Show less' : 'Show all'}
          </Button>
        ) : null}
      </div>
      <Pictures layout="small" pictures={paths.map((path, index) => ({path, name: `Your picture ${index + 1}`}))} />
      {pictures > 0 && paths.length === 0 ? (
        <span className="flex items-center gap-1 text-2xs text-muted-foreground">
          <ImageIcon className="size-3" />
          {pictures === 1 ? 'With a picture' : `With ${pictures} pictures`}
        </span>
      ) : null}
    </div>
  )
}

const Item = memo(function Item({item}: {readonly item: TurnItem}): ReactNode {
  switch (item.kind) {
    case 'message':
      return item.message.text.trim() === '' ? null : <MarkdownText text={item.message.text} />
    case 'reasoning': {
      const {text, completed} = item.reasoning
      if (text.trim() === '' && completed) return null
      return (
        <Fold icon={<Brain />} line={completed ? 'Thought about it' : 'Thinking'}>
          <div className="text-xs text-muted-foreground">
            <MarkdownText text={text} />
          </div>
        </Fold>
      )
    }
    case 'tool':
      return <ToolLine tool={item.tool} />
    case 'steer': {
      const {text, pictures} = withoutPaths(item.steer.text)
      return <Asked text={text} paths={pictures} />
    }
    case 'plan':
      return item.plan.steps === undefined ? null : (
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          {item.plan.steps.map(step => (
            <li
              key={step.id ?? step.text}
              className={cn('flex gap-1.5', step.status === 'completed' && 'line-through')}
            >
              <span aria-hidden>{step.status === 'in_progress' ? '›' : '·'}</span>
              {step.text}
            </li>
          ))}
        </ul>
      )
    case 'subagent':
      return (
        <Fold icon={<Wrench />} line={item.subagent.title ?? 'A helper worked on it'}>
          {item.subagent.items.map(inner => (
            <Item key={keyOf(inner)} item={inner} />
          ))}
        </Fold>
      )
    case 'problem':
      return <p className="text-xs text-muted-foreground">{item.problem.problem}</p>
    case 'compaction':
      return <p className="text-xs text-muted-foreground">It shortened what it remembers of this chat.</p>
    case 'request':
    case 'checkpoint':
    case 'handoff':
    case 'step':
      return null
  }
})

const keyOf = (item: TurnItem): string => {
  switch (item.kind) {
    case 'message':
      return `m${item.message.id}`
    case 'reasoning':
      return `r${item.reasoning.id}`
    case 'tool':
      return `t${item.tool.id}`
    case 'steer':
      return `s${item.steer.steer ?? item.steer.at}`
    case 'plan':
      return 'plan'
    case 'subagent':
      return `a${item.subagent.id}`
    case 'problem':
      return `p${item.problem.at}`
    case 'compaction':
      return `c${item.compaction.at}`
    default:
      return item.kind
  }
}

/** Whether the last thing in it already shows that the agent is busy. */
const showsWork = ({items}: Turn) => {
  const last = items.at(-1)
  return (
    (last?.kind === 'tool' && last.tool.status === 'running') ||
    (last?.kind === 'reasoning' && !last.reasoning.completed) ||
    (last?.kind === 'message' && !last.message.completed && last.message.text !== '')
  )
}

function Ending({turn, onAgain}: {readonly turn: Turn; readonly onAgain?: (() => void) | undefined}) {
  if (!isOver(turn)) {
    if (showsWork(turn) || turn.state === 'waiting') return null
    return (
      <p className="flex min-h-6 items-center gap-1.5 text-xs text-muted-foreground">
        <Spinner className="size-3" aria-label="At work" />
        {turn.state === 'queued'
          ? 'Waiting for its turn'
          : turn.state === 'paused'
            ? "Your plan's limit is reached. It goes on by itself when it resets."
            : 'Working'}
      </p>
    )
  }
  if (turn.state === 'cancelled') return <p className="text-xs text-muted-foreground">Stopped.</p>
  if (turn.state === 'succeeded') return null
  const {what, advice} = troubleOf(turn.error)
  return (
    <div role="alert" className="flex flex-col items-start gap-1.5 rounded-md border border-destructive/40 px-2.5 py-2">
      <p className="flex gap-1.5 font-medium text-destructive">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
        {what}
      </p>
      <p className="text-muted-foreground">{advice}</p>
      {onAgain === undefined ? null : (
        <Button variant="outline" size="sm" onClick={onAgain}>
          Try again
        </Button>
      )}
    </div>
  )
}

const TurnView = memo(function TurnView({
  turn,
  onAgain,
}: {
  readonly turn: Turn
  readonly onAgain?: (() => void) | undefined
}) {
  return (
    <li className="flex min-w-0 flex-col gap-2.5">
      <Asked text={turn.prompt} pictures={turn.attachments?.length ?? 0} />
      {turn.items.map(item => (
        <Item key={keyOf(item)} item={item} />
      ))}
      <Ending turn={turn} onAgain={onAgain} />
    </li>
  )
})

const scrollToEnd = (element: HTMLElement | null) => {
  if (element !== null) element.scrollTop = element.scrollHeight
}

/** Keeps the newest in sight, unless the person scrolled away from it. */
function useFollow(turns: number, begins: 'top' | 'end') {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  const awayRef = useRef(begins === 'top')

  const mark = useCallback((next: boolean) => {
    awayRef.current = next
    setAway(next)
  }, [])

  // What the person just sent is always worth seeing.
  const seen = useRef(turns)
  useLayoutEffect(() => {
    if (turns > seen.current) mark(false)
    seen.current = turns
    if (!awayRef.current) scrollToEnd(box.current)
  }, [turns, mark])

  // Words, pictures and folds change the height.
  useEffect(() => {
    const element = content.current
    if (element === null) return
    const observer = new ResizeObserver(() => {
      if (!awayRef.current) scrollToEnd(box.current)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return {
    box,
    content,
    away,
    toEnd: () => {
      mark(false)
      scrollToEnd(box.current)
    },
    onScroll: () => {
      const element = box.current
      if (element === null) return
      const next = element.scrollHeight - element.scrollTop - element.clientHeight > 48
      if (next !== awayRef.current) mark(next)
    },
  }
}

/** A conversation, or the work of one agent of a recreation. */
export function Transcript({
  timeline,
  label,
  intro,
  onAgain,
}: {
  readonly timeline: Timeline
  /** Before the first turn. It is read from its top until something is said. */
  readonly intro?: ReactNode
  readonly label: string
  /** Offered after the last turn when it failed. */
  readonly onAgain?: (() => void) | undefined
}) {
  const follow = useFollow(timeline.runs.length, intro !== undefined && timeline.runs.length === 0 ? 'top' : 'end')
  const last = timeline.runs.at(-1)
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={follow.box}
        // Focusable, so that it scrolls with the keyboard.
        tabIndex={0}
        role="region"
        aria-label={label}
        onScroll={follow.onScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
      >
        <div ref={follow.content}>
          {intro}
          <div className={cn('px-3 text-sm', timeline.runs.length > 0 && 'py-3')}>
            {timeline.hasMore ? (
              <p className="pb-3 text-center text-xs text-muted-foreground">Older messages are not shown.</p>
            ) : null}
            <ol className="flex flex-col gap-5">
              {timeline.runs.map(turn => (
                <TurnView key={turn.run} turn={turn} onAgain={turn === last ? onAgain : undefined} />
              ))}
            </ol>
          </div>
        </div>
      </div>
      {follow.away && timeline.runs.length > 0 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
          <span className="pointer-events-auto rounded-md bg-popover shadow-md">
            <Button variant="outline" size="sm" onClick={follow.toEnd}>
              <ArrowDown data-icon="inline-start" />
              Newest
            </Button>
          </span>
        </div>
      ) : null}
    </div>
  )
}
