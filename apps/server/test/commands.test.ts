// Command.Invoke around the daemon's command runner, with the runner replaced: what reaches the
// client when a result does not fit the contract, and what never reaches the runner at all.
import {SessionName, type InvokeRequest} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {describe, expect, it} from 'vite-plus/test'
import * as Commands from '../src/rpc/Commands.ts'
import * as CommandRunner from '../src/services/CommandRunner.ts'
import * as DaemonLog from '../src/services/DaemonLog.ts'

/** A command runner that answers every command with `result` and records what it was asked. */
const runner = (result: unknown) => {
  const runs: Array<unknown> = []
  const logs: Array<string> = []
  const services = Layer.mergeAll(
    Layer.succeed(
      CommandRunner.CommandRunner,
      CommandRunner.CommandRunner.of({
        run: request =>
          Effect.sync(() => {
            runs.push(request)
            return result
          }),
      }),
    ),
    DaemonLog.layer(line => logs.push(line)),
  )
  const invoke = (request: InvokeRequest) =>
    Effect.runPromise(
      Commands.Commands.use(commands => Effect.result(commands.invoke(request))).pipe(
        Effect.provide(Commands.layer.pipe(Layer.provide(services))),
      ),
    )
  return {runs, logs, invoke}
}

const hero = SessionName.make('hero')

describe('Command.Invoke', () => {
  it('reports an edit that ran with its change, even when its output does not fit the contract', async () => {
    // state.set declares {path, value}; this runner answers with another key, after journaling.
    const {invoke, logs} = runner({where: 'look.exposure', value: 0.5, changed: ['look'], revision: 7, diff: []})
    const result = await invoke({command: 'state.set', session: hero, input: {path: 'look.exposure', value: 0.5}})
    expect(result._tag).toBe('Success')
    if (result._tag !== 'Success') return
    expect(result.success.outputMismatch).toBe(true)
    expect(result.success.change).toEqual({changed: ['look'], revision: 7, diff: []})
    expect(result.success.output).toEqual({where: 'look.exposure', value: 0.5})
    expect(logs.join('\n')).toMatch(/state\.set: the output does not match the contract/)
  })

  it('does not mark an output that fits', async () => {
    const {invoke, logs} = runner({path: 'look.exposure', value: 0.5, changed: ['look'], revision: 8, diff: []})
    const result = await invoke({command: 'state.set', session: hero, input: {path: 'look.exposure', value: 0.5}})
    expect(result._tag === 'Success' ? result.success : result).toMatchObject({
      output: {path: 'look.exposure', value: 0.5},
      change: {revision: 8},
    })
    expect(result._tag === 'Success' && 'outputMismatch' in result.success).toBe(false)
    expect(logs).toEqual([])
  })

  it('refuses to accept the asset terms before the command reaches the daemon', async () => {
    // As if the daemon's own refusal of local commands were gone: this runner runs anything.
    const {invoke, runs} = runner({ok: true})
    const result = await invoke({command: 'setup', input: {acceptTerms: true}})
    expect(result._tag === 'Failure' ? result.failure._tag : result._tag).toBe('TermsRequired')
    expect(runs).toEqual([])
  })
})
