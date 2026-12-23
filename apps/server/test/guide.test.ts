// What the guide says must be true: every command, option, id and value in it is read against the
// contracts and the catalog. No assets, daemon or browser.
import assert from 'node:assert/strict'
import {runInThisContext} from 'node:vm'
import {decodeCommandInput, findCommand} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import {test} from 'vite-plus/test'
import {parseCommandArgs, splitGlobals} from '../src/argv.ts'
import {CHOICE_FIELDS, CONTROL_TABLES, controlTable} from '../src/catalog.ts'
import {guideText, topicList, topicNames} from '../src/guide.ts'
import {commandLines, describeText} from '../src/help.ts'
import {commandNamed, commands, resolveCommand} from '../src/manifest.ts'
import {problemsIn} from '../src/mistakes.ts'

/** Commands of other parts that the texts prepare for. They are named only once the contracts have them. */
const EXPECTED = ['qa', 'match', 'clothing.settle', 'character.get', 'character']

const accepts = (name: string, input: unknown) =>
  Exit.isSuccess(Effect.runSyncExit(decodeCommandInput(findCommand(name)!, input)))

const words = (line: string) =>
  (line.match(/(?:'[^']*'|"[^"]*"|[^\s'"])+/g) ?? []).map(w => w.replace(/^'(.*)'$/, '$1'))

/** `hair.set({style: 'lob'})` */
function functionCalls(text: string) {
  // `character` is a declaration, not a command call: its form is checked by character.test.ts.
  return [...text.matchAll(/\b(?!character\()([a-z]+(?:\.[a-z-]+)?)\((\{[^\n]*?\})\)/g)].map(
    ([source, name, argument]) => ({
      source: source!,
      name: name!,
      input: runInThisContext(`(${argument})`) as Record<string, unknown>,
    }),
  )
}

/** `exh hair.set lob --color '#3b2417'` at the start of a line or in backticks. */
const commandCalls = (text: string) =>
  [...text.matchAll(/(?:^|`|: |, | {2,})exh ((?:--session \S+ )?[a-z][^\n`]*?)(?= {3}|`|\. |\n|$)/gm)].map(
    ([, line]) => line!,
  )

test('the quick start is one screen and every topic is short', () => {
  assert.ok(Buffer.byteLength(guideText()) <= 2048, `${Buffer.byteLength(guideText())} bytes`)
  for (const topic of topicNames()) {
    const size = Buffer.byteLength(guideText(topic))
    assert.ok(size <= 2560, `${topic}: ${size} bytes`)
    assert.ok(topicList().includes(topic) && guideText().includes(topic), topic)
  }
})

test('every call in the guide is one its command takes', async t => {
  let checked = 0
  for (const topic of ['start', ...topicNames()]) {
    const text = guideText(topic)
    for (const {source, name, input} of functionCalls(text)) {
      const def = commandNamed(name)
      assert.ok(def, `${topic}: ${source}`)
      const nested = def.assignments && !(def.assignments in input) ? splitValues(def.name, input) : input
      assert.ok(accepts(name, nested), `${topic}: ${source} is not valid`)
      assert.deepEqual(problemsIn(def, nested), [], `${topic}: ${source}`)
      checked++
    }
    for (const line of commandCalls(text)) {
      if (/<|^mcp|\.\.\./.test(line)) continue
      const {rest} = splitGlobals(words(line.replace(/ {3,}.*$/, '').replace(/[.,;:]$/, '')))
      const found = resolveCommand(rest[0]!, rest[1])
      assert.ok(found, `${topic}: exh ${line}`)
      if (['run', 'guide', 'search', 'describe', 'setup'].includes(found.command.name)) continue
      const options = rest.filter(word => word.startsWith('--')).map(word => word.slice(2).replace(/^no-/, ''))
      // A sentence can go on after a command: then only its options are checked.
      const sentence = rest.some(word => /^(names|brings|fits|answers|prints|renders|does)$/.test(word))
      if (sentence) {
        const known = found.command.fields.map(f => f.key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`))
        for (const option of options) assert.ok(known.includes(option), `${topic}: exh ${line}: --${option}`)
        continue
      }
      const input = parseCommandArgs(found.command, rest.slice(found.words))
      assert.ok(accepts(found.command.name, input), `${topic}: exh ${line} is not valid`)
      assert.deepEqual(problemsIn(found.command, input), [], `${topic}: exh ${line}`)
      checked++
    }
  }
  assert.ok(checked > 50, `checked ${checked} calls`)
  const missing = EXPECTED.filter(name => !commandNamed(name))
  if (missing.length) await t.annotate(`not in the contracts yet: ${missing.join(', ')}`)
})

