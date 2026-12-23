import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {parseCommandArgs} from '../src/argv.ts'
import type {Surface} from '../src/call.ts'
import {ExhError} from '../src/errors.ts'
import {commandNamed} from '../src/manifest.ts'
import {explain, unknownCommand} from '../src/mistakes.ts'

/** The error of a line, as the CLI prints it. `said` is what the daemon answers when the line parses. */
function errorOf(line: string, said = '') {
  const [name = '', ...args] = line.split(' ')
  const def = commandNamed(name)!
  let input: Record<string, unknown> = {}
  try {
    input = parseCommandArgs(def, args)
  } catch (error) {
    return explain(error, {surface: 'cli', def})
  }
  return explain(new ExhError('invalid_input', said), {surface: 'cli', def, input})
}

const cases: ReadonlyArray<readonly [line: string, said: string, message: RegExp, fix: string | undefined]> = [
  ['session.open a.exhuman --name hero', '', /"a\.exhuman" is read as --name.*a file is --path/, undefined],
  ['render --widht 512', '', /no option --widht/, 'exh render --width 512'],
  ['render --width big', '', /not a number \(64\.\.4096\)/, undefined],
  ['render --width 9999', 'width: too big', /9999 is outside 64\.\.4096/, 'exh render --width 4096'],
  [
    'body.set height=1.78',
    'Height must be within 135–220 cm for this body',
    /1\.78 m is 178 cm/,
    'exh body.set height=178',
  ],
  ['body.set waist=640', 'Waist must be within 61–130 cm for this body', /640 mm is 64 cm/, 'exh body.set waist=64'],
  [
    'body.set height=1.78 wasit=64',
    'Height must be within 135–220 cm for this body',
    /178 cm\); no key wasit, it is waist$/,
    'exh body.set height=178 waist=64',
  ],
  ['body.set wasit=64', 'Unknown body control "wasit"', /it is waist/, 'exh body.set waist=64'],
  ['body.set --height 178', '', /height=178/, 'exh body.set height=178'],
  ['body.set noseWidth=10', 'Unknown body control "noseWidth"', /key of face\.set/, 'exh face.set noseWidth=10'],
  ['clothing.add jacket', 'Unknown garment "jacket"', /leatherJacket|motoJacket/, undefined],
  ['clothing.add skirt', 'Unknown garment "skirt"', /pleats/, undefined],
  ['clothing.add', 'garment: Missing key', /garment is missing/, undefined],
  ['hair.color brown', 'color: Use a #RRGGBB color', /not a #RRGGBB color/, "exh hair.color '#5a3825'"],
  [
    'hair.color #7b4731 --streaks 140 --root-length 300',
    'streaks: Expected a value between 0 and 100',
    /root-length 300 is outside 0\.\.120; streaks 140 is outside 0\.\.100/,
    "exh hair.color '#7b4731' --streaks 100 --root-length 120",
  ],
  ['export fbx', 'format: Expected', /one of glb, game/, undefined],
  ['face.expression smile=70', 'values.smile: Expected', /70 % is 0\.7/, 'exh face.expression smile=0.7'],
  [
    'hair.groom length=300 curly=4',
    'length must be within 35–160.',
    /300 is outside 35\.\.160; no key curly, it is curl/,
    'exh hair.groom length=160 curl=4',
  ],
]

test('an error says what it got, what is allowed and the corrected call when it is certain', () => {
  for (const [line, said, message, fix] of cases) {
    const error = errorOf(line, said)
    assert.match(error.message, message, line)
    assert.equal(error.fix, fix, line)
    assert.ok(error.fix !== undefined || error.hint !== undefined, line)
    assert.doesNotMatch(error.message, /\n/)
  }
})

test('a corrected call is right itself', () => {
  for (const [, , , fix] of cases) {
    if (!fix) continue
    const [name = '', ...args] = fix.replaceAll("'", '').split(' ').slice(1)
    assert.doesNotThrow(() => parseCommandArgs(commandNamed(name)!, args), fix)
  }
})

test('what only the daemon knows stays as it said it, without a fix', () => {
  const error = errorOf('body.set height=172', 'This body is a fixed (non-parametric) shape.')
  assert.match(error.message, /fixed \(non-parametric\) shape/)
  assert.equal(error.fix, undefined)
  // One mistake is known here and the other is not: correcting half of it is not a fix.
  const half = errorOf('hair.color #7b4731 --streaks 140', 'Apply a hairstyle first')
  assert.match(half.message, /Apply a hairstyle first; streaks 140/)
  assert.equal(half.fix, undefined)
})

test('every step of a run is read', () => {
  const def = commandNamed('run')!
  const commands = [
    {command: 'hair.set', input: {style: 'lob', color: 'brown'}},
    {command: 'body.sett', input: {}},
    {command: 'body.set', input: {height: 1.78}},
  ]
  const {message} = explain(new ExhError('invalid_input', 'color: Use a #RRGGBB color'), {
    surface: 'mcp',
    def,
    input: {commands},
  })
  const metres = explain(new ExhError('invalid_input', 'Height must be within 135–220 cm for this body'), {
    surface: 'mcp',
    def,
    input: {commands: commands.slice(2)},
  })
  assert.doesNotMatch(metres.message, /must be within/, 'said once')
  assert.match(message, /step 1 hair\.set.*step 2.*body\.sett.*step 3 body\.set.*178/)
})

const unknown = (line: string, surface: Surface = 'cli') => {
  const [name = '', ...rest] = line.split(' ')
  return unknownCommand(name, surface === 'mcp' ? {} : rest, {surface})
}

test('an unknown command becomes the right one, never its opposite', () => {
  assert.equal(unknown('body.get').fix, 'exh body.params')
  assert.equal(unknown('rander front').fix, 'exh render front')
  assert.equal(unknown('pose sett t').fix, 'exh pose.set t')
  assert.equal(unknown('hair.sett', 'mcp').fix, 'exh_call {"command":"hair.set"}')
  assert.match(unknown('body').message, /body\.params/)
  assert.equal(unknown('body').fix, undefined)
  assert.match(unknown('zzz').hint ?? '', /exh search/)
})

test('no stack traces, and files that are not there', () => {
  const crash = explain(new Error('boom\n    at x (file.ts:1:1)'), {surface: 'cli'})
  assert.deepEqual(crash, {code: 'internal', message: 'boom'})
  const missing = explain(Object.assign(new Error('ENOENT: x'), {code: 'ENOENT', path: 'steps.json'}), {surface: 'cli'})
  assert.deepEqual(missing, {code: 'not_found', message: 'No such file: steps.json'})
  const session = explain(new ExhError('no_session', 'No session named "hero".', 'x'), {
    surface: 'mcp',
    session: 'hero',
  })
  assert.equal(session.fix, 'exh_call {"command":"session.open","input":{"name":"hero"}}')
})

test('an option can be written like a setting', () => {
  const read = (name: string, ...args: string[]) => parseCommandArgs(commandNamed(name)!, args)
  assert.deepEqual(read('scene.light', 'mood=even', 'exposure=0.2'), {mood: 'even', values: {exposure: 0.2}})
  assert.deepEqual(read('beard.set', 'style=short', 'length=12'), {style: 'short', length: 12})
})
