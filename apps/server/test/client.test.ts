// Unit tests for the CLI client transport (client.ts), lazy command loader
// (command-loader.ts), and CLI fast paths (bin/exh.mjs). Uses synthetic
// loopback HTTP servers in an isolated temp EXH_HOME — no assets, Chrome, or
// real daemon required.
import {execFile} from 'node:child_process'
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test'
import {connect, healthy, readDaemonFile, runRemote} from '../src/client.ts'
import {COMMAND_PREFIX_GROUPS, loadCommand} from '../src/command-loader.ts'
import {ExhError} from '../src/errors.ts'
import {commandMap, commands} from '../src/registry.ts'

const execFileAsync = promisify(execFile)
const bin = fileURLToPath(new URL('../bin/exh.mjs', import.meta.url))

let originalHome: string | undefined
let home = ''
const servers: Server[] = []

async function startMockServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{
  server: Server
  port: number
  url: string
}> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = (server.address() as AddressInfo).port
  return {server, port, url: `http://127.0.0.1:${port}`}
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function writeDaemonRecord(dir: string, record: Record<string, unknown>) {
  await mkdir(dir, {recursive: true, mode: 0o700})
  await writeFile(join(dir, 'daemon.json'), JSON.stringify(record, null, 2), {mode: 0o600})
}

beforeEach(async () => {
  originalHome = process.env.EXH_HOME
  home = await mkdtemp(join(tmpdir(), 'exh-client-test-'))
  process.env.EXH_HOME = home
})

