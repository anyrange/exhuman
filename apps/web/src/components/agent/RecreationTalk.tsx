import {useAtomValue} from '@effect/atom-react'
import type {Recreation, RecreateAttempt, RecreateStage} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import {AsyncResult} from 'effect/reactivity'
import {Check, ChevronDown, ChevronRight, CircleAlert, RotateCcw, Square} from 'lucide-react'
import {useEffect, useRef, useState} from 'react'
import {ErrorCallout} from '~/components/common/ErrorCallout'
import {SavedFile} from '~/components/common/SavedFile'
import {Button} from '~/components/ui/button'
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '~/components/ui/collapsible'
import {Spinner} from '~/components/ui/spinner'
import {Textarea} from '~/components/ui/textarea'
import {failureOf, useCommand, useQuery} from '~/hooks/useCommand'
import {cn} from '~/lib/utils'
import {describeError, errorMessage} from '~/rpc/errors'
import {conversationAtom, noConversationAtom, type RecreateInput} from '~/state/agents'
import {saidAfter, timelineIn} from './conversation'
import {LiveTranscript} from './LiveTranscript'
import {Pictures} from './Pictures'
import {activeStage, isRunning, PARTS, shownAttempt, stateWord, statusLine} from './progress'
import {Asked, Transcript} from './Transcript'

const POINTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

function Score({score}: {readonly score: number}) {
  return (
    <span role="img" aria-label={`Likeness ${score} of 10`} className="flex shrink-0 items-center gap-1.5">
      <span aria-hidden className="flex gap-px">
        {POINTS.map(point => (
          <span
            key={point}
            className={cn(
              'h-2.5 w-1 rounded-[1px]',
              point <= score ? 'bg-tape' : 'bg-muted ring-1 ring-border ring-inset',
            )}
          />
        ))}
      </span>
      <span aria-hidden className="font-mono text-2xs tabular-nums">
        {score}/10
      </span>
    </span>
  )
}

const picturesOf = (stage: RecreateStage, {number, pictures}: RecreateAttempt) =>
  pictures.map((path, at) => ({
    path,
    name: `${PARTS[stage.id].name}, try ${number}${pictures.length > 1 ? `, picture ${at + 1}` : ''}: yours beside the character`,
  }))

