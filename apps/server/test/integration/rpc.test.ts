// /v1/rpc on a real session. The contract describes what the commands return; this test asks the
// daemon the same thing over HTTP (the raw result) and over RPC (through the contract) and fails
// when the contract refuses a result, or drops something the raw result had.
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {
  allCommands,
  findCommand,
  FrameRequest,
  SessionName,
  ViewerId,
  type CommandInput,
  type InvokeRequest,
  type KnownCommandName,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {connect, type DaemonInfo} from '../../src/client.ts'
import {missingRequirement} from '../support/live.ts'
import {withClient, type Client} from '../support/rpcClient.ts'

const session = SessionName.make('rpc')
let skip: string | false = false
let daemon: DaemonInfo
let dir = ''

const ask = <A, E>(use: (client: Client) => Effect.Effect<A, E>, serialization: 'json' | 'binary' = 'json') =>
  withClient({port: daemon.port, headers: {authorization: `Bearer ${daemon.token}`}, serialization}, use)

const invoke = (command: string, input: unknown = {}, options: Partial<InvokeRequest> = {}) =>
  ask(client => client['Command.Invoke']({command, input, session, ...options}))

/** The same command over HTTP: the result as the daemon made it. */
const raw = async (command: string, input: unknown = {}): Promise<unknown> => {
  const response = await fetch(`${daemon.url}/v1/run`, {
    method: 'POST',
    headers: {authorization: `Bearer ${daemon.token}`},
    body: JSON.stringify({command, input, session}),
  })
  const body = (await response.json()) as {result?: unknown; error?: unknown}
  if (body.error !== undefined) throw new Error(`${command}: ${JSON.stringify(body.error)}`)
  return body.result
}

/** Every key in a JSON value, as paths. Array items share one path, so lists of any length compare. */
const keys = (value: unknown, path = '', found = new Set<string>()) => {
  if (Array.isArray(value)) for (const item of value) keys(item, `${path}[]`, found)
  else if (Predicate.isObject(value))
    for (const [key, child] of Object.entries(value)) {
      found.add(`${path}.${key}`)
      keys(child, `${path}.${key}`, found)
    }
  return found
}

const CHANGE = new Set(['.changed', '.revision', '.diff', '.coalesced'])

const lostKeys = (command: string, before: unknown, after: unknown) => {
  const kept = keys(after)
  const journaled = findCommand(command)?.journaled === true
  return [...keys(before)].filter(key => {
    const top = /^\.[^.[]+/.exec(key)?.[0] ?? key
    return !kept.has(key) && !(journaled && CHANGE.has(top)) && !key.endsWith('.imageBase64')
  })
}

beforeAll(async () => {
  skip = await missingRequirement()
  if (skip) return
  dir = await mkdtemp(join(tmpdir(), 'exh-rpc-live-'))
  const info = await connect()
  if (info === null) throw new Error('The daemon did not start.')
  daemon = info
  const opened = await invoke('session.open', {name: session, preset: 'asian', replace: true})
  expect(opened.output).toMatchObject({name: session, status: 'ready'})
  await invoke('scene.light', {values: {exposure: 0.1}})
}, 600_000)

afterAll(async () => {
  if (dir) await rm(dir, {recursive: true, force: true})
})

const on = <N extends KnownCommandName>(command: N, input: CommandInput<N>): readonly [string, unknown] => [
  command,
  input,
]

/** At least one call per read command. A new read command has to be added here. */
const READS = [
  on('daemon.status', {}),
  on('daemon.status', {gpu: false, setup: false}),
  on('session.list', {}),
  on('session.info', {}),
  on('agent.list', {all: true}),
  on('session.save', {path: 'save.exhuman'}),
  on('history', {}),
  on('snapshot.create', {name: 'before'}),
  on('snapshot.list', {}),
  on('snapshot.diff', {name: 'before'}),
  on('state.get', {}),
  on('state.get', {path: 'look', keys: true}),
  on('state.get', {path: 'look.exposure'}),
  on('catalog.list', {}),
  on('catalog.list', {kind: 'garments'}),
  on('body.params', {}),
  on('body.params', {detail: true}),
  on('body.measure', {}),
  on('body.measure', {format: 'csv', out: 'measure.csv'}),
  on('face.params', {section: 'shape'}),
  on('face.params', {section: 'anatomy'}),
  on('face.params', {section: 'expression'}),
  on('look.params', {}),
  on('hair.params', {}),
  on('character.get', {}),
  on('clothing.list', {}),
  on('clothing.params', {garment: 'hoodie'}),
  on('pose.params', {}),
  on('scene.params', {}),
  on('render', {view: 'face', width: 128, height: 128, out: 'face.png'}),
  on('render.sheet', {tileWidth: 96, tileHeight: 128, out: 'sheet.png'}),
  on('render.frames', {clip: 'wave', count: 2, tileHeight: 128, out: 'frames.png'}),
  on('render.compare', {reference: 'face.png', view: 'face', height: 256, out: 'compare.png'}),
  on('render', {view: 'face', width: 640, height: 640, out: 'face-large.png'}),
  on('face.compare', {pictures: ['face-large.png'], height: 256, out: 'faces.png'}),
  on('render.diff', {a: 'before', width: 128, height: 128, out: 'diff.png'}),
  on('qa', {}),
  on('snapshot.delete', {name: 'before'}),
  on('export', {format: 'csv', out: 'body.csv'}),
]

/** At least one edit per group, in an order that gives the later reads something to report. */
const EDITS = [
  on('state.set', {path: 'look.exposure', value: 0.5}),
  on('body.set', {values: {height: 172, waist: 66}, pin: ['height']}),
  on('body.pin', {keys: ['hip']}),
  on('body.unpin-all', {}),
  on('body.detail', {region: 'breasts', values: {size: 20, lift: 10}}),
  on('face.set', {values: {noseLength: 25, jawWidth: -15}}),
  on('face.expression', {preset: 'smile'}),
  on('skin.set', {tone: '#c68e6e', finish: 'Dewy'}),
  on('eyes.set', {values: {eyeColor: '#3b6a8a', eyePupil: 35}}),
  on('eyes.preset', {index: 3}),
  on('makeup.set', {layer: 'Lips', values: {Color: '#8a2b35', Opacity: 0.6}}),
  on('hair.set', {style: 'Hair_S_Casual', color: '#7b4731'}),
  on('hair.color', {color: '#975b3d'}),
  on('hair.groom', {values: {length: 120, curl: 40}}),
  on('brows.set', {color: '#2a1d18', density: 80}),
  on('lashes.set', {shape: 'LongCurl'}),
  on('clothing.add', {garment: 'hoodie', color: '#3d5a80'}),
  on('clothing.dye', {garment: 'hoodie', color: '#803d3d'}),
  on('clothing.look', {look: 'heather'}),
  on('pose.set', {pose: 'contrapposto'}),
  on('pose.joint', {joint: 'head', rotation: [0, 15, 0]}),
  on('hands.set', {preset: 'fist', side: 'right'}),
  on('feet.set', {preset: 'tiptoe'}),
  on('scene.light', {mood: 'daylight', values: {exposure: 0.3}}),
  on('scene.backdrop', {color: '#202020'}),
  on('run', {
    commands: [
      {command: 'hair.color', input: {color: '#7b4731'}},
      {command: 'pose.clear', input: {}},
    ],
  }),
]

const inDir = (input: unknown) => {
  if (!Predicate.isObject(input)) return input
  const field = 'out' in input ? 'out' : 'path' in input && String(input.path).endsWith('.exhuman') ? 'path' : undefined
  const placed = field === undefined ? input : {...input, [field]: join(dir, String(Reflect.get(input, field)))}
  if ('pictures' in placed && Array.isArray(placed.pictures))
    return {...placed, pictures: placed.pictures.map(name => join(dir, String(name)))}
  return 'reference' in placed ? {...placed, reference: join(dir, String(placed.reference))} : placed
}

const compareReads = async () => {
  const problems: Array<string> = []
  for (const [command, input] of READS.map(([name, value]) => [name, inDir(value)] as const)) {
    const call = `${command} ${JSON.stringify(input)}`
    try {
      const before = await raw(command, input)
      if (command === 'snapshot.delete') await raw('snapshot.create', {name: 'before'})
      const lost = lostKeys(command, before, (await invoke(command, input)).output)
      if (lost.length > 0) problems.push(`${call} lost ${lost.slice(0, 12).join(', ')}`)
    } catch (error) {
      problems.push(`${call}: ${String(error)}`)
    }
  }
  return problems
}

// These ask a coding agent, or need a talk with one. agents.test.ts reads them with scripted agents.
const WITH_AGENTS = new Set(['agent.models', 'agent.read', 'recreate.status'])

describe('the contract and the daemon', () => {
  it('has a case for every read command', () => {
    const reads = allCommands.filter(
      command => command.readOnly && command.runsIn !== 'cli' && !WITH_AGENTS.has(command.name),
    )
    expect([...new Set(READS.map(([name]) => name))].toSorted()).toEqual(reads.map(command => command.name).toSorted())
    const groups = new Set(allCommands.filter(command => command.journaled).map(command => command.group))
    const covered = new Set(EDITS.map(([name]) => findCommand(name)?.group))
    // These have tests of their own: below, in cli.test.ts, match.test.ts and script.test.ts.
    expect([...groups].filter(group => !covered.has(group)).toSorted()).toEqual([
      'character',
      'output',
      'session',
      'snapshot',
    ])
  })

  it('agrees on every read before the edits', async t => {
    if (skip) return t.skip(skip)
    expect(await compareReads()).toEqual([])
  })

  it('agrees on an edit in every group, and the change comes with it', async t => {
    if (skip) return t.skip(skip)
    const problems: Array<string> = []
    for (const [command, input] of EDITS) {
      const call = `${command} ${JSON.stringify(input)}`
      try {
        const before = await raw(command, input)
        const changed = Predicate.hasProperty(before, 'changed') && Array.isArray(before.changed) ? before.changed : []
        if (changed.length > 0) await raw('undo')
        else problems.push(`${call} changed nothing`)
        const result = await invoke(command, input)
        const lost = lostKeys(command, before, result.output)
        if (lost.length > 0) problems.push(`${call} lost ${lost.slice(0, 12).join(', ')}`)
        if (JSON.stringify(result.change?.changed) !== JSON.stringify(changed))
          problems.push(`${call} changed ${result.change?.changed.join()}, and over HTTP ${changed.join()}`)
      } catch (error) {
        problems.push(`${call}: ${String(error)}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('agrees on every read of the edited session', async t => {
    if (skip) return t.skip(skip)
    expect(await compareReads()).toEqual([])
  })
})

describe('a live session', () => {
  it('reports itself and its whole state', async t => {
    if (skip) return t.skip(skip)
    const info = await ask(client => client['Session.Get']({session}))
    const state = await ask(client => client['Session.GetState']({session}), 'binary')
    expect(info).toMatchObject({name: session, status: 'ready'})
    expect(state.revision).toBe(info.revision)
    expect(state.stateHash).toBe(info.stateHash)
    const http = await fetch(`${daemon.url}/v1/sessions/${session}/state`, {
      headers: {authorization: `Bearer ${daemon.token}`},
    })
    expect({state: state.state}).toEqual(await http.json())
  })

  it('refuses to accept the asset terms inside a batch, and leaves the session alone', async t => {
    if (skip) return t.skip(skip)
    const before = await ask(client => client['Session.Get']({session}))
    const error = await ask(client =>
      Effect.flip(
        client['Command.Invoke']({
          command: 'run',
          session,
          input: {commands: [{command: 'setup', input: {acceptTerms: true}}]},
        }),
      ),
    )
    expect(error._tag).toBe('InvalidInput')
    expect(await ask(client => client['Session.Get']({session}))).toMatchObject({stateHash: before.stateHash})
  })

  it('names the failed step of a batch', async t => {
    if (skip) return t.skip(skip)
    const commands = [
      {command: 'pose.set', input: {pose: 't'}},
      {command: 'hair.set', input: {style: 'No_Such_Hair'}},
    ]
    const error = await ask(client =>
      Effect.flip(client['Command.Invoke']({command: 'run', session, input: {commands}})),
    )
    expect(`${error.message} ${'hint' in error ? error.hint : ''}`).toContain('hair.set')
  })

  it('attaches the image of a render only when asked', async t => {
    if (skip) return t.skip(skip)
    const input = {view: 'face', width: 96, height: 128, out: join(dir, 'attached.png')}
    expect((await invoke('render', input)).attachments).toEqual([])
    const {attachments} = await invoke('render', input, {includeImage: true})
    expect(attachments[0]?.image).toMatchObject({format: 'png', width: 96, height: 128})
    expect(
      Buffer.from(attachments[0]?.image.bytes ?? [])
        .subarray(1, 4)
        .toString(),
    ).toBe('PNG')
  })

  it('streams an export it just wrote', async t => {
    if (skip) return t.skip(skip)
    const path = join(dir, 'figure.glb')
    await invoke('export', {format: 'glb', resolution: 512, out: path})
    const parts = await ask(client => Stream.runCollect(client['Files.Read']({path})), 'binary')
    const [header, ...chunks] = parts
    const size = chunks.reduce((sum, part) => sum + (part.type === 'chunk' ? part.bytes.length : 0), 0)
    expect(header).toMatchObject({type: 'header', name: 'figure.glb', mimeType: 'model/gltf-binary', size})
    expect(size).toBeGreaterThan(1024 * 1024)
  })

  it('paints the skin under worn clothes as a full redraw does', async t => {
    if (skip) return t.skip(skip)
    const face = async () => {
      const input = {view: 'face', width: 256, height: 256, out: join(dir, 'skin.png')}
      const {attachments} = await invoke('render', input, {includeImage: true})
      return Buffer.from(attachments[0]?.image.bytes ?? [])
    }
    await invoke('session.reset', {preset: 'asian'})
    await invoke('skin.set', {tone: 7})
    await invoke('skin.set', {finish: 'Freckled'})
    const edited = await face()
    await invoke('undo')
    await invoke('redo')
    expect(edited.equals(await face())).toBe(true)
  })

  it('draws a viewport, and again after an edit, a camera move and an animation', async t => {
    if (skip) return t.skip(skip)
    const viewer = ViewerId.make('test')
    const frame = (view: 'front' | 'back') => ({
      session,
      viewer,
      request: Schema.decodeSync(FrameRequest)({view, width: 96, height: 128}),
    })
    await ask(client =>
      Effect.scoped(
        Effect.gen(function* () {
          const frames = yield* Stream.toQueue(client['Viewport.Open'](frame('front')), {capacity: 'unbounded'})
          const next = Queue.take(frames).pipe(Effect.timeout('60 seconds'))
          const first = yield* next
          expect(Buffer.from(first.image.bytes).subarray(0, 2).toString('hex')).toBe('ffd8')

          const edit = yield* client['Command.Invoke']({command: 'body.set', session, input: {values: {height: 181}}})
          const edited = yield* next
          expect(edited.revision).toBe(edit.change?.revision)

          yield* client['Viewport.Update'](frame('back'))
          const moved = yield* next
          expect(moved.revision).toBe(edited.revision)
          expect(moved.camera.position).not.toEqual(edited.camera.position)

          // The state, and so the revision, stays as it is while a clip plays.
          yield* client['Command.Invoke']({command: 'animation.play', session, input: {clip: 'Idle', time: 1.5}})
          const played = yield* next
          expect(played.revision).toBe(moved.revision)
          yield* client['Command.Invoke']({command: 'animation.stop', session, input: {}})
          yield* next

          // A frame does not wait for new hair to come to rest, so more follow on their own.
          const hair = yield* client['Command.Invoke']({command: 'hair.set', session, input: {style: 'waves'}})
          const early = yield* next
          expect(early.revision).toBe(hair.change?.revision)
          expect((yield* next).revision).toBe(early.revision)
        }),
      ),
    )
  })

  it('is still there, parked, after it is closed', async t => {
    if (skip) return t.skip(skip)
    await invoke('session.close', {name: session})
    expect(await ask(client => client['Session.Get']({session}))).toMatchObject({name: session, status: 'parked'})
  })
})