afterEach(async () => {
  while (servers.length) {
    const server = servers.pop()!
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  if (originalHome === undefined) delete process.env.EXH_HOME
  else process.env.EXH_HOME = originalHome
  if (home) await rm(home, {recursive: true, force: true})
  home = ''
})

describe('client transport and daemon discovery', () => {
  it('verifies /v1/health PID identity and sends Bearer token on /v1/run', async () => {
    const token = 'secret-token-123'
    const calls: string[] = []
    let seenAuth: string | undefined
    let seenBody: any

    const {port, url} = await startMockServer(async (req, res) => {
      calls.push(`${req.method} ${req.url}`)
      if (req.url === '/v1/health') {
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({ok: true, api: 1, pid: process.pid}))
        return
      }
      if (req.url === '/v1/run') {
        seenAuth = req.headers.authorization
        seenBody = JSON.parse(await readBody(req))
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({result: {ok: true, echo: seenBody.command}}))
        return
      }
      res.writeHead(404)
      res.end()
    })

    await writeDaemonRecord(home, {
      pid: process.pid,
      port,
      token,
      url,
      api: 1,
      startedAt: new Date().toISOString(),
      home,
    })

    const result = await runRemote('daemon.status', {gpu: false}, {session: 'hero'})
    expect(result).toEqual({ok: true, echo: 'daemon.status'})
    expect(calls).toEqual(['GET /v1/health', 'POST /v1/run'])
    expect(seenAuth).toBe(`Bearer ${token}`)
    expect(seenBody).toMatchObject({command: 'daemon.status', input: {gpu: false}, session: 'hero', client: 'cli'})
  })

  it('rejects wrong or missing token with unauthorized and never replays', async () => {
    let runCalls = 0
    const {port, url} = await startMockServer(async (req, res) => {
      if (req.url === '/v1/health') {
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({ok: true, api: 1, pid: process.pid}))
        return
      }
      if (req.url === '/v1/run') {
        runCalls++
        await readBody(req)
        res.writeHead(401, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({error: {code: 'unauthorized', message: 'Missing or wrong daemon token.'}}))
      }
    })

    await writeDaemonRecord(home, {
      pid: process.pid,
      port,
      token: 'wrong-token',
      url,
      api: 1,
      startedAt: new Date().toISOString(),
    })

    await expect(runRemote('daemon.status', {gpu: false})).rejects.toMatchObject({
      code: 'unauthorized',
      message: 'Missing or wrong daemon token.',
    })
    expect(runCalls).toBe(1)
  })

  it('handles missing, corrupt, dead-port, wrong-PID, non-exhuman, non-loopback, and hung daemon records safely', async () => {
    // Missing daemon.json
    expect(await readDaemonFile()).toBeNull()
    expect(await connect({start: false})).toBeNull()

    // Corrupt daemon.json
    await writeFile(join(home, 'daemon.json'), '{not-json')
    expect(await readDaemonFile()).toBeNull()
    expect(await connect({start: false})).toBeNull()

    // Unreachable/closed port
    const temp = await startMockServer((_req, res) => res.end())
    const closedPort = temp.port
    temp.server.closeAllConnections()
    await new Promise<void>(resolve => temp.server.close(() => resolve()))
    servers.pop()
    await writeDaemonRecord(home, {
      pid: 999999,
      port: closedPort,
      token: 'stale-token',
      url: `http://127.0.0.1:${closedPort}`,
      api: 1,
      startedAt: new Date().toISOString(),
    })
    expect(await connect({start: false})).toBeNull()

    // Reused port with a different PID: health fails, token never reaches /v1/run
    let leakedAuth = false
    const wrongPid = await startMockServer((req, res) => {
      if (req.headers.authorization) leakedAuth = true
      if (req.url === '/v1/health') {
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({ok: true, api: 1, pid: process.pid + 1}))
        return
      }
      res.writeHead(404)
      res.end()
    })
    await writeDaemonRecord(home, {
      pid: process.pid,
      port: wrongPid.port,
      token: 'must-not-leak',
      url: wrongPid.url,
      api: 1,
      startedAt: new Date().toISOString(),
    })
    expect(await connect({start: false})).toBeNull()
    expect(leakedAuth).toBe(false)

    // Reused port with a non-exhuman HTTP server returning HTML 404
    const foreign = await startMockServer((req, res) => {
      if (req.headers.authorization) leakedAuth = true
      res.writeHead(404, {'Content-Type': 'text/html'})
      res.end('<h1>Not Found</h1>')
    })
    expect(
      await healthy({
        pid: process.pid,
        port: foreign.port,
        token: 'must-not-leak',
        url: foreign.url,
        api: 1,
        startedAt: new Date().toISOString(),
      }),
    ).toBe(false)
    expect(leakedAuth).toBe(false)

    // Non-loopback or non-http URLs are rejected before making any network request
    for (const badUrl of ['http://example.com:5880', 'https://127.0.0.1:5880', 'not-a-url']) {
      expect(
        await healthy({
          pid: process.pid,
          port: 5880,
          token: 'must-not-leak',
          url: badUrl,
          api: 1,
          startedAt: new Date().toISOString(),
        }),
      ).toBe(false)
    }

    // Hung /v1/health times out cleanly
    const hung = await startMockServer(() => {
      // Never responds
    })
    expect(
      await healthy(
        {
          pid: process.pid,
          port: hung.port,
          token: 'tok',
          url: hung.url,
          api: 1,
          startedAt: new Date().toISOString(),
        },
        80,
      ),
    ).toBe(false)
  })

  it('supports older minimal daemon.json records, ignores extra fields, and works with >103-byte EXH_HOME paths', async () => {
    const token = 'compat-token'
    const {port, url} = await startMockServer(async (req, res) => {
      if (req.url === '/v1/health') {
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({ok: true, api: 1, pid: process.pid}))
        return
      }
      await readBody(req)
      res.writeHead(200, {'Content-Type': 'application/json'})
      res.end(JSON.stringify({result: {compat: true}}))
    })

    // Older minimal daemon.json (no home, no enginePort)
    await writeDaemonRecord(home, {
      pid: process.pid,
      port,
      token,
      url,
      api: 1,
      startedAt: new Date().toISOString(),
    })
    expect(await runRemote('session.list', {})).toEqual({compat: true})

    // Extra/unknown legacy field (e.g. stale cliSocket) is ignored cleanly
    await writeDaemonRecord(home, {
      pid: process.pid,
      port,
      token,
      url,
      api: 1,
      startedAt: new Date().toISOString(),
      cliSocket: 'cli-dead99',
    })
    expect(await runRemote('session.list', {})).toEqual({compat: true})

    // Long EXH_HOME (> 110 bytes, beyond macOS sun_path limit) works over loopback HTTP
    const longHome = join(home, 'a'.repeat(50), 'b'.repeat(50), 'c'.repeat(20))
    expect(Buffer.byteLength(longHome)).toBeGreaterThan(104)
    process.env.EXH_HOME = longHome
    await writeDaemonRecord(longHome, {
      pid: process.pid,
      port,
      token,
      url,
      api: 1,
      startedAt: new Date().toISOString(),
      home: longHome,
    })
    expect(await runRemote('session.list', {})).toEqual({compat: true})
  })

  it('never replays POST /v1/run after uncertain dispatch (dropped or truncated reply)', async () => {
    let runCalls = 0
    let mode: 'drop-before-reply' | 'truncate-body' = 'drop-before-reply'

    const {port, url} = await startMockServer(async (req, res) => {
      if (req.url === '/v1/health') {
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({ok: true, api: 1, pid: process.pid}))
        return
      }
      if (req.url === '/v1/run') {
        runCalls++
        await readBody(req)
        if (mode === 'drop-before-reply') {
          req.socket.destroy()
          return
        }
        res.writeHead(200, {'Content-Type': 'application/json', 'Content-Length': 100})
        res.write('{"result":{"partial":')
        res.socket?.destroy()
      }
    })

    await writeDaemonRecord(home, {
      pid: process.pid,
      port,
      token: 'no-replay-token',
      url,
      api: 1,
      startedAt: new Date().toISOString(),
    })

    mode = 'drop-before-reply'
    await expect(runRemote('body.set', {values: {waist: 64}})).rejects.toSatisfy(
      (err: unknown) => err instanceof ExhError && err.code === 'daemon_unreachable',
    )
    expect(runCalls).toBe(1)

    runCalls = 0
    mode = 'truncate-body'
    await expect(runRemote('body.set', {values: {waist: 64}})).rejects.toSatisfy(
      (err: unknown) => err instanceof ExhError && err.code === 'daemon_unreachable',
    )
    expect(runCalls).toBe(1)
  })
})

