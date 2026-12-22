import {API_VERSION, DaemonStatus, type Health} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {daemonStatus} from '../commands/daemon.ts'
import * as EngineHost from '../services/EngineHost.ts'
import {decodeWire} from '../wire.ts'

export class Status extends Context.Service<
  Status,
  {
    readonly health: Effect.Effect<typeof Health.Type>
    readonly daemon: Effect.Effect<DaemonStatus>
  }
>()('exh/rpc/Status') {}

const decodeStatus = decodeWire(DaemonStatus)

const make = Effect.gen(function* () {
  const engine = yield* EngineHost.EngineHost
  const services = yield* Effect.context<Effect.Services<ReturnType<typeof daemonStatus>>>()

  const health = Effect.sync(() => ({ok: true, api: API_VERSION, pid: process.pid}))

  const daemon = Effect.suspend(() =>
    // Asking for the renderer starts Chrome, and a status line is no reason to do that.
    daemonStatus({gpu: engine.info() !== null, setup: true}),
  ).pipe(Effect.flatMap(decodeStatus), Effect.orDie, Effect.provideContext(services), Effect.withSpan('Status.daemon'))

  return Status.of({health, daemon})
})

export const layer = Layer.effect(Status, make)
