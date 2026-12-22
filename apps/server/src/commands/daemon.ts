// daemon.status and daemon.stop: commands of the daemon itself, without a session.
import type {Manager} from '../daemon/manager.ts'
import {paths} from '../paths.ts'
import {VERSION} from '../version.ts'
import type {Handlers} from './handler.ts'

/** What `daemon.status` reports; the RPC server serves the same facts. */
export async function daemonStatus(m: Manager, input: {gpu: boolean; setup: boolean}) {
  const gpu = input.gpu ? await m.engine.probeGpu().catch((e: Error) => ({error: e.message})) : undefined
  let setup: unknown
  if (input.setup) {
    const {checkSetup} = await import('../setup.ts')
    setup = await checkSetup()
      .then(s => ({
        ready: s.ready,
        root: s.root,
        missing: s.groups.filter(g => !g.ready).map(g => g.title || g.id),
        tools: s.tools,
      }))
      .catch((e: Error) => ({ready: false, error: e.message}))
  }
  return {
    ...(setup ? {setup} : {}),
    viewers: m.viewers,
    version: VERSION,
    pid: process.pid,
    uptimeSeconds: Math.round((Date.now() - m.startedAt) / 1000),
    home: paths().home,
    engine: m.engine.info,
    gpu,
    sessions: (await m.list()).map((s: any) => ({name: s.name, status: s.status, revision: s.revision})),
    idleShutdownSeconds: m.idleShutdownSeconds,
    sessionIdleSeconds: m.sessionIdleSeconds,
  }
}

export const daemonHandlers: Handlers = {
  async 'daemon.status'(env, input) {
    return daemonStatus(env.services, input)
  },
  async 'daemon.stop'(env) {
    setTimeout(() => env.services.shutdown('daemon.stop'), 50)
    return {stopping: true}
  },
}
