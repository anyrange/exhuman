// The command spec is the single source for CLI parsing, help, describe and MCP
// tools. These tests need no assets, browser or daemon.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {parseCommandArgs, splitGlobals} from '../src/argv.ts'
import {commandHelp} from '../src/cli.ts'
import {describeCommand} from '../src/commands/meta.ts'
import {guideText} from '../src/guide.ts'
import {handleTool, mcpTools, toolName} from '../src/mcp.ts'
import {commandMap, commands} from '../src/registry.ts'
import {fields, jsonSchema} from '../src/spec.ts'

const words = (cli: string) =>
  cli.match(/'[^']*'|"[^"]*"|\S+/g)!.map(w => (/^(['"]).*\1$/.test(w) ? w.slice(1, -1) : w))

test('every command has a unique dotted name, a summary and an object input', () => {
  assert.ok(commands.length >= 60, `expected the full command surface, got ${commands.length}`)
  assert.equal(new Set(commands.map(c => c.name)).size, commands.length)
  for (const c of commands) {
    assert.match(c.name, /^[a-z]+(\.[a-z-]+)?$/, c.name)
    assert.ok(c.summary.length > 10, `${c.name} summary`)
    assert.ok(['local', 'daemon', 'session'].includes(c.scope), c.name)
    assert.equal(jsonSchema(c.input).type, 'object', `${c.name} input schema`)
    assert.ok(c.run || c.page, `${c.name} has no implementation`)
    for (const key of c.positional ?? [])
      assert.ok(
        fields(c.input).some(f => f.key === key),
        `${c.name} positional ${key}`,
      )
    if (c.assignments)
      assert.equal(fields(c.input).find(f => f.key === c.assignments)?.kind, 'record', `${c.name} assignments`)
  }
})

test('every documented example parses and validates against its schema', () => {
  let checked = 0
  for (const c of commands) {
    for (const example of c.examples ?? []) {
      const {rest} = splitGlobals(words(example.cli))
      assert.equal(rest[0], c.name, `example "${example.cli}" names its command`)
      if (c.name === 'run' && rest[1] && !rest[1].startsWith('--')) continue // file argument
      const input = parseCommandArgs(c, rest.slice(1))
      const parsed = c.input.safeParse(input)
      assert.ok(parsed.success, `${example.cli}: ${parsed.success ? '' : parsed.error.message}`)
      if (example.input) assert.deepEqual(input, example.input, example.cli)
      checked++
    }
  }
  assert.ok(checked > 50, `checked ${checked} examples`)
})

test('CLI parsing: assignments, flags, kebab-case, booleans, lists and errors', () => {
  const body = commandMap.get('body.set')!
  assert.deepEqual(parseCommandArgs(body, ['waist=64', 'hip=96.5', '--pin', 'height,chest', '--force']), {
    values: {waist: 64, hip: 96.5},
    pin: ['height', 'chest'],
    force: true,
  })
  const render = commandMap.get('render')!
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
  assert.ok(render.input.safeParse(input).success)
  assert.equal(parseCommandArgs(render, ['--no-transparent']).transparent, false)
  assert.throws(
    () => parseCommandArgs(render, ['--widht', '5']),
    (e: any) => e.code === 'invalid_input' && /--width/.test(e.hint),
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
  assert.equal(globals.json, true)
  assert.deepEqual(rest, ['state.get', 'look'])
})

test('schema validation rejects bad colors, enums and ranges', () => {
  assert.equal(commandMap.get('hair.color')!.input.safeParse({color: 'brown'}).success, false)
  assert.equal(commandMap.get('hair.color')!.input.safeParse({color: '#7b4731'}).success, true)
  assert.equal(commandMap.get('export')!.input.safeParse({format: 'fbx'}).success, false)
  assert.equal(commandMap.get('render')!.input.safeParse({width: 99999}).success, false)
})

test('help and describe come from the same spec', () => {
  for (const c of commands) {
    const help = commandHelp(c)
    for (const f of fields(c.input))
      assert.ok(
        help.includes('--' + f.key.replace(/[A-Z]/g, m => '-' + m.toLowerCase())),
        `${c.name} help lists ${f.key}`,
      )
    const d = describeCommand(c) as any
    assert.deepEqual(
      d.arguments.map((a: any) => a.name),
      fields(c.input).map(f => f.key),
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
  for (const c of commands.filter(c => c.mcp)) {
    const tool = tools.find(t => t.name === toolName(c.name))!
    assert.ok(tool, c.name)
    assert.equal(tool.annotations.readOnlyHint, c.readOnly)
    const props = tool.inputSchema.properties as Record<string, unknown>
    for (const f of fields(c.input)) assert.ok(f.key in props, `${tool.name}.${f.key}`)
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

test('guide sections are addressable', () => {
  assert.match(guideText(), /# exhuman agent guide/)
  assert.match(guideText('render'), /^## Render/)
  assert.match(guideText('zzz-nothing'), /No guide section/)
})

test('editor-side errors are classified', async () => {
  const {classifyPageError, pageErrorMessage} = await import('../src/errors.ts')
  assert.equal(classifyPageError('Waist must be within 60.87–138.7 cm for this body').code, 'invalid_input')
  assert.equal(classifyPageError('Unknown hairstyle "x". Studio: a').code, 'invalid_input')
  assert.equal(classifyPageError('lipColor takes a #hex color.').code, 'invalid_input')
  assert.equal(
    classifyPageError('Muscle definition needs the optional Athletic body source, which is not installed.').code,
    'unavailable',
  )
  assert.equal(classifyPageError('WebGL context lost').code, 'engine_error')
  assert.equal(pageErrorMessage(new Error('page.evaluate: Error: Unknown pose "x".\n    at foo')), 'Unknown pose "x".')
})
