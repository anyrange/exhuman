import {useAtom, useAtomValue} from '@effect/atom-react'
import type {AgentTalk} from '@exhuman/contracts'
import * as Exit from 'effect/Exit'
import {AsyncResult} from 'effect/reactivity'
import {useState} from 'react'
import {failureOf, useCommand, useQuery} from '~/hooks/useCommand'
import {errorMessage} from '~/rpc/errors'
import {
  chatDraftAtom,
  conversationAtom,
  EMPTY_DRAFT,
  modelChoiceAtom,
  noConversationAtom,
  openChatAtom,
  type ChatDraft,
  type OpenTalk,
  type RecreateInput,
} from '~/state/agents'
import {agentPanelAtom} from '~/state/ui'
import {Composer} from './Composer'
import {isWorking} from './conversation'
import {LiveTranscript} from './LiveTranscript'
import {ModelPicker, type Models} from './ModelPicker'
import {chosenFor} from './models'
import {PresetList, PresetMenu, PresetSetup} from './PresetList'
import {presetOf, withPreset, type Preset} from './presets'
import {isRunning, readHeight} from './progress'
import {Answer, RecreationTalk} from './RecreationTalk'
import {TalkBar} from './TalkBar'
import {isArriving, pathsOf, usePictures} from './usePictures'

/** What a message of pictures alone says. */
const ONLY_PICTURES = 'Look at these pictures and make the character more like them.'

/** How far the recreation of a chat is, when it began as one. */
function useRecreation(session: string, talk: AgentTalk | undefined) {
  const recreates = talk?.kind === 'recreate'
  // The hook always reads something; the list is read anyway.
  const read = useQuery(recreates ? 'recreate.status' : 'agent.list', recreates ? {thread: talk.thread} : {}, session)
  if (!recreates || !AsyncResult.isSuccess(read)) return undefined
  const {output} = read.value
  return 'stages' in output ? output : undefined
}

