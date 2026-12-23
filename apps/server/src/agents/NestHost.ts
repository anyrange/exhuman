// Nest, which runs the coding agents of this computer. It is loaded when somebody first talks to an agent,
// or when an earlier daemon left work behind: most daemons never need it, and none waits for it.
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import type {Nest, Options} from '@anyrange/nest/effect'
import {InternalError} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Scope from 'effect/Scope'
import {paths} from '../paths.ts'
import * as DaemonLog from '../services/DaemonLog.ts'
import * as Desk from './Desk.ts'

export class NestHost extends Context.Service<
  NestHost,
  {
    /** Nest, started by the first who asks and closed with the daemon. */
    readonly nest: Effect.Effect<Nest['Service'], InternalError>
    /** Whether there are conversations from before. */
    readonly known: () => boolean
  }
>()('exh/agents/NestHost') {}

const store = () => join(paths().agents, 'nest.db')

/** A test gives agents of its own, so that nothing real runs. */
const make = (harnesses: Options['harnesses']) =>
  Effect.gen(function* () {
    const desk = yield* Desk.Desk
    const log = yield* DaemonLog.DaemonLog
    const scope = yield* Effect.scope

    const start = Effect.gen(function* () {
      const {build} = yield* Effect.promise(() => import('./nest.ts'))
      return yield* build(desk, store(), harnesses)
    }).pipe(
      Effect.provideService(Scope.Scope, scope),
      Effect.catchCause(cause => {
        log.line(`agents could not start: ${String(cause)}`)
        return Effect.fail(new InternalError({operation: 'starting the agents'}))
      }),
    )
    return NestHost.of({nest: yield* Effect.cached(start), known: () => existsSync(store())})
  })

export const layer = (harnesses?: Options['harnesses']) => Layer.effect(NestHost, make(harnesses))
