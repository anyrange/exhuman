// /v1/rpc without a character: who may connect, what is refused, and the RPCs that need no engine.
// The daemon here is the real one minus Chrome, which only starts when a session opens.
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import type {Server} from 'node:http'
import type {AddressInfo} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {allCommands} from '@exhuman/contracts'
import {SessionName, ViewerId} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Stream from 'effect/Stream'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {Manager} from '../src/daemon/manager.ts'
import {startServer} from '../src/daemon/server.ts'
import {issueCode} from '../src/daemon/ui.ts'
import {handshake, withClient, type Client} from './support/rpcClient.ts'

const TOKEN = 'a-token-only-the-tests-know'
const logs: string[] = []
let home = ''
let server: Server
let manager: Manager
let port = 0
let cookie = ''

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-rpc-'))
  process.env.EXH_HOME = home
  manager = new Manager(line => logs.push(line))
  server = await startServer(manager, TOKEN, 0)
  port = (server.address() as AddressInfo).port
  const login = await fetch(`http://127.0.0.1:${port}/v1/ui/login`, {
    method: 'POST',
    body: JSON.stringify({code: issueCode().code}),
  })
  cookie = login.headers.get('set-cookie')?.split(';')[0] ?? ''
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise(closed => server.close(closed))
  await rm(home, {recursive: true, force: true})
})

const own = () => `http://127.0.0.1:${port}`
const bearer = {authorization: `Bearer ${TOKEN}`}
const call = <A, E>(use: (client: Client) => Effect.Effect<A, E>) => withClient({port, headers: bearer}, use)

describe('who may open the socket', () => {
  it('refuses an upgrade without credentials', async () => {
    const answer = await handshake(port, {origin: own()})
    expect(answer.status).toBe(401)
    expect(JSON.parse(answer.body).error.code).toBe('unauthorized')
    expect((await handshake(port, {})).status).toBe(401)
    expect((await handshake(port, {authorization: 'Bearer wrong'})).status).toBe(401)
  })

  it('refuses another origin, even with the cookie or the token', async () => {
    for (const origin of ['https://example.com', 'http://localhost:3000', 'null']) {
      expect((await handshake(port, {origin, cookie})).status, origin).toBe(401)
      expect((await handshake(port, {origin, ...bearer})).status, origin).toBe(401)
    }
  })

  it('refuses the cookie when the browser does not say where the page is from', async () => {
    expect((await handshake(port, {cookie})).status).toBe(401)
  })

  it('refuses a Host that is not loopback', async () => {
    expect((await handshake(port, {host: 'exhuman.example', ...bearer})).status).toBe(401)
  })

  it('never takes the token from the URL', async () => {
    expect((await handshake(port, {}, `/v1/rpc?token=${TOKEN}`)).status).toBe(401)
  })

  it('has no socket at any other path', async () => {
    expect((await handshake(port, bearer, '/v1/events')).status).toBe(404)
  })

  it('accepts the web UI cookie from its own origin, and the token', async () => {
    expect((await handshake(port, {origin: own(), cookie})).status).toBe(101)
    expect((await handshake(port, bearer)).status).toBe(101)
  })

  it('writes no credential to the log', () => {
    expect(logs.join('\n')).not.toContain(TOKEN)
  })
})

