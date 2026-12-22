import {API_VERSION, DaemonStatus, type Health} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {daemonStatus} from '../commands/daemon.ts'
import * as DaemonHost from './DaemonHost.ts'
import * as Setup from './Setup.ts'
import {decodeWire} from './wire.ts'

export class Status extends Context.Service<
  Status,
  {
    readonly health: Effect.Effect<typeof Health.Type>
    readonly daemon: Effect.Effect<DaemonStatus>
  }
>()('exh/rpc/Status') {}

const decodeStatus = decodeWire(DaemonStatus)

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost
  const setup = yield* Setup.Setup

  const health = Effect.sync(() => ({ok: true, api: API_VERSION, pid: process.pid}))

  const read = Effect.fn('Status.daemon')(function* () {
    // Asking for the renderer starts Chrome, and a status line is no reason to do that.
    const gpu = manager.engine.info !== null
    const status = yield* Effect.promise(() => daemonStatus(manager, {gpu, setup: false}))
    const files = yield* setup.status
    return yield* decodeStatus({
      ...status,
      setup: {
        ready: files.ready,
        root: files.root,
        missing: files.groups.filter(group => !group.ready).map(group => group.title),
        tools: files.tools,
      },
    }).pipe(Effect.orDie)
  })

  return Status.of({health, daemon: read()})
})

export const layer = Layer.effect(Status, make)
