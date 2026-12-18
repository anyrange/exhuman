// Command.Invoke around the daemon's command runner, with the runner replaced: what never reaches
// the runner at all.
import {type InvokeRequest} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {describe, expect, it} from 'vite-plus/test'
import type {Manager} from '../src/daemon/manager.ts'
import * as Commands from '../src/rpc/Commands.ts'
import * as DaemonHost from '../src/rpc/DaemonHost.ts'

/** A Manager that answers every command with `result` and records what it was asked. */
const runner = (result: unknown) => {
  const runs: Array<unknown> = []
  const logs: Array<string> = []
  const manager = {
    run: async (request: unknown) => {
      runs.push(request)
      return result
    },
    log: (line: string) => logs.push(line),
  }
  // The service only calls run and log; the rest of the Manager is not needed here.
  const host = DaemonHost.layer(manager as unknown as Manager)
  const invoke = (request: InvokeRequest) =>
    Effect.runPromise(
      Commands.Commands.use(commands => Effect.result(commands.invoke(request))).pipe(
        Effect.provide(Commands.layer.pipe(Layer.provide(host))),
      ),
    )
  return {runs, logs, invoke}
}

describe('Command.Invoke', () => {
  it('refuses to accept the asset terms before the command reaches the daemon', async () => {
    // As if the daemon's own refusal of local commands were gone: this runner runs anything.
    const {invoke, runs} = runner({ok: true})
    const result = await invoke({command: 'setup', input: {acceptTerms: true}})
    expect(result._tag === 'Failure' ? result.failure._tag : result._tag).toBe('TermsRequired')
    expect(runs).toEqual([])
  })
})
