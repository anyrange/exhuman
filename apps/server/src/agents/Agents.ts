// The agents inside exhuman: conversations about a character, and recreations from pictures. Nest runs
// them and keeps what was said; this service knows which character each is about.
import type {FeedEvent, ThreadTimeline} from '@anyrange/nest/schemas'
import type {Nest} from '@anyrange/nest/effect'
import {
  ARTIST,
  FeatureUnavailable,
  InternalError,
  InvalidInput,
  NotFound,
  RECREATE,
  RecreateGiven,
  recreationOf,
  type AgentHarness,
  type AgentTalk,
  type CommandError,
  type Recreation,
} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import * as Activity from '../services/Activity.ts'
import * as DaemonLog from '../services/DaemonLog.ts'
import * as EventHub from '../services/EventHub.ts'
import type {SessionError} from '../services/LiveSession.ts'
import * as Sessions from '../services/Sessions.ts'
import * as NestHost from './NestHost.ts'
import * as pictures from './pictures.ts'

type NestService = Nest['Service']
type Thread = Effect.Success<ReturnType<NestService['threads']['list']>>[number]
type Catalog = Effect.Success<ReturnType<NestService['catalog']>>

interface On {
  readonly model?: string | undefined
  readonly effort?: string | undefined
}
export interface Message extends On {
  readonly session: string
  readonly thread?: string | undefined
  readonly text: string
  /** Absolute paths. */
  readonly pictures: ReadonlyArray<string>
}
export interface RecreateRequest extends On {
  readonly session: string
  readonly pictures: ReadonlyArray<string>
  readonly notes: string
  readonly height?: number | undefined
  readonly rounds: number
  readonly ask: boolean
}
export interface Conversation extends AgentTalk {
  readonly messages: ReadonlyArray<{readonly by: 'person' | 'agent'; readonly text: string}>
  readonly problem?: string
}
export interface Started {
  readonly thread: string
  readonly session: string
}
/** A conversation by its id, or the newest recreation of a session. */
export interface Which {
  readonly thread?: string | undefined
  readonly session: string
}
export type Watched =
  | {readonly type: 'timeline'; readonly timeline: ThreadTimeline}
  | {readonly type: 'event'; readonly event: FeedEvent}

export class Agents extends Context.Service<
  Agents,
  {
    readonly models: (
      refresh: boolean,
    ) => Effect.Effect<{readonly harnesses: ReadonlyArray<AgentHarness>; readonly model: string | null}, CommandError>
    /** The conversations about a session, or about every one. */
    readonly talks: (session: string | undefined) => Effect.Effect<ReadonlyArray<AgentTalk>, CommandError>
    /** Says something, in a new conversation unless `thread` names one. */
    readonly send: (message: Message) => Effect.Effect<Started, SessionError>
    readonly read: (thread: string, wait: boolean) => Effect.Effect<Conversation, CommandError>
    readonly stop: (thread: string) => Effect.Effect<boolean, CommandError>
    readonly forget: (thread: string) => Effect.Effect<boolean, CommandError>
    readonly recreate: (request: RecreateRequest) => Effect.Effect<Started, SessionError>
    readonly recreation: (which: Which) => Effect.Effect<Recreation, CommandError>
    /** Approves the part that waits, or says what to change. */
    readonly answer: (which: Which, change: string | undefined) => Effect.Effect<void, CommandError>
    /** A conversation as it is, then everything that changes it. */
    readonly watch: (thread: string) => Stream.Stream<Watched, CommandError>
  }
>()('exh/agents/Agents') {}

const ACTIVE = ['queued', 'running', 'waiting_children', 'paused'] as const
const OPEN = [...ACTIVE, 'waiting'] as const
const isActive = (state: string) => ACTIVE.some(one => one === state)

/** After these the list of conversations reads differently. */
const TELLING = new Set([
  'thread.created',
  'thread.deleted',
  'thread.titled',
  'run.started',
  'run.succeeded',
  'run.failed',
  'run.cancelled',
  'run.interrupted',
  'run.paused',
  'run.resumed',
  'run.waiting',
  'request.opened',
  'request.resolved',
  'step.started',
  'step.completed',
  'step.failed',
])

const given = Schema.decodeUnknownOption(RecreateGiven)

const PERSON = {kind: 'user', id: 'person'} as const