describe('the HTTP routes', () => {
  const http = (path: string, init: RequestInit = {}) => fetch(`${own()}${path}`, init)

  it('keep what the CLI, MCP, benchmarks and goldens use', async () => {
    expect((await http('/v1/health')).status).toBe(200)
    const run = await http('/v1/run', {
      method: 'POST',
      headers: bearer,
      // gpu: false, because the probe starts Chrome and a unit test must not need one.
      body: JSON.stringify({command: 'daemon.status', input: {gpu: false}}),
    })
    expect(run.status).toBe(200)
    expect((await http('/v1/ui/me', {headers: bearer})).status).toBe(200)
    expect((await http('/v1/ui/code', {method: 'POST', headers: bearer})).status).toBe(200)
  })

  it('no longer have the ones only the old web UI used; the socket replaces them', async () => {
    const gone: Array<[string, string]> = [
      ['GET', '/v1/commands'],
      ['GET', '/v1/sessions'],
      ['GET', '/v1/sessions/hero'],
      ['DELETE', '/v1/sessions/hero'],
      ['GET', '/v1/events'],
      ['GET', '/v1/sessions/hero/events'],
      ['GET', '/v1/files?path=/etc/hosts'],
      ['POST', '/v1/ui/logout'],
    ]
    for (const [method, path] of gone) {
      const answer = await http(path, {method, headers: bearer})
      expect(answer.status, `${method} ${path}`).toBe(404)
      expect(((await answer.json()) as {error: {code: string}}).error.code).toBe('not_found')
    }
  })

  it('never take the token from the URL', async () => {
    const answer = await http(`/v1/ui/me?token=${TOKEN}`)
    expect(answer.status).toBe(401)
  })

  it('answer the cookie only on the same origin', async () => {
    expect((await http('/v1/ui/me', {headers: {cookie, 'sec-fetch-site': 'same-origin'}})).status).toBe(200)
    expect((await http('/v1/ui/me', {headers: {cookie, 'sec-fetch-site': 'same-site'}})).status).toBe(401)
    expect(
      (await http('/v1/ui/code', {method: 'POST', headers: {cookie, 'sec-fetch-site': 'same-origin'}})).status,
    ).toBe(401)
  })
})

describe('the asset terms', () => {
  it('cannot be accepted over RPC, or over HTTP', async () => {
    const input = {acceptTerms: true}
    const error = await call(client => Effect.flip(client['Command.Invoke']({command: 'setup', input})))
    const http = await fetch(`${own()}/v1/run`, {
      method: 'POST',
      headers: bearer,
      body: JSON.stringify({command: 'setup', input}),
    })
    const refused = (await http.json()) as {error: {code: string; message: string}}
    // The socket answers as MCP does, before it looks where the command runs, so an agent gets the hint.
    expect(error._tag).toBe('TermsRequired')
    expect(error.message).toBe('Only the person using this computer can accept the publisher terms.')
    expect(refused.error.code).toBe('invalid_input')
  })

  it('cannot be slipped into a batch', async () => {
    const steps = [{command: 'setup', input: {acceptTerms: true}}]
    const error = await call(client =>
      Effect.flip(client['Command.Invoke']({command: 'run', input: {commands: steps}})),
    )
    // A batch needs a session before any step is looked at; rpc-session.test.ts tries it with one.
    expect(error._tag).toBe('SessionNotFound')
  })

  it('has no command that takes them and runs in the daemon', async () => {
    const people = allCommands.filter(command => command.personOnly.length > 0)
    expect(people.map(command => command.name)).toEqual(['setup'])
    for (const command of allCommands.filter(other => other.runsIn === 'cli')) {
      const error = await call(client => Effect.flip(client['Command.Invoke']({command: command.name, input: {}})))
      expect(error._tag, command.name).toBe('InvalidInput')
    }
  })
})