function AttemptView({stage, attempt}: {readonly stage: RecreateStage; readonly attempt: RecreateAttempt}) {
  const {ruling} = attempt
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Pictures layout="large" pictures={picturesOf(stage, attempt)} />
      {ruling === undefined ? (
        <p className="text-xs text-muted-foreground">Not compared yet.</p>
      ) : (
        <>
          <p className="text-sm">{ruling.verdict}</p>
          {ruling.faults.length === 0 ? null : (
            <ul className="flex flex-col gap-1.5 text-xs">
              {ruling.faults.map(({what, change}) => (
                <li key={what} className="border-l-2 pl-2">
                  {what}
                  <span className="block text-muted-foreground">{change}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function StepMark({stage}: {readonly stage: RecreateStage}) {
  const base = 'grid size-5 shrink-0 place-items-center rounded-full border text-2xs'
  switch (stage.state) {
    case 'done':
      return (
        <span className={cn(base, 'border-transparent bg-primary text-primary-foreground')}>
          <Check className="size-3" />
        </span>
      )
    case 'making':
    case 'judging':
      return (
        <span className={cn(base, 'border-transparent')}>
          <Spinner className="size-4" aria-hidden />
        </span>
      )
    case 'asking':
      return (
        <span className={cn(base, 'border-tape')}>
          <span className="size-2 rounded-full bg-tape" />
        </span>
      )
    case 'stopped':
      return (
        <span className={cn(base, 'text-muted-foreground')}>
          <Square className="size-2" fill="currentColor" />
        </span>
      )
    case 'waiting':
      return <span className={cn(base, 'border-dashed')} />
  }
}

function Step({stage, active}: {readonly stage: RecreateStage; readonly active: boolean}) {
  // The part at work is open by itself, until the person decides otherwise.
  const [chosen, setChosen] = useState<boolean | undefined>(undefined)
  const [picked, setPicked] = useState<number | undefined>(undefined)
  const {attempts, kept} = stage
  const attempt = attempts.find(({number}) => number === picked) ?? shownAttempt(stage)
  const score = shownAttempt(stage)?.ruling?.score
  const open = attempt !== undefined && (chosen ?? active)
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (active) row.current?.scrollIntoView({block: 'start'})
  }, [active])
  return (
    <li ref={row} className="border-b last:border-b-0">
      <Collapsible open={open} onOpenChange={setChosen}>
        <CollapsibleTrigger
          disabled={attempt === undefined}
          className="flex w-full items-center gap-2.5 px-3 py-2 text-left outline-none enabled:hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
        >
          <StepMark stage={stage} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn('text-sm font-medium', stage.state === 'waiting' && 'text-muted-foreground')}>
              {PARTS[stage.id].name}
              <span className="sr-only">, {stateWord(stage)}</span>
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {stage.state === 'waiting' ? PARTS[stage.id].about : stateWord(stage)}
              {attempts.length > 1 ? `, ${attempts.length} tries` : ''}
            </span>
          </span>
          {score === undefined ? null : <Score score={score} />}
          {attempt === undefined ? null : (
            <ChevronRight
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
            />
          )}
        </CollapsibleTrigger>
        <CollapsibleContent>
          {attempt === undefined ? null : (
            <div className="flex flex-col gap-2.5 px-3 pt-1 pb-3">
              {attempts.length > 1 ? (
                <div
                  role="group"
                  aria-label={`Tries at the ${PARTS[stage.id].name.toLowerCase()}`}
                  className="flex flex-wrap gap-1"
                >
                  {attempts.map(({number, ruling}) => (
                    <Button
                      key={number}
                      variant={number === attempt.number ? 'secondary' : 'ghost'}
                      size="sm"
                      aria-pressed={number === attempt.number}
                      onClick={() => setPicked(number)}
                    >
                      Try {number}
                      {ruling === undefined ? null : (
                        <span className="font-mono text-2xs text-muted-foreground">{ruling.score}/10</span>
                      )}
                      {number === kept ? <span className="text-2xs text-muted-foreground">kept</span> : null}
                    </Button>
                  ))}
                </div>
              ) : null}
              <AttemptView stage={stage} attempt={attempt} />
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

const FOUND = [
  ['figure', 'Figure'],
  ['face', 'Face'],
  ['hair', 'Hair'],
  ['outfit', 'Outfit'],
  ['unknown', 'Not in the photos'],
] as const

function StudyView({study}: {readonly study: NonNullable<Recreation['study']>}) {
  return (
    <Collapsible className="flex flex-col gap-1.5 px-3 py-3">
      <p className="text-sm">{study.summary}</p>
      <CollapsibleTrigger className="group/study flex items-center gap-1 self-start rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
        What it saw in your photos
        <ChevronRight className="size-3 transition-transform group-data-panel-open/study:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <dl className="flex flex-col gap-1.5 text-xs">
          {FOUND.map(([key, label]) =>
            study[key].trim() === '' ? null : (
              <div key={key}>
                <dt className="font-medium">{label}</dt>
                <dd className="text-muted-foreground">{study[key]}</dd>
              </div>
            ),
          )}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The person approves a part, or says what to change. */
export function Answer({
  session,
  recreation,
  question,
}: {
  readonly session: string
  readonly recreation: Recreation
  readonly question: NonNullable<Recreation['question']>
}) {
  const {invoke, pending} = useCommand('recreate.answer')
  const [change, setChange] = useState('')
  const [problem, setProblem] = useState<string | undefined>(undefined)
  const wanted = change.trim()
  const answer = async (input: {readonly change?: string}) => {
    setProblem(undefined)
    const failure = failureOf(
      await invoke('recreate.answer', {thread: recreation.thread, ...input}, {session, quiet: true}),
    )
    if (failure !== undefined) setProblem(errorMessage(failure))
  }
  return (
    <form
      className="flex shrink-0 flex-col gap-2 border-t-2 border-t-tape bg-card p-3"
      onSubmit={event => {
        event.preventDefault()
        if (wanted !== '' && !pending) void answer({change: wanted})
      }}
    >
      <h3 className="text-sm font-semibold">
        {question.stage === 'finish'
          ? 'Happy with the result?'
          : `Happy with the ${PARTS[question.stage].name.toLowerCase()}?`}
      </h3>
      <Textarea
        aria-label="What to change"
        value={change}
        maxLength={8000}
        placeholder="If not, say what to change: a wider jaw, darker hair"
        disabled={pending}
        onChange={event => setChange(event.target.value)}
      />
      {problem === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <Button type="submit" variant={wanted === '' ? 'outline' : 'default'} disabled={pending || wanted === ''}>
          Change it
        </Button>
        <Button variant={wanted === '' ? 'default' : 'outline'} disabled={pending} onClick={() => void answer({})}>
          {pending ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
          {question.stage === 'finish' ? 'Yes, finish' : 'Yes, go on'}
        </Button>
      </div>
    </form>
  )
}

function Live({recreation, thread}: {readonly recreation: Recreation; readonly thread: string}) {
  const [open, setOpen] = useState(true)
  const active = activeStage(recreation)
  const who =
    active === undefined
      ? 'The agent that studies your photos'
      : thread === recreation.maker
        ? 'The maker'
        : 'The critic'
  return (
    <section aria-label="Live" className={cn('flex shrink-0 flex-col border-t', open && 'h-[27%]')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-8 shrink-0 items-center gap-1.5 px-3 text-xs text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
      >
        <span className="flex-1 text-left">{who}, live</span>
        <ChevronDown className={cn('size-3.5 transition-transform', !open && 'rotate-180')} />
      </button>
      {open ? <LiveTranscript key={thread} thread={thread} label={who} /> : null}
    </section>
  )
}

function Finished({recreation, onAnother}: {readonly recreation: Recreation; readonly onAnother: () => void}) {
  return (
    <div className="flex flex-col gap-2.5 border-b p-3">
      {recreation.sheet === undefined ? null : (
        <Pictures
          layout="large"
          pictures={[{path: recreation.sheet, name: 'The finished character from every side'}]}
        />
      )}
      {recreation.project === undefined ? null : <SavedFile path={recreation.project} detail="The saved project" />}
      <div className="flex items-center gap-2.5">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          Want something different? Say it below, and the agent that made them changes it.
        </p>
        <Button variant="outline" onClick={onAnother}>
          Recreate another
        </Button>
      </div>
    </div>
  )
}

function Ended({
  recreation,
  starting,
  onStart,
  onAnother,
}: {
  readonly recreation: Recreation
  readonly starting: boolean
  readonly onStart: (input: RecreateInput) => void
  readonly onAnother: () => void
}) {
  const refused = recreation.study?.adult === false
  const input = refused ? undefined : recreation.input
  return (
    <div className="flex flex-col gap-2 border-b p-3 text-sm">
      {recreation.state === 'failed' ? (
        <p role="alert" className="flex gap-1.5 text-destructive">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          {recreation.problem ?? 'It stopped before it was done.'}
        </p>
      ) : null}
      <p className="text-muted-foreground">
        {refused
          ? 'Try again with photos of an adult.'
          : 'What was made so far stays in the character. Starting again begins with the first part.'}
      </p>
      <div className="flex gap-1.5">
        {input === undefined ? null : (
          <Button disabled={starting} onClick={() => onStart(input)}>
            {starting ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
            Start again
          </Button>
        )}
        <Button variant="outline" onClick={onAnother}>
          Use other photos
        </Button>
      </div>
    </div>
  )
}

/** What was asked: the words and the photos. */
function Request({input}: {readonly input: Recreation['input']}) {
  return (
    <div className="flex flex-col px-3 pt-3 text-sm">
      <Asked text={input?.notes || 'Recreate this person.'} paths={input?.pictures ?? []} />
    </div>
  )
}

/** A chat that began with the preset that recreates a person: its parts, then what is said afterwards. */
export function RecreationTalk({
  session,
  thread,
  starting,
  onStart,
  onAnother,
  onAgain,
}: {
  readonly session: string
  readonly thread: string
  readonly starting: boolean
  readonly onStart: (input: RecreateInput) => void
  readonly onAnother: () => void
  readonly onAgain: () => void
}) {
  const result = useQuery('recreate.status', {thread}, session)
  const recreation = AsyncResult.isSuccess(result) ? result.value.output : undefined
  const {invoke, pending: stopping} = useCommand('recreate:stop')
  // Between two steps nobody is at work for a moment. Who was stays in sight until then.
  const [now, setNow] = useState(recreation?.now)
  if (recreation?.now !== undefined && recreation.now !== now) setNow(recreation.now)
  const job = timelineIn(useAtomValue(conversationAtom(thread)))
  const maker = recreation?.maker
  const made = timelineIn(useAtomValue(maker === undefined ? noConversationAtom : conversationAtom(maker)))
  if (recreation === undefined) {
    const error = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined
    return (
      <div className="grid flex-1 place-items-center p-3">
        {error instanceof Error ? (
          <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
        ) : (
          <Spinner />
        )}
      </div>
    )
  }
  const running = isRunning(recreation)
  const active = activeStage(recreation)
  const {question, study} = recreation
  const after = saidAfter(made, job)

  return (
    <>
      <div className="flex min-h-10 shrink-0 items-center gap-2 border-b px-3 py-1.5">
        <h2 className="min-w-0 flex-1 text-sm font-semibold tracking-tight">{statusLine(recreation)}</h2>
        <span role="status" className="sr-only">
          {statusLine(recreation)}
        </span>
        {running ? (
          <Button
            variant="outline"
            size="sm"
            disabled={stopping}
            onClick={() => void invoke('agent.stop', {thread}, {session})}
          >
            <Square data-icon="inline-start" fill="currentColor" />
            Stop
          </Button>
        ) : null}
      </div>
      <Transcript
        timeline={after}
        label="Chat"
        onAgain={onAgain}
        intro={
          <>
            <Request input={recreation.input} />
            {study === undefined ? <div className="h-3" /> : <StudyView study={study} />}
            <ol aria-label="Parts" className="border-y">
              {recreation.stages.map(stage => (
                <Step key={stage.id} stage={stage} active={stage.id === active?.id} />
              ))}
            </ol>
            {recreation.state === 'done' ? <Finished recreation={recreation} onAnother={onAnother} /> : null}
            {recreation.state === 'failed' || recreation.state === 'stopped' ? (
              <Ended recreation={recreation} starting={starting} onStart={onStart} onAnother={onAnother} />
            ) : null}
          </>
        }
      />
      {running && now !== undefined && question === undefined ? <Live recreation={recreation} thread={now} /> : null}
    </>
  )
}
