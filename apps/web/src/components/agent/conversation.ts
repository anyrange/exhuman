import {applyEvent, type FeedEvent, type ThreadTimeline, type TimelineRun} from '@anyrange/nest/schemas'
import * as Predicate from 'effect/Predicate'
import {AsyncResult} from 'effect/reactivity'

export type Timeline = typeof ThreadTimeline.Type
export type Turn = typeof TimelineRun.Type
export type TurnItem = Turn['items'][number]
export type WatchPart =
  | {readonly type: 'timeline'; readonly timeline: Timeline}
  | {readonly type: 'event'; readonly event: typeof FeedEvent.Type}

/** The first part is the conversation as it is; it comes again after a lost connection. */
export const foldWatch = (timeline: Timeline | undefined, part: WatchPart): Timeline | undefined =>
  part.type === 'timeline' ? part.timeline : timeline === undefined ? undefined : applyEvent(timeline, part.event)

const ENDED: ReadonlySet<string> = new Set(['succeeded', 'failed', 'cancelled', 'interrupted'])
export const isOver = (turn: Turn) => ENDED.has(turn.state)

export const isWorking = (timeline: Timeline | undefined) =>
  timeline !== undefined && timeline.runs.some(turn => !isOver(turn) && turn.state !== 'waiting')

const EMPTY: Timeline = {
  thread: '',
  title: '',
  status: 'idle',
  totalRuns: 0,
  hasMore: false,
  hasNewer: false,
  after: 0,
  runs: [],
}

/** What was said to the maker of a person once the recreation was over. Before, it was given its work. */
export const saidAfter = (made: Timeline | undefined, job: Timeline | undefined): Timeline => {
  const over = job?.runs.at(-1)?.completedAt
  if (made === undefined || over === undefined) return EMPTY
  return {...made, hasMore: false, runs: made.runs.filter(({createdAt}) => createdAt >= over)}
}

export const timelineIn = (result: AsyncResult.AsyncResult<Timeline, unknown>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined

const SENT_WITH = /\n*The attached pictures, as the path a command takes: (.+)$/

/** A message as the person wrote it: a daemon that hands one to a working agent adds the paths of its pictures. */
export const withoutPaths = (text: string) => {
  const paths = SENT_WITH.exec(text)?.[1]
  return {text: text.replace(SENT_WITH, ''), pictures: paths === undefined ? [] : paths.split(', ')}
}

export interface Trouble {
  readonly what: string
  /** What the person can do. */
  readonly advice: string
}

const find = (value: unknown, name: string, accept: (found: string) => boolean): string | undefined => {
  if (Array.isArray(value)) {
    for (const item of value.toReversed()) {
      const found = find(item, name, accept)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (!Predicate.isObject(value)) return undefined
  const own = (value as Record<string, unknown>)[name]
  if (typeof own === 'string' && accept(own)) return own
  return find(Object.values(value), name, accept)
}

const TROUBLES: Readonly<Record<string, Trouble>> = {
  auth: {
    what: 'Your coding agent is signed out.',
    advice: 'Open Claude Code or Codex on this computer, sign in, then try again.',
  },
  usage_limit: {
    what: "Your plan's limit is reached.",
    advice: 'Try again when it resets, or pick another model.',
  },
  provider: {what: 'The AI service had a problem.', advice: 'Try again in a minute, or pick another model.'},
  timeout: {what: 'It took too long and was stopped.', advice: 'Try again. A smaller step at a time helps.'},
  idle: {what: 'It went silent and was stopped.', advice: 'Try again.'},
}

/** Why a turn failed. */
export const troubleOf = (error: unknown): Trouble => {
  const kind = find(error, 'kind', name => name in TROUBLES)
  const known = kind === undefined ? undefined : TROUBLES[kind]
  if (known !== undefined) return known
  const said = typeof error === 'string' ? error : find(error, 'message', text => text.trim() !== '')
  return {what: said ?? 'It stopped before it was done.', advice: 'Try again, or start a new chat.'}
}