describe.each(['json', 'binary'] as const)('the RPCs without an engine, as %s', serialization => {
  const ask = <A, E>(use: (client: Client) => Effect.Effect<A, E>) =>
    withClient({port, headers: {origin: own(), cookie}, serialization}, use)

  it('reports health and the command list', async () => {
    expect(await ask(client => client['Daemon.Health']())).toEqual({ok: true, api: 1, pid: process.pid})
    const all = await ask(client => client['Command.List']({}))
    expect(all.commands.map(command => command.name)).toEqual(allCommands.map(command => command.name))
    const some = await ask(client => client['Command.List']({search: 'hair'}))
    expect(some.commands.length).toBeGreaterThan(0)
    expect(some.commands.length).toBeLessThan(all.commands.length)
  })

  it('reports the status and the installed files', async () => {
    const status = await ask(client => client['Daemon.Status']())
    expect(status.pid).toBe(process.pid)
    expect(status.home).toBe(home)
    const setup = await ask(client => client['Setup.Status']())
    expect(status.setup?.ready).toBe(setup.ready)
    const progress = await ask(client => Stream.runHead(client['Setup.Watch']()))
    expect(progress).toMatchObject({_tag: 'Some', value: {phase: setup.ready ? 'done' : 'idle'}})
    // The first setup status reads every installed package file, which passes 5 s on a loaded machine.
  }, 30_000)

  it('runs a command and answers with typed errors', async () => {
    const list = await ask(client => client['Command.Invoke']({command: 'session.list', input: {}}))
    expect(list.output).toEqual({sessions: []})
    expect(list.attachments).toEqual([])

    const unknown = await ask(client => Effect.flip(client['Command.Invoke']({command: 'hair.cut'})))
    expect(unknown).toMatchObject({_tag: 'UnknownCommand', command: 'hair.cut'})

    const invalid = await ask(client =>
      Effect.flip(client['Command.Invoke']({command: 'session.open', input: {preset: 'martian'}})),
    )
    expect(invalid).toMatchObject({_tag: 'InvalidInput', command: 'session.open', issues: [{path: 'preset'}]})

    const unselected = await ask(client => Effect.flip(client['Command.Invoke']({command: 'body.params'})))
    expect(unselected).toMatchObject({_tag: 'SessionNotFound', reason: 'notSelected'})
  })

  it('says so when a session does not exist', async () => {
    const session = SessionName.make('nobody')
    const missing = {_tag: 'SessionNotFound', session: 'nobody', reason: 'notFound'}
    expect(await ask(client => Effect.flip(client['Session.Get']({session})))).toMatchObject(missing)
    expect(await ask(client => Effect.flip(client['Session.GetState']({session})))).toMatchObject(missing)
    const request = {session, viewer: ViewerId.make('test'), request: {}}
    const frame = {...request, request: {view: 'front', width: 64, height: 64, format: 'jpeg', quality: 0.5}} as const
    expect(await ask(client => Effect.flip(client['Viewport.Frame'](frame)))).toMatchObject(missing)
    expect(await ask(client => Effect.flip(Stream.runDrain(client['Viewport.Open'](frame))))).toMatchObject(missing)
    expect(await ask(client => client['Viewport.Update'](frame))).toBeUndefined()
  })

  it('streams events, and counts the subscriber as a viewer while it listens', async () => {
    const before = manager.viewers
    const seen = await ask(client =>
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          client['Events.Subscribe']({types: ['hello', 'command']}).pipe(Stream.take(2), Stream.runCollect),
        )
        while (manager.viewers === before) yield* Effect.sleep('5 millis')
        yield* client['Command.Invoke']({command: 'session.list', input: {}})
        return yield* Fiber.join(fiber)
      }),
    )
    expect(seen.map(event => event.type)).toEqual(['hello', 'command'])
    expect(seen[1]).toMatchObject({command: 'session.list', client: 'api', ok: true, readOnly: true})
    await expect.poll(() => manager.viewers).toBe(before)
  })

  it('reads produced files in chunks, and no others', async () => {
    const folder = join(home, 'exports')
    await mkdir(folder, {recursive: true})
    const bytes = Uint8Array.from({length: 2_500_000}, (_, index) => index % 251)
    await writeFile(join(folder, 'my figure.glb'), bytes)
    await writeFile(join(home, 'secret.json'), '{}')

    const parts = await ask(client => Stream.runCollect(client['Files.Read']({path: join(folder, 'my figure.glb')})))
    expect(parts[0]).toEqual({type: 'header', name: 'my_figure.glb', mimeType: 'model/gltf-binary', size: bytes.length})
    const chunks = parts.flatMap(part => (part.type === 'chunk' ? [part.bytes] : []))
    expect(chunks.map(chunk => chunk.length)).toEqual([1048576, 1048576, 402848])
    expect(Buffer.concat(chunks).equals(bytes)).toBe(true)

    for (const [path, resource] of [
      [join(home, 'secret.json'), 'foreignFile'],
      [join(folder, '../secret.json'), 'foreignFile'],
      [join(folder, 'absent.glb'), 'file'],
    ] as const)
      expect(await ask(client => Effect.flip(Stream.runDrain(client['Files.Read']({path}))))).toMatchObject({
        _tag: 'NotFound',
        resource,
      })
  })
})
