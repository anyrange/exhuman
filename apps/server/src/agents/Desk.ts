// What the tools and the job of the agents need of the daemon. Nest takes both as values and is built
// before the command runner can reach it, so they find the runner here once there is one.
import {join} from 'node:path'
import type {CommandError} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {paths} from '../paths.ts'
import type {RunRequest} from '../services/CommandRunner.ts'

type Run = (request: RunRequest) => Effect.Effect<unknown, CommandError>

/** What an agent asks for: a command on the character of its conversation. */
export interface Order {
  readonly command: string
  readonly input?: unknown
  readonly session: string
  /** Who asks, as history names it. */
  readonly agent: string
}

export class Desk extends Context.Service<
  Desk,
  {
    readonly openRunner: (run: Run) => Effect.Effect<void>
    /** Run a command, waiting for the daemon to be up. It writes files only where agents may. */
    readonly run: (order: Order) => Effect.Effect<unknown, CommandError>
  }
>()('exh/agents/Desk') {}

/** Where the relative paths of an agent start: a folder for each character. */
export const folderOf = (session: string) => join(paths().agents, 'files', session)

const make = Effect.gen(function* () {
  const runner = yield* Deferred.make<Run>()
  return Desk.of({
    openRunner: run => Effect.asVoid(Deferred.succeed(runner, run)),
    run: ({agent, session, ...order}) =>
      Effect.flatMap(Deferred.await(runner), run => {
        const {exports, renders} = paths()
        const cwd = folderOf(session)
        return run({...order, session, cwd, client: `agent.${agent}`, writesWithin: [cwd, renders, exports]})
      }),
  })
})

export const layer = Layer.effect(Desk, make)