describe('lazy command loader and CLI fast paths', () => {
  it('routes every registered command through its single-group fast path and supports spaced aliases', async () => {
    for (const def of commands) {
      const prefix = def.name.split('.', 1)[0]!
      expect(prefix in COMMAND_PREFIX_GROUPS, `missing prefix "${prefix}" for command "${def.name}"`).toBe(true)
      const resolved = await loadCommand(def.name)
      expect(resolved).toEqual({def, consumedSecond: false})
    }

    expect(await loadCommand('daemon', 'status')).toEqual({
      def: commandMap.get('daemon.status'),
      consumedSecond: true,
    })
    expect(await loadCommand('session', 'list')).toEqual({
      def: commandMap.get('session.list'),
      consumedSecond: true,
    })
    expect(await loadCommand('body', 'set')).toEqual({
      def: commandMap.get('body.set'),
      consumedSecond: true,
    })
    // A single-word command (`render`) must not consume its positional argument as a subcommand.
    expect(await loadCommand('render', 'front')).toEqual({
      def: commandMap.get('render'),
      consumedSecond: false,
    })
    expect(await loadCommand('no.such.command')).toBeUndefined()
    expect(await loadCommand('constructor')).toBeUndefined()
    expect(await loadCommand('toString')).toBeUndefined()
    expect(await loadCommand('__proto__.status')).toBeUndefined()
  })

  it('serves --version, help, unknown commands, and the `exh run <file|->` fast path', async () => {
    const env = {...process.env, EXH_HOME: home}

    const version = await execFileAsync(process.execPath, [bin, '--json', '--version'], {env})
    expect(JSON.parse(version.stdout)).toMatchObject({version: expect.any(String)})

    const helpDotted = await execFileAsync(process.execPath, [bin, 'help', 'daemon.status'], {env})
    const helpSpaced = await execFileAsync(process.execPath, [bin, 'help', 'daemon', 'status'], {env})
    expect(helpDotted.stdout).toContain('exh daemon.status')
    expect(helpSpaced.stdout).toBe(helpDotted.stdout)

    const unknown = await execFileAsync(process.execPath, [bin, '--json', 'no-such-cmd'], {env}).catch(e => e)
    expect(unknown.code).toBe(2)
    expect(JSON.parse(unknown.stdout).error.code).toBe('unknown_command')

    // Fast path for `exh run steps.json` against a synthetic loopback daemon
    const token = 'batch-fastpath-token'
    let received: any
    const {port, url} = await startMockServer(async (req, res) => {
      if (req.url === '/v1/health') {
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({ok: true, api: 1, pid: process.pid}))
        return
      }
      if (req.url === '/v1/run') {
        expect(req.headers.authorization).toBe(`Bearer ${token}`)
        received = JSON.parse(await readBody(req))
        res.writeHead(200, {'Content-Type': 'application/json'})
        res.end(JSON.stringify({result: {results: [{command: 'render', result: {path: '/tmp/out.png'}}]}}))
      }
    })
    await writeDaemonRecord(home, {
      pid: process.pid,
      port,
      token,
      url,
      api: 1,
      startedAt: new Date().toISOString(),
    })

    const stepsFile = join(home, 'steps.json')
    await writeFile(stepsFile, JSON.stringify([{command: 'render', input: {view: 'front'}}]))
    const batch = await execFileAsync(process.execPath, [bin, '--json', '--session', 'hero', 'run', stepsFile], {env})
    expect(JSON.parse(batch.stdout)).toEqual({results: [{command: 'render', result: {path: '/tmp/out.png'}}]})
    expect(received).toMatchObject({
      command: 'run',
      session: 'hero',
      input: {commands: [{command: 'render', input: {view: 'front'}}]},
    })
  })
})
