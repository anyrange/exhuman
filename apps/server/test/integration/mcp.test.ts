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

const image = (result: ToolResult) => result.content.find(c => c.type === 'image')
const error = (result: ToolResult) => json(result).error

test('four tools reach a session: status, edits, inline renders, errors with a fix', async t => {
  if (skip) return t.skip(skip)
  const {tools} = await client!.listTools()
  assert.deepEqual(
    tools.map(tool => tool.name),
    ['exh_run', 'exh_call', 'exh_guide', 'exh_status'],
  )
  assert.equal(json(await call('exh_status')).setup, 'installed')

  const before = error(await call('exh_call', {command: 'body.set', input: {height: 172}}))
  assert.equal(before.code, 'no_session')
  assert.match(before.fix, /session\.open/)

  const open = json(await call('exh_call', {command: 'session.open', input: {preset: 'neutral', replace: true}}))
  assert.equal(open.status, 'ready')
  const steps = [{command: 'body.set', input: {height: 172}}]
  assert.ok(!(await call('exh_run', {commands: steps})).isError)
  assert.equal(json(await call('exh_call', {command: 'session.info'})).revision, 1)

  const metres = error(await call('exh_call', {command: 'body.set', input: {height: 1.78, wasit: 64}}))
  assert.match(metres.message, /178 cm.*waist|waist.*178 cm/)
  assert.deepEqual(JSON.parse(metres.fix.replace('exh_call ', '')), {
    command: 'body.set',
    input: {height: 178, waist: 64},
  })

  const status = json(await call('exh_status'))
  assert.equal(status.session, S)
  assert.ok(status.sessions.some((session: {name: string}) => session.name === S))
})

test('what the guide says about the body is what the body takes', async t => {
  if (skip) return t.skip(skip)
  const {controlsDefaults, controls} = json(await call('exh_call', {command: 'body.params'}))
  const keys = new Set(controls.map((row: object) => ({...controlsDefaults, ...row}).key))
  const {BODY_KEYS, choiceIds} = await import('../../src/catalog.ts')
  assert.deepEqual(
    BODY_KEYS.filter(key => !keys.has(key)),
    [],
  )
  const lists = json(await call('exh_call', {command: 'catalog.list'}))
  for (const kind of ['presets', 'hairstyles', 'clips', 'poses', 'garments', 'looks'])
    assert.deepEqual(new Set(choiceIds(kind)), new Set<string>(lists[kind]), kind)
  assert.equal(choiceIds('eyes').length, lists.eyes.length)
})

test('the names of the full list work in the short one', async t => {
  if (skip) return t.skip(skip)
  const set = json(await call('body_set', {values: {height: 170}}))
  assert.ok(set.changed.length > 0)
  const render = await call('render', {view: 'front', width: 256, height: 256})
  assert.ok(!render.isError, JSON.stringify(render.content[0]))
  assert.equal(image(render)?.mimeType, 'image/png')
  assert.ok((image(render)?.data?.length ?? 0) > 1000, 'render returned no image data')
  const batch = await call('exh_run', {commands: [{command: 'render', input: {width: 256, height: 256}}]})
  assert.ok((image(batch)?.data?.length ?? 0) > 1000, 'a render in a run returned no image data')
  assert.doesNotMatch(batch.content[0]!.text ?? '', /imageBase64/)
  assert.ok(json(await call('undo')).undone.length === 1)

  const terms = await call('invoke', {command: 'setup', input: {acceptTerms: true}})
  assert.equal(terms.isError, true)
  assert.equal(error(terms).code, 'terms_required')
})
