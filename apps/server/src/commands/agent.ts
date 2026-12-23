// agent.* and recreate: talking to the coding agents that work inside exhuman.
import * as Effect from 'effect/Effect'
import * as Agents from '../agents/Agents.ts'
import {absolute} from '../services/Files.ts'
import type {Caller, DaemonHandlers} from './handler.ts'

const sessionOf = ({sessionName}: Caller) => sessionName ?? 'default'
const absolutes = (paths: ReadonlyArray<string>, {cwd}: Caller) => paths.map(path => absolute(path, cwd))

export const agentHandlers: DaemonHandlers = {
  'agent.models': (_caller, {refresh}) => Agents.Agents.use(agents => agents.models(refresh)),
  'agent.list': (caller, {all}) =>
    Agents.Agents.use(agents => Effect.map(agents.talks(all ? undefined : sessionOf(caller)), talks => ({talks}))),
  'agent.send': (caller, {pictures = [], ...message}) =>
    Agents.Agents.use(agents =>
      agents.send({...message, pictures: absolutes(pictures, caller), session: sessionOf(caller)}),
    ),
  'agent.read': (_caller, {thread, wait}) => Agents.Agents.use(agents => agents.read(thread, wait)),
  'agent.stop': (_caller, {thread}) =>
    Agents.Agents.use(agents => Effect.map(agents.stop(thread), stopped => ({stopped}))),
  'agent.forget': (_caller, {thread}) =>
    Agents.Agents.use(agents => Effect.map(agents.forget(thread), forgotten => ({forgotten}))),
  recreate: (caller, {pictures, ...request}) =>
    Agents.Agents.use(agents =>
      agents.recreate({...request, pictures: absolutes(pictures, caller), session: sessionOf(caller)}),
    ),
  'recreate.status': (caller, {thread}) =>
    Agents.Agents.use(agents => agents.recreation({thread, session: sessionOf(caller)})),
  'recreate.answer': (caller, {thread, change}) =>
    Agents.Agents.use(agents =>
      Effect.as(agents.answer({thread, session: sessionOf(caller)}, change), {approved: change === undefined}),
    ),
}
