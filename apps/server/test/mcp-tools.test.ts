// The four tools of `exh mcp`: small, true to the contract of `run`, and no way around the terms.
import assert from 'node:assert/strict'
import {allCommands, fields, findCommand, mcpTools} from '@exhuman/contracts'
import {test} from 'vite-plus/test'
import {brief} from '../src/brief.ts'
import {INSTRUCTIONS, listTools} from '../src/mcp-tools.ts'
import {handleTool} from '../src/mcp.ts'

const run = findCommand('run')!
const textOf = (reply: Awaited<ReturnType<typeof handleTool>>) =>
  reply.content.map(part => (part.type === 'text' ? part.text : '')).join('')

test('the list and the instructions stay under 4 KB', () => {
  const tools = listTools(run, false)
  assert.deepEqual(
    tools.map(({name}) => name),
    ['exh_run', 'exh_call', 'exh_guide', 'exh_status'],
  )
  const size = Buffer.byteLength(JSON.stringify({tools})) + Buffer.byteLength(INSTRUCTIONS)
  assert.ok(size < 4096, `${size} bytes`)
  assert.deepEqual(listTools(run, true), mcpTools())
})

test('exh_run takes what the contract of run takes', () => {
  const properties = listTools(run, false)[0]!.inputSchema.properties as Record<string, unknown>
  for (const {key} of fields(run)) assert.ok(key in properties, key)
  assert.ok('session' in properties && 'agent' in properties)
})

test('annotations: what can edit or overwrite does not claim to be harmless', () => {
  const hints = Object.fromEntries(listTools(run, false).map(({name, annotations}) => [name, annotations]))
  for (const name of ['exh_run', 'exh_call']) {
    assert.equal(hints[name]!.readOnlyHint, false)
    assert.equal(hints[name]!.destructiveHint, true)
  }
  for (const name of ['exh_guide', 'exh_status']) assert.equal(hints[name]!.readOnlyHint, true)
  const full = Object.fromEntries(mcpTools().map(({name, annotations}) => [name, annotations]))
  assert.equal(full.render!.readOnlyHint, false, 'render --out writes a file')
  assert.equal(full.body_params!.readOnlyHint, true)
})

test('no tool accepts the terms of the publishers', async () => {
  const input = {acceptTerms: true}
  const step = {commands: [{command: 'setup', input}]}
  for (const [name, args] of [
    ['exh_call', {command: 'setup', input}],
    ['invoke', {command: 'setup', input}],
    ['exh_run', step],
    ['run', step],
    ['exh_call', {command: 'run', input: step}],
  ] as const) {
    const reply = await handleTool(name, args)
    assert.equal(reply.isError, true, name)
    assert.match(textOf(reply), /terms_required/, name)
  }
  for (const command of allCommands.filter(({personOnly}) => personOnly.length))
    assert.equal(command.scope, 'local', `${command.name} would be reachable from a script`)
})

test('the guide tool is topics, commands, schemas and search in one', async () => {
  assert.match(textOf(await handleTool('exh_guide', {})), /^# exhuman/)
  assert.match(textOf(await handleTool('exh_guide', {topic: 'hair'})), /^# hair/)
  assert.match(textOf(await handleTool('exh_guide', {topic: 'body_set'})), /^exh body\.set/)
  assert.match(textOf(await handleTool('exh_guide', {topic: 'body.set', full: true})), /inputSchema/)
  assert.match(textOf(await handleTool('exh_guide', {topic: 'leather jacket'})), /exh_call .*motoJacket/)
})

test('an unknown command or tool names the way on', async () => {
  assert.match(textOf(await handleTool('exh_call', {command: 'hair_sett', input: {style: 'lob'}})), /"fix"/)
  assert.match(textOf(await handleTool('nothing_here', {})), /unknown_command/)
})

test('a table says once what most rows share, and loses nothing', () => {
  const rows = Array.from({length: 6}, (_, i) => ({key: `k${i}`, min: 0, pinned: i === 2}))
  const short = brief({rows, name: 'x'}) as {rowsDefaults: object; rows: object[]; name: string}
  assert.deepEqual(short.rowsDefaults, {min: 0, pinned: false})
  assert.deepEqual(short.rows[0], {key: 'k0'})
  assert.deepEqual(
    short.rows.map(row => ({...short.rowsDefaults, ...row})).map(({...row}) => row),
    rows.map(row => ({min: row.min, pinned: row.pinned, key: row.key})),
  )
  assert.deepEqual(brief({rows: rows.slice(0, 3)}), {rows: rows.slice(0, 3)})
})
