// D. Transport overhead: the same cheap command through a fresh CLI process,
// HTTP on a kept-alive connection, HTTP with a new connection per call, and a
// persistent `exh mcp` over stdio (official MCP SDK client).
import {request} from 'node:http'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {bench, bin, now, repo, section, stats, timed, type Ctx, type Daemon} from './lib.ts'

const S = 'bench-transport'
const INPUT = {path: 'name'}

function freshConnection(d: Daemon, body: unknown): Promise<{ms: number; serverMs: number}> {
  return new Promise((resolve, reject) => {
    const info = d.info!
    const payload = JSON.stringify(body)
    const t0 = now()
    const req = request(
      `${info.url}/v1/run`,
      {
        method: 'POST',
        agent: false,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          Authorization: `Bearer ${info.token}`,
          Connection: 'close',
        },
      },
      res => {
        const chunks: Buffer[] = []
        res.on('data', c => chunks.push(c))
        res.on('end', () => {
          const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (data.error) return reject(new Error(data.error.message))
          resolve({ms: now() - t0, serverMs: Number(res.headers['x-exh-ms'])})
        })
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

async function mcpClient(d: Daemon) {
  const env = Object.fromEntries(Object.entries(d.env()).filter(([, v]) => v !== undefined)) as Record<string, string>
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [bin, 'mcp', '--session', S],
    env,
    cwd: repo,
    stderr: 'ignore',
  })
  const client = new Client({name: 'exh-bench', version: '1.0.0'})
  await client.connect(transport)
  return client
}

export async function transportSection(ctx: Ctx) {
  const {d, N, log} = ctx
  const out = section('transport', 'D. Transport overhead (same cheap command)')
  await d.run('session.open', {name: S, preset: 'asian', replace: true})
  const many = {n: N.cheap * 2, warmup: N.warmup}

  const cli = await bench(
    async () => {
      const r = await d.cliOk(['-s', S, 'state.get', 'name'])
      return {ms: r.ms}
    },
    {n: N.cheap, warmup: N.warmup},
  )
  const keep = await bench(() => timed(d, 'state.get', INPUT, S), many)
  const fresh = await bench(
    () => freshConnection(d, {command: 'state.get', input: INPUT, session: S, client: 'bench'}),
    many,
  )

  const health = await bench(async () => {
    const t0 = now()
    await (await fetch(`${d.info!.url}/v1/health`)).json()
    return {ms: now() - t0}
  }, many)

  // MCP: start-up (spawn → initialize → tools/list), then calls on one persistent server.
  const starts: number[] = []
  for (let i = 0; i < N.expensive; i++) {
    const t0 = now()
    const c = await mcpClient(d)
    await c.listTools()
    starts.push(now() - t0)
    await c.close()
  }
  const client = await mcpClient(d)
  const callMcp = async (name: string, args: Record<string, unknown>) => {
    const t0 = now()
    const r = (await client.callTool({name, arguments: args})) as any
    if (r.isError) throw new Error(r.content?.[0]?.text)
    return {ms: now() - t0}
  }
  const mcp = await bench(() => callMcp('state_get', INPUT), many)
  const mcpInvoke = await bench(() => callMcp('invoke', {command: 'session.info', input: {}}), many)
  const httpInfo = await bench(() => timed(d, 'session.info', {}, S), many)
  await client.close()

  const server = keep.server!
  out.rows.push(
    {
      id: 'cli',
      label: '`exh -s … state.get name` (fresh CLI process per call)',
      includes:
        'process spawn → exit: Node start, TS stripping, registry import, daemon.json read, GET /v1/health, POST /v1/run, JSON print',
      client: cli.client,
    },
    {
      id: 'http.keepalive',
      label: 'HTTP POST /v1/run, kept-alive connection',
      includes: 'request → parsed JSON on a pooled connection (Node fetch)',
      client: keep.client,
      server: keep.server,
    },
    {
      id: 'http.fresh',
      label: 'HTTP POST /v1/run, new TCP connection per call',
      includes: 'connect + request → parsed JSON (node:http, agent: false)',
      client: fresh.client,
      server: fresh.server,
    },
    {
      id: 'mcp',
      label: 'MCP tool call `state_get` (persistent `exh mcp`, stdio)',
      includes: 'SDK client callTool → result: JSON-RPC over stdio to `exh mcp`, which calls the daemon over HTTP',
      client: mcp.client,
    },
    {
      id: 'mcp.start',
      label: 'MCP server start (spawn → initialize → tools/list)',
      includes: 'one-off cost per agent session',
      client: stats(starts),
    },
    {
      id: 'http.health',
      label: 'GET /v1/health (HTTP floor, no command)',
      includes: 'kept-alive connection, no auth, no command dispatch',
      client: health.client,
    },
    {
      id: 'http.info',
      label: 'HTTP `session.info` (no page call)',
      includes: 'kept-alive; daemon-side only',
      client: httpInfo.client,
      server: httpInfo.server,
    },
    {
      id: 'mcp.info',
      label: 'MCP `invoke` session.info (no page call)',
      includes: 'persistent MCP server; daemon-side only',
      client: mcpInvoke.client,
    },
  )
  out.tables.push({
    title: 'Same command (`state.get name`), by transport',
    columns: ['path', 'p50 ms', 'p95 ms', 'overhead vs daemon time (p50)'],
    rows: [
      ['fresh `exh` CLI process', cli.client.p50, cli.client.p95, `+${(cli.client.p50 - server.p50).toFixed(1)} ms`],
      ['MCP (persistent `exh mcp`)', mcp.client.p50, mcp.client.p95, `+${(mcp.client.p50 - server.p50).toFixed(1)} ms`],
      ['HTTP, new connection', fresh.client.p50, fresh.client.p95, `+${(fresh.client.p50 - server.p50).toFixed(1)} ms`],
      ['HTTP, kept-alive', keep.client.p50, keep.client.p95, `+${(keep.client.p50 - server.p50).toFixed(1)} ms`],
      ['(daemon time, X-Exh-Ms)', server.p50, server.p95, ''],
    ],
  })
  log(`  cli ${cli.client.p50} / mcp ${mcp.client.p50} / http ${keep.client.p50} (server ${server.p50}) ms`)
  await d.run('session.close', {name: S, forget: true})
  return out
}
