import type {CommandInput} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import type * as Exit from 'effect/Exit'
import {AsyncResult, Atom} from 'effect/reactivity'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {foldWatch, type Timeline} from '~/components/agent/conversation'
import type {PresetId} from '~/components/agent/presets'
import {readPicture} from '~/components/agent/readPicture'
import {withClient} from '~/rpc/ExhClient'
import {readFile} from '~/rpc/files'
import {reconnectsAtom} from './events'
import {exhRuntime} from './runtime'

/** A conversation as it goes. It begins again with its connection. */
export const conversationAtom = Atom.family((thread: string) =>
  exhRuntime.atom(get => {
    get(reconnectsAtom)
    return Stream.unwrap(withClient(client => Effect.succeed(client['Agent.Watch']({thread})))).pipe(
      Stream.scan((): Timeline | undefined => undefined, foldWatch),
      Stream.filter(timeline => timeline !== undefined),
    )
  }),
)

export class PictureProblem extends Schema.TaggedError<PictureProblem>()('PictureProblem', {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
}

// Small copies of what this page gave, by the daemon's path. They show at once; after a reload the daemon has them.
const previews = new Map<string, string>()
export const previewOf = (path: string) => previews.get(path)

export interface KeepPicture {
  readonly file: File
  /** Hears the path that commands take. An atom has one result, and several pictures arrive at once. */
  readonly onEnd: (exit: Exit.Exit<string, unknown>) => void
}

/** Makes a picture fit and hands it to the daemon, also when the panel closes meanwhile. */
export const keepPictureAtom = exhRuntime
  .fn(
    ({file, onEnd}: KeepPicture) =>
      Effect.gen(function* () {
        const {bytes, preview} = yield* Effect.tryPromise({
          try: () => readPicture(file),
          catch: cause => new PictureProblem({reason: cause instanceof Error ? cause.message : String(cause)}),
        })
        const {path} = yield* withClient(client => client['Agent.KeepPicture']({bytes}))
        if (!previews.has(path)) previews.set(path, URL.createObjectURL(preview))
        return path
      }).pipe(Effect.onExit(exit => Effect.sync(() => onEnd(exit)))),
    {concurrent: true},
  )
  .pipe(Atom.keepAlive)

const fileAtom = Atom.family((path: string) => exhRuntime.atom(readFile(path)))

/** A file of the daemon as an address for an image, while something shows it. */
export const fileUrlAtom = Atom.family((path: string) =>
  Atom.make((get): AsyncResult.AsyncResult<string, unknown> => {
    const result = get(fileAtom(path))
    if (!AsyncResult.isSuccess(result))
      return AsyncResult.isFailure(result) ? AsyncResult.failure(result.cause) : AsyncResult.initial(true)
    const url = URL.createObjectURL(result.value.blob)
    get.addFinalizer(() => URL.revokeObjectURL(url))
    return AsyncResult.success(url)
  }).pipe(Atom.setIdleTTL('30 seconds')),
)

/** For a chat that is not there: nothing is asked of the daemon. */
export const noConversationAtom = Atom.make(AsyncResult.initial<Timeline>())

/** A picture on its way to the daemon: it has a path once it is there. */
export interface DraftPicture {
  readonly id: number
  readonly name: string
  readonly path?: string
  readonly problem?: string
}

/** What a recreation takes besides pictures and words. */
export interface RecreateOptions {
  readonly height: string
  readonly rounds: number
  readonly ask: boolean
}

export interface ChatDraft {
  readonly text: string
  readonly pictures: ReadonlyArray<DraftPicture>
  readonly preset?: PresetId | undefined
  readonly options: RecreateOptions
}

export const EMPTY_DRAFT: ChatDraft = {
  text: '',
  pictures: [],
  options: {height: '', rounds: 3, ask: false},
}

/** What is typed stays when the panel is closed. By session. */
export const chatDraftAtom = Atom.family((_session: string) => Atom.make(EMPTY_DRAFT).pipe(Atom.keepAlive))

/** Which chat is open: one by its id, a new one, or the newest when nobody chose. */
export type OpenTalk = {readonly thread: string} | 'new' | undefined

export const openChatAtom = Atom.family((_session: string) => Atom.make<OpenTalk>(undefined).pipe(Atom.keepAlive))

const stored = <A>(key: string, fallback: A): A => {
  try {
    return (JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null') as A | null) ?? fallback
  } catch {
    return fallback
  }
}
const store = (key: string, value: unknown) => globalThis.localStorage?.setItem(key, JSON.stringify(value))

/** What the person chose to run agents on. Empty until they do: the daemon then decides. */
export interface ModelChoice {
  readonly model?: string
  readonly effort?: string
}

const CHOICE_KEY = 'exh.agentModel'
const choiceAtom = Atom.make<ModelChoice>(stored(CHOICE_KEY, {})).pipe(Atom.keepAlive)
export const modelChoiceAtom = Atom.writable(
  get => get(choiceAtom),
  (context, next: ModelChoice) => {
    store(CHOICE_KEY, next)
    context.set(choiceAtom, next)
  },
)

export type RecreateInput = CommandInput<'recreate'>
