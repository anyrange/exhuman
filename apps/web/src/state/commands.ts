import {findCommand, type CommandInput, type CommandOutput, type KnownCommandName} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import {AsyncResult, Atom} from 'effect/reactivity'
import {commandOf, invokeAny, type Invoked} from '~/rpc/commands'
import {UnexpectedOutput, type ClientError} from '~/rpc/errors'
import {
  agentKey,
  agentSeqAtom,
  agentsSeqAtom,
  playbackSeqAtom,
  reconnectsAtom,
  resyncsAtom,
  revisionAtom,
  sessionsSeqAtom,
  snapshotsSeqAtom,
} from './events'
import {CLIENT_LABEL, exhRuntime} from './runtime'

interface QueryKey {
  readonly command: string
  readonly session: string | undefined
  readonly input: unknown
}

// What these return does not depend on the character, so an edit does not make them stale. A
// daemon that restarted may know other things, so a new connection does.
const CONSTANT: ReadonlySet<string> = new Set(['catalog.list', 'agent.models'])

/** What agents say and do changes with `agents.changed`, not with each edit they make. */
const isAboutAgents = (name: string) => name.startsWith('agent.') || name === 'recreate.status'

const threadIn = (input: unknown) =>
  Predicate.hasProperty(input, 'thread') && Predicate.isString(input.thread) ? input.thread : undefined

const queryFamily = Atom.family((key: string) => {
  const {command: name, session, input}: QueryKey = JSON.parse(key)
  const constant = CONSTANT.has(name)
  const query = exhRuntime.atom(get => {
    // Events were dropped: whatever they said is unknown, so every read is made again.
    get(resyncsAtom)
    if (constant) get(reconnectsAtom)
    else if (session !== undefined && isAboutAgents(name)) {
      get(reconnectsAtom)
      const thread = threadIn(input)
      get(thread === undefined ? agentsSeqAtom(session) : agentSeqAtom(agentKey(session, thread)))
    } else if (session !== undefined) get(revisionAtom(session))
    if (session !== undefined && name.startsWith('snapshot.')) get(snapshotsSeqAtom(session))
    if (session !== undefined && name === 'pose.params') get(playbackSeqAtom(session))
    if (name.startsWith('session.')) get(sessionsSeqAtom)
    const command = findCommand(name)
    if (command === undefined) {
      return Effect.fail(new UnexpectedOutput({command: name, detail: 'Not in the contract registry.'}))
    }
    return invokeAny(command, input, {client: CLIENT_LABEL, session})
  })
  return constant ? Atom.keepAlive(query) : query
})

export type QueryResult<N extends KnownCommandName> = AsyncResult.AsyncResult<Invoked<CommandOutput<N>>, ClientError>

export const commandQueryAtom = <N extends KnownCommandName>(name: N, input: CommandInput<N>, session?: string) =>
  queryFamily(JSON.stringify({command: name, session, input} satisfies QueryKey)) as Atom.Atom<QueryResult<N>>

export interface RunArgs {
  readonly name: KnownCommandName
  readonly input: unknown
  readonly session?: string | undefined
  readonly coalesce?: string | undefined
  readonly includeImage?: boolean | undefined
}

export const runCommandAtom = Atom.family((_site: string) =>
  exhRuntime.fn(
    (args: RunArgs) =>
      invokeAny(commandOf(args.name), args.input, {
        client: CLIENT_LABEL,
        session: args.session,
        coalesce: args.coalesce,
        includeImage: args.includeImage,
      }),
    {concurrent: true},
  ),
)