/** The first line of what was asked, cut between words. */
const titleOf = (text: string) => {
  const line = text.trim().split('\n')[0] ?? ''
  return line.length <= 70 ? line : `${line.slice(0, 70).replace(/\s+\S*$/, '')}…`
}

/** A person's threads. Those that a recreation started for its agents are read through it. */
const isTalk = (thread: Thread) =>
  (thread.agent === ARTIST || thread.agent === RECREATE) && thread.origin.kind === 'caller'

const talkOf = ({id, project, agent, title, updatedAt, status}: Thread): AgentTalk => ({
  thread: id,
  session: project,
  kind: agent === RECREATE ? 'recreate' : 'chat',
  title,
  updatedAt,
  running: isActive(status),
  waiting: status === 'waiting' || status === 'waiting_question' || status === 'waiting_approval',
})

const harnessOf = (entry: Catalog[number]): AgentHarness => ({
  id: entry.name,
  name: entry.label,
  ready: entry.available,
  ...(entry.unavailable === undefined ? {} : {problem: entry.unavailable.message}),
  models: entry.models.map(model => {
    const reasoning = model.options.find(({role, id}) => role === 'reasoning' || id === 'effort')
    return {
      id: `${entry.name}/${model.id}`,
      name: model.label,
      efforts: (reasoning?.values ?? []).map(({id, label}) => ({id, label})),
      ...(typeof reasoning?.default === 'string' ? {effort: reasoning.default} : {}),
    }
  }),
})

/** Renders are read by their path. Sent inside a conversation, those of one evening are hundreds of MB. */
const withoutBytes = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutBytes)
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value)
  const isPicture = (value as {type?: unknown}).type === 'image'
  return Object.fromEntries(entries.map(([key, item]) => [key, isPicture && key === 'data' ? '' : withoutBytes(item)]))
}

/** What went wrong, for a person. */
const problemOf = (error: unknown): string | undefined => {
  if (error === undefined || error === null) return undefined
  if (typeof error === 'string') return error
  const {message, reason, details} = error as Record<string, unknown>
  return [message, details, reason].find(one => typeof one === 'string') as string | undefined
}

