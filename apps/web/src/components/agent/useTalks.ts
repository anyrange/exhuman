import type {AgentTalk} from '@exhuman/contracts'
import {AsyncResult} from 'effect/reactivity'
import {useQuery} from '~/hooks/useCommand'

/** The conversations about a character, newest first. Undefined until they are read. */
export function useTalks(session: string) {
  const result = useQuery('agent.list', {}, session)
  return AsyncResult.isSuccess(result) ? result.value.output.talks : undefined
}

export type Work = 'idle' | 'working' | 'waiting'

/** What the agents of a character do now. One that waits for the person comes first. */
export const workOf = (talks: ReadonlyArray<AgentTalk>): Work =>
  talks.some(talk => talk.waiting) ? 'waiting' : talks.some(talk => talk.running) ? 'working' : 'idle'
