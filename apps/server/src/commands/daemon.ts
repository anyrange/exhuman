// daemon.status and daemon.stop: commands of the daemon itself.
import * as Effect from 'effect/Effect'
import {paths} from '../paths.ts'
import * as Activity from '../services/Activity.ts'
import * as EngineHost from '../services/EngineHost.ts'
import * as Sessions from '../services/Sessions.ts'
import * as Setup from '../services/Setup.ts'
import * as Shutdown from '../services/Shutdown.ts'
import {settings} from '../settings.ts'
import {VERSION} from '../version.ts'
import type {DaemonHandlers} from './handler.ts'

/** What `daemon.status` reports; the RPC server serves the same facts. */
export const daemonStatus = Effect.fn('daemonStatus')(function* (input: {gpu: boolean; setup: boolean}) {
  const activity = yield* Activity.Activity
  const engine = yield* EngineHost.EngineHost
  const sessions = yield* Sessions.Sessions
  const setup = yield* Setup.Setup
  const gpu = input.gpu
    ? yield* engine.gpu.pipe(Effect.catch(error => Effect.succeed({error: error.message})))
    : undefined
  const files = input.setup ? yield* setup.status : undefined
  const {idleShutdownSeconds, sessionIdleSeconds} = settings()
  return {
    ...(files
      ? {
          setup: {
            ready: files.ready,
            root: files.root,
            missing: files.groups.filter(group => !group.ready).map(group => group.title),
            tools: files.tools,
          },
        }
      : {}),
    viewers: activity.viewers(),
    version: VERSION,
    pid: process.pid,
    uptimeSeconds: Math.round(activity.uptimeMs() / 1000),
    home: paths().home,
    engine: engine.info(),
    gpu,
    sessions: (yield* sessions.list).map(({name, status, revision}) => ({name, status, revision})),
    idleShutdownSeconds,
    sessionIdleSeconds,
  }
})

export const daemonHandlers: DaemonHandlers = {
  'daemon.status': (_caller, input) => daemonStatus(input),
  'daemon.stop': () =>
    Effect.gen(function* () {
      const shutdown = yield* Shutdown.Shutdown
      // After the answer has left.
      yield* shutdown.request('daemon.stop').pipe(Effect.delay('50 millis'), Effect.forkDetach)
      return {stopping: true}
    }),
}
