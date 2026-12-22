// End to end over MCP: an MCP client spawns `exh mcp`, lists the tools and drives
// a session through the same daemon the CLI uses. Needs the character assets and
// Chrome; skips cleanly without them. Run with `vp run test:exh`.
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {afterAll, beforeAll, test} from 'vite-plus/test'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
const S = 'itest-mcp'

let skip: string | false = false
let client: Client | undefined

type ToolResult = {content: Array<{type: string; text?: string; data?: string; mimeType?: string}>; isError?: boolean}

async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  return (await client!.callTool({name, arguments: args})) as ToolResult
}

function json(result: ToolResult): any {
  const text = result.content.find(c => c.type === 'text')?.text
  assert.ok(text, 'tool returned no text content')
  return JSON.parse(text)
}

beforeAll(async () => {
  if (process.env.EXH_SKIP_INTEGRATION) {
    skip = 'EXH_SKIP_INTEGRATION is set'
    return
  }
  try {
    const {checkSetup} = await import('../../src/setup.ts')
    if (!(await checkSetup()).ready) {
      skip = 'character assets are not installed (exh setup)'
      return
    }
    const {launchChrome} = await import('../../src/daemon/chrome.ts')
    const {browser} = await launchChrome()
    await browser.close()
  } catch (error) {
    skip = `Chrome or setup is not available: ${(error as Error).message.split('\n')[0]}`
    return
  }
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined))
  client = new Client({name: 'exh-itest', version: '0.0.0'})
  await client.connect(new StdioClientTransport({command: process.execPath, args: [bin, 'mcp', '--session', S], env}))
})

afterAll(async () => {
  if (!client) return
  await call('invoke', {command: 'session.close', input: {forget: true}}).catch(() => {})
  await client.close()
})

test('lists tools, edits a session, renders inline and refuses to accept terms', async t => {
  if (skip) return t.skip(skip)
  const {tools} = await client!.listTools()
  const names = tools.map(tool => tool.name)
  for (const name of ['session_open', 'body_set', 'hair_set', 'render', 'undo', 'describe', 'invoke']) {
    assert.ok(names.includes(name), `missing MCP tool ${name}`)
  }

  const open = json(await call('session_open', {preset: 'neutral', replace: true}))
  assert.equal(open.status, 'ready')
  const set = json(await call('body_set', {values: {height: 172}}))
  assert.ok(set.changed.length > 0)
  assert.equal(json(await call('invoke', {command: 'session.info'})).revision, 1)

  const render = await call('render', {view: 'front', width: 256, height: 256})
  assert.ok(!render.isError, JSON.stringify(render.content[0]))
  const image = render.content.find(c => c.type === 'image')
  assert.equal(image?.mimeType, 'image/png')
  assert.ok((image?.data?.length ?? 0) > 1000, 'render returned no image data')

  assert.ok(json(await call('undo')).undone.length === 1)

  const terms = await call('invoke', {command: 'setup', input: {acceptTerms: true}})
  assert.equal(terms.isError, true)
  assert.equal(json(terms).error.code, 'terms_required')
})
