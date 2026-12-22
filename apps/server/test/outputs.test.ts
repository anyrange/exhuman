// What the daemon's own commands return, checked against the contract without a character. The
// sessions here have a stand-in engine page: a synthetic document behind the same RPCs the real
// page answers (get, restore, reset, run, save). The daemon's code runs as it is: the journal,
// history, snapshots, undo and redo, saving and the session list. Commands whose answer comes from
// the real editor are left to the integration test (test/integration/rpc.test.ts), which needs the
// assets.
import {mkdtemp, rm} from 'node:fs/promises'
import type {Server} from 'node:http'
import type {AddressInfo} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {SessionName, type InvokeResult} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {Manager} from '../src/daemon/manager.ts'
import type {EngineRpcClient} from '../src/rpc/EngineTransport.ts'
import {startServer} from '../src/daemon/server.ts'
import {Session} from '../src/daemon/session.ts'
import {withClient} from './support/rpcClient.ts'

const TOKEN = 'a-token-only-the-tests-know'
let home = ''
let server: Server
let port = 0
const logs: Array<string> = []
const session = SessionName.make('stand-in')

/** A synthetic editor document, nothing from the character. */
const documentFor = (preset: string) => ({
  name: 'Synthetic',
  preset,
  look: {exposure: 0, backdrop: '#202020'},
  targets: {},
})

/** The engine calls the daemon's own commands make, answered from a synthetic document. */
const standIn = (start: ReturnType<typeof documentFor>) => {
  let current: Record<string, unknown> = structuredClone(start)
  const handlers: Record<string, (payload: never) => Effect.Effect<unknown>> = {
    'Engine.Idle': () => Effect.void,
    'Document.Get': () => Effect.sync(() => ({state: structuredClone(current)})),
    'Document.Restore': ({state}: {state: typeof current}) =>
      Effect.sync(() => {
        current = structuredClone(state)
      }),
    'Document.Reset': ({preset}: {preset: string}) =>
      Effect.sync(() => {
        current = documentFor(preset)
      }),
    'Project.Save': () => Effect.succeed({name: 'synthetic.exhuman', bytes: Buffer.from('synthetic project')}),
    // state.set is the only engine command these tests call.
    'Command.Run': ({input}: {command: string; input: {path: string; value: unknown}}) =>
      Effect.sync(() => {
        const [section = '', key = ''] = input.path.split('.')
        current = {...current, [section]: {...(current[section] as object), [key]: input.value}}
        return {output: {path: input.path, value: input.value}}
      }),
  }
  return handlers as unknown as EngineRpcClient
}

const pages = new WeakMap<Session, EngineRpcClient>()
const original = Object.getOwnPropertyDescriptors(Session.prototype)

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-outputs-'))
  process.env.EXH_HOME = home
  Session.prototype.openPage = async function (this: Session, preset: string) {
    pages.set(this, standIn(documentFor(preset)))
    // ensureLive asks for a page; nothing here calls it.
    Object.assign(this, {page: {}, status: 'ready'})
  }
  Session.prototype.callEngineRpc = async function (this: Session, fn) {
    const client = pages.get(this)
    if (client === undefined || this.status !== 'ready') throw new Error('The stand-in page is closed.')
    return Effect.runPromise(fn(client))
  }
  const manager = new Manager(line => logs.push(line))
  server = await startServer(manager, TOKEN, 0)
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  Object.defineProperties(Session.prototype, {openPage: original.openPage, callEngineRpc: original.callEngineRpc})
  server.closeAllConnections()
  await new Promise(closed => server.close(closed))
  await rm(home, {recursive: true, force: true})
})

const invoke = (command: string, input: unknown = {}) =>
  withClient({port, headers: {authorization: `Bearer ${TOKEN}`}}, client =>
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
    expect(logs.filter(line => line.includes('does not match the contract'))).toEqual([])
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
