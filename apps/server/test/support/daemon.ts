// The daemon's services in the test's own process, with the engine host the test chooses.
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Desk from '../../src/agents/Desk.ts'
import * as NestHost from '../../src/agents/NestHost.ts'
import {services} from '../../src/daemon/layer.ts'
import {serve} from '../../src/daemon/server.ts'
import * as DaemonLog from '../../src/services/DaemonLog.ts'
import * as EngineHost from '../../src/services/EngineHost.ts'
import * as EventHub from '../../src/services/EventHub.ts'
import * as LiveSession from '../../src/services/LiveSession.ts'
import * as SessionStore from '../../src/services/SessionStore.ts'

type Harnesses = NonNullable<Parameters<typeof NestHost.layer>[0]>

export const TOKEN = 'a-token-only-the-tests-know'

class Port extends Context.Service<Port, number>()('test/Port') {}

/** The services without the HTTP server. Set EXH_HOME first. */
export async function startServices<E>(
  engine: Layer.Layer<EngineHost.EngineHost, E, DaemonLog.DaemonLog> = EngineHost.layer(),
  // No coding agent of this computer ever runs in a test.
  harnesses: Harnesses = {claude: false, codex: false, pi: false},
) {
  const logs: Array<string> = []
  const runtime = ManagedRuntime.make(
    services.pipe(
      Layer.provideMerge(NestHost.layer(harnesses)),
      Layer.provideMerge(Layer.mergeAll(Desk.layer, engine)),
      Layer.provideMerge(DaemonLog.layer(line => logs.push(line))),
    ),
  )
  const context = await runtime.context()
  const session = (initial: LiveSession.Initial) =>
    LiveSession.make(
      {
        engine: Context.get(context, EngineHost.EngineHost),
        store: Context.get(context, SessionStore.SessionStore),
        events: Context.get(context, EventHub.EventHub),
        log: Context.get(context, DaemonLog.DaemonLog),
      },
      initial,
    )
  // The context is ready, so an effect starts in the same turn, and calls keep their order.
  return {logs, context, session, run: Effect.runPromiseWith(context), stop: () => runtime.dispose()}
}

/** The same, serving HTTP and RPC on a free port. */
export async function startDaemon<E>(engine?: Layer.Layer<EngineHost.EngineHost, E, DaemonLog.DaemonLog>) {
  const daemon = await startServices(engine)
  const server = ManagedRuntime.make(
    Layer.effect(Port, serve({token: TOKEN, port: 0})).pipe(Layer.provide(Layer.succeedContext(daemon.context))),
  )
  const port = Context.get(await server.context(), Port)
  return {
    ...daemon,
    port,
    stop: async () => {
      await server.dispose()
      await daemon.stop()
    },
  }
}

export type Services = Awaited<ReturnType<typeof startServices>>
export type Daemon = Awaited<ReturnType<typeof startDaemon>>