const splitValues = (command: string, input: Record<string, unknown>) => {
  const def = commandNamed(command)!
  const own = new Set(def.fields.map(field => field.key))
  const entries = Object.entries(input)
  return {
    ...Object.fromEntries(entries.filter(([key]) => own.has(key))),
    [def.assignments!]: Object.fromEntries(entries.filter(([key]) => !own.has(key))),
  }
}

test('every command the texts name exists', () => {
  const groups = new Set(commands.filter(({name}) => name.includes('.')).map(({name}) => name.split('.')[0]!))
  for (const topic of ['start', 'list', ...topicNames()])
    for (const [name, group] of guideText(topic).matchAll(/(?<![\w./-])([a-z]+)\.[a-z]+(?:-[a-z]+)*(?![\w(.]*\/)/g)) {
      if (!groups.has(group!) || /\.(js|json|png|glb|exhuman|csv|valid|problems)$/.test(name)) continue
      assert.ok(commandNamed(name), `${topic}: ${name}`)
    }
})

test('a topic, a command and plain words all lead somewhere', () => {
  assert.match(guideText('garments'), /^# clothing/)
  assert.match(guideText('body.set'), /^exh body\.set/)
  assert.match(guideText('leather jacket'), /motoJacket/)
  assert.equal(guideText('list'), topicList())
  assert.match(guideText('hair', 'mcp'), /exh_call \{"command":"hair\.set"/)
})

test('describe fits a command on a screen and lists every option', () => {
  assert.ok(Buffer.byteLength(commandLines()) < 9000)
  for (const def of commands) {
    const text = describeText(def)
    assert.ok(Buffer.byteLength(text) < 4096, `${def.name}: ${Buffer.byteLength(text)} bytes`)
    for (const field of def.fields)
      if (field.key !== def.assignments)
        assert.ok(
          text.includes('--' + field.key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)),
          `${def.name} ${field.key}`,
        )
  }
})

test('the catalog belongs to commands and options that exist', () => {
  for (const entry of CHOICE_FIELDS) {
    const [command = '', field] = entry.split(' ')
    // `run views` waits for the option.
    if (command === 'run') continue
    assert.ok(
      commandNamed(command)?.fields.some(({key}) => key === field),
      entry,
    )
  }
  for (const table of CONTROL_TABLES) {
    assert.ok(commandNamed(table.split(' ')[0]!), table)
    assert.ok(controlTable(table).length > 0, table)
  }
})

test('the skill and the pages about the CLI name what exists', async () => {
  const {readFile} = await import('node:fs/promises')
  const read = (path: string) => readFile(new URL(`../../../${path}`, import.meta.url), 'utf8')
  const skill = await read('skills/exhuman/SKILL.md')
  assert.ok(Buffer.byteLength(skill) <= 4096, `${Buffer.byteLength(skill)} bytes`)
  for (const topic of topicNames()) assert.ok(skill.includes(topic), topic)
  for (const {source, name, input} of functionCalls(skill)) {
    const def = commandNamed(name)!
    assert.deepEqual(problemsIn(def, input), [], source)
  }
  for (const text of [skill, await read('docs/cli.md'), await read('docs/mcp.md')])
    for (const line of commandCalls(text)) {
      const {rest} = splitGlobals(words(line))
      if (rest[0] === 'mcp') continue
      assert.ok(resolveCommand(rest[0]!, rest[1]) || EXPECTED.includes(rest[0]!), `exh ${line}`)
    }
})

test('several topics come in one answer', () => {
  const both = guideText('body, face')
  assert.ok(both.includes(guideText('body')) && both.includes(guideText('face')))
  assert.equal(guideText('body,body'), guideText('body'))
})
