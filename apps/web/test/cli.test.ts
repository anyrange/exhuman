// "Copy as CLI / MCP" must produce calls the real exh parser and MCP server accept.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {parseCommandArgs, splitGlobals} from '../../server/src/argv.ts'
import {commandMap} from '../../server/src/registry.ts'
import {toolName as serverToolName} from '../../server/src/mcp.ts'
import {shellQuote, toCli, toMcp, toolName} from '../src/lib/cli.ts'

const words = (cli: string) =>
  cli.match(/'(?:[^']|'\\'')*'|\S+/g)!.map(w => (w.startsWith("'") ? w.slice(1, -1).replace(/'\\''/g, "'") : w))

function info(name: string) {
  const def = commandMap.get(name)!
  return {
    name,
    positional: def.positional ?? [],
    assignments: def.assignments ?? null,
    scope: def.scope,
    mcp: !!def.mcp,
  }
}

function roundTrip(name: string, input: Record<string, unknown>) {
  const cli = toCli(info(name), input, 'hero')
  const {globals, rest} = splitGlobals(words(cli).slice(1))
  assert.equal(rest[0], name)
  assert.deepEqual(parseCommandArgs(commandMap.get(name)!, rest.slice(1)), input, cli)
  return {cli, session: globals.session}
}

test('CLI strings parse back to the same input with the real argv parser', () => {
  const {cli, session} = roundTrip('body.set', {values: {waist: 64, height: 170}, pin: ['hip', 'chest']})
  assert.equal(cli, 'exh --session hero body.set waist=64 height=170 --pin hip,chest')
  assert.equal(session, 'hero')
  assert.equal(
    roundTrip('hair.set', {style: 'Hair_S_Casual', color: '#7b4731'}).cli,
    "exh --session hero hair.set Hair_S_Casual --color '#7b4731'",
  )
  roundTrip('render', {view: 'face', width: 320, camera: {position: [0, 1.6, 0.6], target: [0, 1.55, 0]}})
  roundTrip('clothing.visible', {garment: 'all', visible: false})
  roundTrip('face.expression', {preset: 'smile', gaze: [0.3, 0]})
  roundTrip('state.set', {path: 'look.backdrop', value: "it's"})
})

test('daemon commands get no --session', () => {
  assert.equal(toCli(info('session.list'), {}, 'hero'), 'exh session.list')
})

test('MCP calls use the direct tool when there is one, else invoke', () => {
  assert.equal(toolName('body.unpin-all'), serverToolName('body.unpin-all'))
  assert.deepEqual(toMcp(info('body.set'), {values: {waist: 64}}, 'hero'), {
    name: 'body_set',
    arguments: {values: {waist: 64}, session: 'hero'},
  })
  assert.deepEqual(toMcp(info('body.pin'), {keys: ['waist']}, 'hero'), {
    name: 'invoke',
    arguments: {command: 'body.pin', input: {keys: ['waist']}, session: 'hero'},
  })
})

test('shell quoting', () => {
  assert.equal(shellQuote('plain-1.5'), 'plain-1.5')
  assert.equal(shellQuote('two words'), "'two words'")
  assert.equal(shellQuote("it's"), `'it'\\''s'`)
  assert.equal(shellQuote(''), "''")
})
