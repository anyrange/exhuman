// What the daemon's own commands return, checked against the contract without a character. The
// sessions here have a stand-in engine page: a synthetic document behind the same RPCs the real
// page answers (get, restore, reset, run, save). The daemon's code runs as it is: the journal,
// history, snapshots, undo and redo, saving and the session list. Commands whose answer comes from
// the real editor are left to the integration test (test/integration/rpc.test.ts), which needs the
// assets.
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {SessionName, type InvokeResult} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {startDaemon, TOKEN, type Daemon} from './support/daemon.ts'
import {withClient} from './support/rpcClient.ts'
import * as StandIn from './support/standIn.ts'

let home = ''
let daemon: Daemon
const session = SessionName.make('stand-in')

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-outputs-'))
  process.env.EXH_HOME = home
  daemon = await startDaemon(StandIn.layer())
})

afterAll(async () => {
  await daemon.stop()
  await rm(home, {recursive: true, force: true})
})

const invoke = (command: string, input: unknown = {}) =>
  withClient({port: daemon.port, headers: {authorization: `Bearer ${TOKEN}`}}, client =>
    Effect.result(client['Command.Invoke']({command, input, session})),
  )

/** Calls in an order that leaves each one something to report. */
const CALLS: ReadonlyArray<readonly [string, unknown]> = [
  ['session.open', {name: session, preset: 'asian', replace: true}],
  ['session.list', {}],
  ['session.info', {}],
  ['state.set', {path: 'look.exposure', value: 0.4}],
  ['state.get', {path: 'look'}],
  ['state.get', {path: 'look', keys: true}],
  ['history', {}],
  ['snapshot.create', {name: 'before'}],
  ['state.set', {path: 'look.backdrop', value: '#101010'}],
  ['snapshot.list', {}],
  ['snapshot.diff', {name: 'before'}],
  ['snapshot.restore', {name: 'before'}],
  ['undo', {}],
  ['redo', {}],
  ['undo', {steps: 2}],
  ['redo', {steps: 2}],
  ['snapshot.delete', {name: 'before'}],
  [
    'run',
    {
      commands: [
        {command: 'state.set', input: {path: 'look.exposure', value: 0.2}},
        {command: 'history', input: {}},
      ],
    },
  ],
  ['session.save', {path: 'saved/stand-in.exhuman'}],
  ['session.reset', {}],
  ['daemon.status', {gpu: false, setup: false}],
  ['session.close', {name: session}],
  ['session.list', {}],
]

describe('the daemon-side commands without a character', () => {
  it('answer what the contract describes', async () => {
    const problems: Array<string> = []
    const covered = new Set<string>()
    for (const [command, input] of CALLS) {
      const answer = await invoke(command, command === 'session.save' ? {path: join(home, 'saved.exhuman')} : input)
      covered.add(command)
      if (answer._tag === 'Failure') problems.push(`${command}: ${answer.failure._tag} ${answer.failure.message}`)
      else if ((answer.success as InvokeResult).outputMismatch === true) problems.push(`${command}: output mismatch`)
    }
    expect(problems).toEqual([])
    expect(daemon.logs.filter(line => line.includes('does not match the contract'))).toEqual([])
    expect([...covered].filter(name => /^(session|snapshot)\.|^(undo|redo|history)$/.test(name)).sort()).toEqual([
      'history',
      'redo',
      'session.close',
      'session.info',
      'session.list',
      'session.open',
      'session.reset',
      'session.save',
      'snapshot.create',
      'snapshot.delete',
      'snapshot.diff',
      'snapshot.list',
      'snapshot.restore',
      'undo',
    ])
  })
})