export function Chat({
  session,
  talks,
  models,
  onClose,
}: {
  readonly session: string
  readonly talks: ReadonlyArray<AgentTalk>
  readonly models: Models
  readonly onClose: () => void
}) {
  const [opened, setOpened] = useAtom(openChatAtom(session))
  const [draft, setDraft] = useAtom(chatDraftAtom(session))
  const choice = useAtomValue(modelChoiceAtom)
  const panel = useAtomValue(agentPanelAtom)
  const {invoke, pending} = useCommand('agent.chat')
  const {invoke: control} = useCommand('agent.stop')
  const [problem, setProblem] = useState<string | undefined>(undefined)

  // A preset that someone chose waits in a new chat.
  const thread =
    opened === 'new' || (opened === undefined && draft.preset !== undefined)
      ? undefined
      : (opened?.thread ?? talks[0]?.thread)
  const current = talks.find(talk => talk.thread === thread)
  const recreation = useRecreation(session, current)
  const recreating = recreation !== undefined && isRunning(recreation)
  // Once a recreation is over, its chat goes on with the agent that made the person.
  const voice = current?.kind === 'recreate' ? recreation?.maker : thread
  const conversation = useAtomValue(voice === undefined ? noConversationAtom : conversationAtom(voice))
  const timeline = AsyncResult.isSuccess(conversation) ? conversation.value : undefined
  const working = recreating || isWorking(timeline)

  const preset = thread === undefined ? presetOf(draft.preset) : undefined
  const recreates = preset?.id === 'recreate'
  const paths = pathsOf(draft.pictures)
  const {height, problem: heightProblem} = readHeight(draft.options.height)
  const busy = recreates && talks.some(talk => talk.kind === 'recreate' && (talk.running || talk.waiting))
  // Nobody has begun to make the person, so nobody could answer.
  const nobody = current?.kind === 'recreate' && recreation?.maker === undefined
  const ready =
    !pending &&
    !nobody &&
    !busy &&
    !isArriving(draft.pictures) &&
    (preset?.photos === undefined ? draft.text.trim() !== '' || paths.length > 0 : paths.length > 0) &&
    !(recreates && heightProblem !== undefined)

  const change = (next: (draft: ChatDraft) => ChatDraft) => {
    setProblem(undefined)
    setDraft(next)
  }
  const intake = usePictures(draft.pictures, next => change(now => ({...now, pictures: next(now.pictures)})))
  const open = (next: OpenTalk) => {
    setProblem(undefined)
    setOpened(next)
  }

  /** Someone who went to another chat meanwhile stays there. */
  const follow = (next: string) => setOpened(now => (now === opened ? {thread: next} : now))

  const send = async (text: string, pictures: ReadonlyArray<string>) => {
    setProblem(undefined)
    const input = {
      text,
      ...(pictures.length === 0 ? {} : {pictures}),
      ...(thread === undefined ? {} : {thread}),
      ...chosenFor(models.harnesses, choice),
    }
    const exit = await invoke('agent.send', input, {session, quiet: true})
    const failure = failureOf(exit)
    if (failure !== undefined) setProblem(errorMessage(failure))
    // A message to a recreation is answered by its maker, and stays in the same chat.
    if (Exit.isSuccess(exit) && thread === undefined) follow(exit.value.output.thread)
    return Exit.isSuccess(exit)
  }

  const recreate = async (input: RecreateInput) => {
    setProblem(undefined)
    const exit = await invoke('recreate', input, {session, quiet: true})
    const failure = failureOf(exit)
    if (failure !== undefined) setProblem(errorMessage(failure))
    if (Exit.isFailure(exit)) return false
    follow(exit.value.output.thread)
    return true
  }

  const sendDraft = async () => {
    const sent = draft
    const text = sent.text.trim()
    const ok = recreates
      ? await recreate({
          pictures: paths,
          notes: text,
          ...(height === undefined ? {} : {height}),
          rounds: sent.options.rounds,
          ask: sent.options.ask,
          ...chosenFor(models.harnesses, choice),
        })
      : await send(text || ONLY_PICTURES, paths)
    // What was added while it was on its way stays.
    if (ok)
      setDraft(now => ({
        ...EMPTY_DRAFT,
        text: now.text === sent.text ? '' : now.text,
        pictures: now.pictures.filter(one => !sent.pictures.includes(one)),
      }))
  }

  const pick = (next: Preset) => {
    // A recreation is a chat of its own; the others can also go on with this one.
    if (next.photos !== undefined) open('new')
    change(now => ({...now, preset: next.photos === undefined ? undefined : next.id, text: withPreset(now.text, next)}))
  }
  const another = () => {
    open('new')
    setDraft({...EMPTY_DRAFT, preset: 'recreate'})
  }

  const content = () => {
    if (thread === undefined) {
      const hint = preset?.photos
      return preset === undefined || hint === undefined ? (
        <PresetList onPick={pick} />
      ) : (
        <PresetSetup
          preset={preset}
          hint={hint}
          pictures={draft.pictures}
          intake={intake}
          options={draft.options}
          onOptions={options => change(now => ({...now, options}))}
          onBack={() => change(now => ({...now, preset: undefined, text: now.text === preset.text ? '' : now.text}))}
        />
      )
    }
    return current?.kind === 'recreate' ? (
      <RecreationTalk
        key={thread}
        session={session}
        thread={thread}
        starting={pending}
        onStart={input => void recreate(input)}
        onAnother={another}
        onAgain={() => void send('Try that again, please.', [])}
      />
    ) : (
      <LiveTranscript
        key={thread}
        thread={thread}
        label="Chat"
        onAgain={() => void send('Try that again, please.', [])}
      />
    )
  }

  const placeholder = nobody
    ? recreation === undefined || recreating
      ? 'You can add something once it starts on the figure'
      : 'This one ended early. Start again, or begin a new chat'
    : recreates
      ? 'Anything to keep or change? The coat from the second photo, no glasses'
      : working
        ? 'Add something while it works'
        : 'Describe a change'
  const question = recreation?.question

  return (
    <div className="flex min-h-0 flex-1 flex-col" {...intake.target}>
      <TalkBar
        talks={talks}
        current={current}
        onOpen={next => open({thread: next})}
        onNew={() => {
          open('new')
          setDraft(now => ({...now, preset: undefined}))
        }}
        onClose={onClose}
      />
      {content()}
      {recreation !== undefined && question !== undefined ? (
        <Answer key={question.id} session={session} recreation={recreation} question={question} />
      ) : (
        <Composer
          placeholder={placeholder}
          text={draft.text}
          pictures={preset?.photos === undefined ? draft.pictures : undefined}
          intake={intake}
          ready={ready}
          sending={pending}
          sendLabel={recreates ? 'Recreate' : undefined}
          problem={problem ?? (busy ? 'This character is being recreated already. Stop that first.' : undefined)}
          focus={panel.focus === true ? `${thread} ${draft.preset}` : undefined}
          disabled={nobody}
          onText={text => change(now => ({...now, text}))}
          onSend={() => void sendDraft()}
          onStop={
            working && !recreating && voice !== undefined
              ? () => void control('agent.stop', {thread: voice}, {session})
              : undefined
          }
        >
          {thread === undefined && preset === undefined ? null : <PresetMenu onPick={pick} />}
          {recreating ? null : (
            <ModelPicker models={models} before={timeline?.runs.findLast(({model}) => model !== undefined)?.model} />
          )}
        </Composer>
      )}
    </div>
  )
}