const make = Effect.gen(function* () {
  const activity = yield* Activity.Activity
  const events = yield* EventHub.EventHub
  const host = yield* NestHost.NestHost
  const log = yield* DaemonLog.DaemonLog
  const sessions = yield* Sessions.Sessions
  const scope = yield* Effect.scope

  /** What Nest refuses, as an error of a command. */
  const refusal =
    (operation: string) =>
    (error: unknown): CommandError => {
      const {_tag: tag, reason, message} = error as {_tag?: string; reason?: string; message?: string}
      if (tag === 'InvalidDispatch' && reason === 'no_harness')
        return new FeatureUnavailable({feature: 'agents', reason: String(message), hint: SIGN_IN})
      if (tag === 'InvalidDispatch' || tag === 'InvalidAnswer') return new InvalidInput({reason: String(message)})
      log.line(`agents, ${operation}: ${String(error)}`)
      return new InternalError({operation})
    }
  const asked = <A, E>(operation: string, effect: Effect.Effect<A, E>) => Effect.mapError(effect, refusal(operation))

  /** The daemon stays up while agents work. One that waits for a person holds nothing: it goes on after a restart. */
  let holding: Scope.Closeable | undefined
  const hold = Effect.fnUntraced(function* (nest: NestService) {
    const busy = (yield* nest.runs.list({states: ACTIVE, limit: 1})).length > 0
    if (busy && holding === undefined) {
      holding = yield* Scope.fork(scope)
      yield* Effect.provideService(activity.watching, Scope.Scope, holding)
    } else if (!busy && holding !== undefined) {
      const done = holding
      holding = undefined
      yield* Scope.close(done, Exit.void)
    }
  })

  const nest = yield* Effect.cached(
    Effect.tap(host.nest, nest =>
      Effect.gen(function* () {
        const after = yield* nest.eventsHead
        yield* hold(nest)
        yield* nest.events({after, live: false}).pipe(
          Stream.runForEach(({event, thread, project}) => {
            if (!TELLING.has(event.type)) return Effect.void
            events.publish({type: 'agents.changed', session: project, thread, at: new Date().toISOString()})
            return hold(nest)
          }),
          Effect.catchCause(cause => Effect.sync(() => log.line(`agents: the feed ended: ${String(cause)}`))),
          Effect.forkIn(scope),
        )
      }).pipe(Effect.mapError(refusal('starting the agents'))),
    ),
  )
  // Work that a daemon left behind goes on in the next one, without holding up its start.
  if (host.known()) yield* Effect.forkScoped(Effect.ignore(nest))

  const detailOf = Effect.fnUntraced(function* (thread: string) {
    const found = yield* asked('reading a conversation', (yield* nest).threads.read(thread))
    if (Option.isNone(found))
      return yield* new NotFound({resource: 'agentThread', id: thread, hint: 'agent.list has them all.'})
    return found.value
  })

  const timelineOf = Effect.fnUntraced(function* (thread: string) {
    yield* detailOf(thread)
    return yield* asked('reading a conversation', (yield* nest).threads.timeline(thread))
  })

  const talks = Effect.fn('Agents.talks')(function* (session: string | undefined) {
    // Nothing was ever said here, and asking must not start anything.
    if (!host.known()) return []
    const all = yield* asked(
      'listing the conversations',
      (yield* nest).threads.list(session === undefined ? {} : {project: session}),
    )
    // A finished recreation is at work again when its maker answers what was said afterwards.
    const working = new Set(
      all.flatMap(({origin, status}) => (origin.kind === 'agent' && isActive(status) ? [origin.parentThread] : [])),
    )
    return all.filter(isTalk).map(thread => {
      const talk = talkOf(thread)
      return working.has(thread.id) ? {...talk, running: true} : talk
    })
  })

  const models = Effect.fn('Agents.models')(function* (refresh: boolean) {
    const running = yield* nest
    const catalog = yield* running.catalog({refresh})
    const saved = yield* asked('reading the default model', running.defaultModel.get)
    const first = catalog.find(({available}) => available)
    const model = Option.isSome(saved)
      ? saved.value.model
      : first === undefined
        ? null
        : first.defaultModel === undefined
          ? first.name
          : `${first.name}/${first.defaultModel}`
    // What is not installed is not a choice to show a person.
    return {harnesses: catalog.filter(({installed}) => installed).map(harnessOf), model}
  })

  /** What to run on: as asked, else as the conversation did, else the default. */
  const choose = Effect.fnUntraced(function* ({model, effort}: On, before?: string) {
    const chosen = model ?? before ?? (yield* models(false)).model
    if (chosen === null)
      return yield* new FeatureUnavailable({
        feature: 'agents',
        reason: 'No coding agent on this computer can run now.',
        hint: SIGN_IN,
      })
    const {accessFor} = yield* Effect.promise(() => import('./crew.ts'))
    return {model: chosen, ...(effort === undefined ? {} : {options: {effort}}), ...accessFor(chosen)}
  })

  const attach = Effect.fnUntraced(function* (paths: ReadonlyArray<string>) {
    const running = yield* nest
    const {keepIn} = yield* Effect.promise(() => import('./nest.ts'))
    return yield* asked(
      'keeping a picture',
      Effect.forEach(paths, path => Effect.map(keepIn(running)(path), id => ({id}))),
    )
  })

  /** The character has to be there before anyone works on it. */
  const present = Effect.fnUntraced(function* (session: string) {
    const known = (yield* sessions.list).some(({name}) => name === session)
    if (known) yield* sessions.get(session)
    else yield* sessions.open(session, {preset: 'neutral'})
  })

  const recreationIn = Effect.fnUntraced(function* (thread: string) {
    const timeline = yield* timelineOf(thread)
    const last = timeline.runs.at(-1)
    const job =
      last === undefined ? Option.none() : yield* asked('reading a recreation', (yield* nest).runs.read(last.run))
    const input = Option.flatMap(job, ({runData}) => given(runData))
    const found = {...recreationOf(timeline), ...(Option.isSome(input) ? {input: input.value} : {})}
    const running = last?.items
      .flatMap(item => (item.kind === 'step' && item.step.status === 'running' ? [item.step] : []))
      .find(step => step.run !== undefined)
    if (running?.run === undefined) return found
    const run = yield* asked('reading a recreation', (yield* nest).runs.read(running.run))
    if (Option.isNone(run)) return found
    const now = run.value.thread
    // Its first attempt has no result yet that would name it.
    return {...found, now, ...(run.value.agent === ARTIST ? {maker: now} : {})}
  })

  const newest = Effect.fnUntraced(function* ({thread, session}: Which) {
    if (thread !== undefined) {
      const {thread: found} = yield* detailOf(thread)
      if (found.agent === RECREATE) return thread
      return yield* new NotFound({
        resource: 'recreation',
        id: session,
        hint: `${thread} is a chat: agent.read ${thread}`,
      })
    }
    const found = (yield* talks(session)).find(({kind}) => kind === 'recreate')
    if (found === undefined)
      return yield* new NotFound({resource: 'recreation', id: session, hint: 'Start one: exh recreate portrait.jpg'})
    return found.thread
  })

  /** Who answers in a conversation: in a recreation, the agent that makes the person. */
  const voiceOf = Effect.fnUntraced(function* (thread: string) {
    const detail = yield* detailOf(thread)
    if (detail.thread.agent !== RECREATE) return detail
    const {maker} = yield* recreationIn(thread)
    if (maker === undefined)
      return yield* new InvalidInput({
        reason: 'The pictures are still being studied, so there is nobody to tell it yet.',
        hint: 'Try again in a minute, or start over with --notes.',
      })
    return yield* detailOf(maker)
  })

  const send = Effect.fn('Agents.send')(function* (message: Message) {
    const running = yield* nest
    const kept = yield* Effect.forEach(message.pictures, pictures.keepFile)
    const attachments = yield* attach(kept)
    const known = message.thread === undefined ? undefined : yield* voiceOf(message.thread)
    const session = known?.thread.project ?? message.session
    yield* present(session)
    const where = kept.length === 0 ? '' : `The attached pictures, as the path a command takes: ${kept.join(', ')}`

    const working = known?.runs.find(({state}) => state === 'running')
    if (known !== undefined && working !== undefined) {
      const run = yield* asked('reading a conversation', running.run(working.id))
      if (Option.isSome(run)) {
        const text = [message.text, where].filter(part => part !== '').join('\n\n')
        yield* asked('telling the agent', run.value.steer(text, {attachments, actor: PERSON}))
        return {thread: known.thread.id, session}
      }
    }
    const on = yield* choose(message, known?.runs.findLast(({model}) => model !== undefined)?.model)
    const run = yield* asked(
      'starting the agent',
      running.dispatch(ARTIST, {
        message: message.text,
        project: session,
        actor: PERSON,
        ...on,
        ...(attachments.length === 0 ? {} : {attachments}),
        ...(where === '' ? {} : {context: where}),
        ...(known === undefined ? {title: titleOf(message.text)} : {thread: known.thread.id}),
      }),
    )
    return {thread: run.thread, session}
  })

  /** Waits until nobody works in a conversation: it is done, or waits for the person. */
  const settled = Effect.fnUntraced(function* (thread: string) {
    const running = yield* nest
    for (;;) {
      const after = yield* asked('waiting for the agent', running.eventsHead)
      const {status} = (yield* detailOf(thread)).thread
      if (!isActive(status)) return
      yield* asked(
        'waiting for the agent',
        running.events({thread, after, live: false}).pipe(Stream.take(1), Stream.runDrain),
      )
    }
  })

  const read = Effect.fn('Agents.read')(function* (thread: string, wait: boolean) {
    if (wait) yield* settled(thread)
    const talk = talkOf((yield* detailOf(thread)).thread)
    const isStudying = (error: CommandError) => error._tag === 'InvalidInput'
    const voice = yield* Effect.catchIf(Effect.map(voiceOf(thread), Option.some), isStudying, () =>
      Effect.succeed(Option.none()),
    )
    const messages = Option.match(voice, {
      onNone: () => [],
      onSome: ({transcript}) =>
        transcript.flatMap(({message, text}) => [
          {by: 'person' as const, text: message},
          ...(text === undefined || text === '' ? [] : [{by: 'agent' as const, text}]),
        ]),
    })
    const last = (yield* timelineOf(thread)).runs.at(-1)
    const problem = last?.state === 'failed' ? (problemOf(last.error) ?? 'It stopped before it was done.') : undefined
    return {...talk, messages, ...(problem === undefined ? {} : {problem})}
  })

  const stop = Effect.fn('Agents.stop')(function* (thread: string) {
    const running = yield* nest
    const openOf = ({runs}: Effect.Success<ReturnType<typeof detailOf>>) =>
      runs.filter(({state}) => OPEN.some(one => one === state))
    const detail = yield* detailOf(thread)
    const own = openOf(detail)
    // Once a recreation is done, its maker is the one who works.
    const {maker} = own.length > 0 || detail.thread.agent !== RECREATE ? {} : yield* recreationIn(thread)
    const open = maker === undefined ? own : openOf(yield* detailOf(maker))
    // The newest first, or the next in line would begin.
    for (const {id} of open.toReversed()) {
      const run = yield* asked('stopping the agent', running.run(id))
      if (Option.isSome(run)) yield* asked('stopping the agent', run.value.cancel({actor: PERSON}))
    }
    return open.length > 0
  })

  const forget = Effect.fn('Agents.forget')(function* (thread: string) {
    const running = yield* nest
    const {runs} = yield* detailOf(thread)
    const children = yield* asked(
      'forgetting a conversation',
      Effect.forEach(runs, ({id}) => running.runs.children(id)),
    )
    yield* stop(thread)
    const threads = new Set([...children.flat().map(run => run.thread), thread])
    for (const id of threads) yield* asked('forgetting a conversation', running.threads.remove(id, {force: true}))
    return true
  })

  const recreate = Effect.fn('Agents.recreate')(function* (request: RecreateRequest) {
    const {session, notes, height, rounds, ask} = request
    const running = yield* nest
    const busy = (yield* talks(session)).find(talk => talk.kind === 'recreate' && (talk.running || talk.waiting))
    if (busy !== undefined)
      return yield* new InvalidInput({
        reason: `Session "${session}" is being recreated already, in ${busy.thread}.`,
        hint: `Stop it with \`exh agent.stop ${busy.thread}\`, or use another --session.`,
      })
    const {options, model} = yield* choose(request)
    const kept = yield* Effect.forEach(request.pictures, pictures.keepFile)
    yield* present(session)
    const run = yield* asked(
      'starting the recreation',
      running.dispatch(RECREATE, {
        message: notes === '' ? 'Recreate this person.' : notes,
        title: titleOf(notes === '' ? 'Recreation' : notes),
        project: session,
        actor: PERSON,
        attachments: yield* attach(kept),
        runData: {
          pictures: kept,
          notes,
          rounds,
          ask,
          model,
          ...(height === undefined ? {} : {height}),
          ...(options === undefined ? {} : {effort: options.effort}),
        },
      }),
    )
    return {thread: run.thread, session}
  })

  const recreation = Effect.fn('Agents.recreation')(function* (which: Which) {
    return yield* recreationIn(yield* newest(which))
  })

  const answer = Effect.fn('Agents.answer')(function* (which: Which, change: string | undefined) {
    const {question, thread} = yield* recreation(which)
    if (question === undefined)
      return yield* new InvalidInput({
        reason: 'Nothing waits for an answer.',
        hint: `To tell the agent something, use \`exh agent.send\` with --thread ${thread}.`,
      })
    const {ANSWER, APPROVE} = yield* Effect.promise(() => import('./Recreate.ts'))
    yield* asked(
      'answering',
      (yield* nest).requests.answer(question.id, {answers: {[ANSWER]: change ?? APPROVE}}, {actor: PERSON}),
    )
  })

  const watch = (thread: string) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const timeline = yield* timelineOf(thread)
        const feed = (yield* nest).events({thread, after: timeline.after ?? 0})
        return Stream.concat(
          Stream.make<ReadonlyArray<Watched>>({type: 'timeline', timeline: withoutBytes(timeline) as ThreadTimeline}),
          feed.pipe(
            Stream.map((event): Watched => ({type: 'event', event: withoutBytes(event) as FeedEvent})),
            Stream.mapError(refusal('following a conversation')),
          ),
        )
      }),
    )

  return Agents.of({models, talks, send, read, stop, forget, recreate, recreation, answer, watch})
})

const SIGN_IN = 'Install and sign in to Claude Code (`claude`) or Codex (`codex`), then `exh agent.models --refresh`.'

export const layer = Layer.effect(Agents, make)
