// The contracts are the single source for CLI parsing, help, describe and MCP tools. These tests
// need no assets, browser or daemon.
import assert from 'node:assert/strict'
import {
  allCommands,
  cliCommand,
  decodeCommandInput,
  describeCommand,
  fields,
  findCommand,
  jsonSchema,
  mcpTools,
  toolName,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import {test} from 'vite-plus/test'
import {parseCommandArgs, splitGlobals} from '../src/argv.ts'
import {commandHelp} from '../src/cli.ts'
import {daemonHandler, sessionHandler} from '../src/commands/index.ts'
import {commandNamed, commands} from '../src/manifest.ts'
import {handleTool} from '../src/mcp.ts'

const handlerFor = (name: string) => daemonHandler(name) ?? sessionHandler(name)

const accepts = (name: string, input: unknown) =>
  Exit.isSuccess(Effect.runSyncExit(decodeCommandInput(findCommand(name)!, input)))

const words = (cli: string) =>
  cli.match(/'[^']*'|"[^"]*"|\S+/g)!.map(w => (/^(['"]).*\1$/.test(w) ? w.slice(1, -1) : w))

test('commands.json is what the contracts say (else run `vp run commands:generate`)', () => {
  assert.deepEqual(commands, JSON.parse(JSON.stringify(allCommands.map(cliCommand))))
})

test('every command has a unique dotted name, a summary, an object input and an implementation', () => {
  assert.ok(allCommands.length >= 60, `expected the full command surface, got ${allCommands.length}`)
  for (const c of allCommands) {
    assert.match(c.name, /^[a-z]+(\.[a-z-]+)?$/, c.name)
    assert.ok(c.summary.length > 10, `${c.name} summary`)
    assert.equal(jsonSchema(c.input).type, 'object', `${c.name} input schema`)
    // Page commands may have a handler that wraps the engine's part.
    if (c.runsIn === 'daemon') assert.ok(handlerFor(c.name), `${c.name} has no implementation`)
    if (c.runsIn === 'cli') assert.equal(handlerFor(c.name), undefined, `${c.name} runs in the CLI only`)
    if (c.assignments)
      assert.equal(fields(c).find(f => f.key === c.assignments)?.kind, 'record', `${c.name} assignments`)
  }
})

test('every documented example parses and validates against its schema', () => {
  let checked = 0
  for (const c of commands) {
    for (const example of c.examples) {
      const {rest} = splitGlobals(words(example.cli))
      assert.equal(rest[0], c.name, `example "${example.cli}" names its command`)
      if (c.name === 'run' && rest[1] && !rest[1].startsWith('--')) continue // file argument
      const input = parseCommandArgs(c, rest.slice(1))
      assert.ok(accepts(c.name, input), example.cli)
      if (example.input) assert.deepEqual(input, example.input, example.cli)
      checked++
    }
  }
  assert.ok(checked > 50, `checked ${checked} examples`)
})

test('CLI parsing: assignments, flags, kebab-case, booleans, lists and errors', () => {
  const body = commandNamed('body.set')!
  assert.deepEqual(parseCommandArgs(body, ['waist=64', 'hip=96.5', '--pin', 'height,chest', '--force']), {
    values: {waist: 64, hip: 96.5},
    pin: ['height', 'chest'],
    force: true,
  })
  const render = commandNamed('render')!
  const input = parseCommandArgs(render, [
    'face',
    '--width',
    '512',
    '--height=256',
    '--transparent',
    '--camera',
    '{"position":[0,1.6,1],"target":[0,1.6,0]}',
  ])
  assert.deepEqual(input, {
    view: 'face',
    width: 512,
    height: 256,
    transparent: true,
    camera: {position: [0, 1.6, 1], target: [0, 1.6, 0]},
  })
  assert.ok(accepts('render', input))
  const compare = commandNamed('face.compare')!
  assert.deepEqual(parseCommandArgs(compare, ['face.png', 'sheet.png@0,0,0.25,1', '--height', '512']), {
    pictures: ['face.png', 'sheet.png@0,0,0.25,1'],
    height: 512,
  })
  assert.deepEqual(parseCommandArgs(compare, ['--pictures', 'face.png,sheet.png@0,0,0.25,1,back.png']), {
    pictures: ['face.png', 'sheet.png@0,0,0.25,1', 'back.png'],
  })
  assert.equal(parseCommandArgs(render, ['--no-transparent']).transparent, false)
  assert.throws(
    () => parseCommandArgs(render, ['--widht', '5']),
    (e: any) => e.code === 'invalid_input' && /--widht/.test(e.message),
  )
  assert.throws(
    () => parseCommandArgs(render, ['--width', 'big']),
    (e: any) => e.code === 'invalid_input',
  )
  assert.throws(
    () => parseCommandArgs(render, ['front', 'extra']),
    (e: any) => e.code === 'invalid_input',
  )
  const {globals, rest} = splitGlobals(['--session', 'hero', '--json', 'state.get', 'look'])
  assert.equal(globals.session, 'hero')
  assert.equal(splitGlobals(['undo', '--as', 'face']).globals.agent, 'face')
  assert.equal(splitGlobals(['--as=face', 'undo']).globals.agent, 'face')
  assert.equal(globals.json, true)
  assert.deepEqual(rest, ['state.get', 'look'])
})

test('schema validation rejects bad colors, enums and ranges', () => {
  assert.equal(accepts('hair.color', {color: 'brown'}), false)
  assert.equal(accepts('hair.color', {color: '#7b4731'}), true)
  assert.equal(accepts('export', {format: 'fbx'}), false)
  assert.equal(accepts('render', {width: 99999}), false)
})

test('help and describe come from the same spec', () => {
  for (const c of commands) {
    const help = commandHelp(c)
    for (const f of c.fields)
      assert.ok(
        help.includes('--' + f.key.replace(/[A-Z]/g, m => '-' + m.toLowerCase())),
        `${c.name} help lists ${f.key}`,
      )
    const d = describeCommand(findCommand(c.name)!) as any
    assert.deepEqual(
      d.arguments.map((a: any) => a.name),
      c.fields.map(f => f.key),
    )
    assert.equal(d.inputSchema.type, 'object')
  }
})

test('MCP tools are derived from the spec with session routing', async () => {
  const tools = mcpTools()
  const names = tools.map(t => t.name)
  assert.equal(new Set(names).size, names.length)
  for (const t of tools) assert.match(t.name, /^[a-zA-Z0-9_-]{1,64}$/)
  assert.ok(names.includes('describe') && names.includes('invoke'))
  assert.ok(tools.length >= 20 && tools.length <= 40, `catalog size ${tools.length}`)
  for (const c of allCommands.filter(c => c.mcp)) {
    const tool = tools.find(t => t.name === toolName(c.name))!
    assert.ok(tool, c.name)
    // A read-only command can still write a file, so the reverse does not hold.
    if (tool.annotations.readOnlyHint) assert.ok(c.readOnly, `${c.name} edits`)
    const props = tool.inputSchema.properties as Record<string, unknown>
    for (const f of fields(c)) assert.ok(f.key in props, `${tool.name}.${f.key}`)
    if (c.scope !== 'local') assert.ok('session' in props, `${tool.name} has session`)
  }
  for (const essential of [
    'session.open',
    'body.set',
    'hair.set',
    'clothing.add',
    'pose.set',
    'render',
    'render.sheet',
    'render.compare',
    'render.diff',
    'qa',
    'export',
    'undo',
    'snapshot.restore',
  ]) {
    assert.ok(names.includes(toolName(essential)), essential)
  }
  const unknown = await handleTool('invoke', {command: 'no.such'})
  assert.equal(unknown.isError, true)
  assert.match(unknown.content[0]!.type === 'text' ? unknown.content[0]!.text : '', /unknown_command/)
  const described = await handleTool('describe', {command: 'body.set'})
  assert.ok(!described.isError)
  assert.match((described.content[0] as any).text, /inputSchema/)
  const terms = await handleTool('invoke', {command: 'setup', input: {acceptTerms: true}})
  assert.equal(terms.isError, true, 'MCP clients cannot accept publisher terms')
  assert.match((terms.content[0] as any).text, /terms_required/)
})
