// The agents inside exhuman, with scripted ones in place of Claude Code and Codex: nothing real runs.
import {existsSync} from 'node:fs'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {scripted, type Turn} from '@anyrange/nest/testing'
import type {AgentTalk, DaemonEvent, Recreation, Ruling, Study} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test'
import {Files} from '../src/services/Files.ts'
import {Agents, type Conversation, type Started} from '../src/agents/Agents.ts'
import {MAX_PICTURE_BYTES, pictureType} from '../src/agents/pictures.ts'
import {CommandRunner, type RunRequest} from '../src/services/CommandRunner.ts'
import {EventHub} from '../src/services/EventHub.ts'
import {startServices, type Services} from './support/daemon.ts'
import * as StandIn from './support/standIn.ts'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const STUDY: Study = {
  adult: true,
  summary: 'A synthetic person',
  figures: [
    {picture: 1, view: 'face'},
    {picture: 1, view: 'front', area: [0, 0, 0.5, 1]},
  ],
  figure: 'tall',
  face: 'long',
  hair: 'short',
  outfit: 'a coat',
  unknown: '',
}
const ruled = (score: number): Ruling => ({
  score,
  verdict: `Worth ${score}.`,
  faults: score >= 8 ? [] : [{what: 'the jaw is wide', change: 'narrow it'}],
})

let home = ''
let picture = ''
let daemon: Services
let play: (turn: Turn) => Promise<string | {text: string; output?: unknown}>
let scores: Array<number>

const isMaker = (turn: Turn) => turn.instructions.includes('character artist')
const isStudent = (turn: Turn) => turn.instructions.includes('You study reference pictures')
const text = (outcome: unknown) => JSON.stringify(outcome)

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-agents-'))
  picture = join(home, 'portrait.png')
  await writeFile(picture, PNG)
  vi.stubEnv('EXH_HOME', home)
  scores = []
  play = async turn => {
    if (isMaker(turn)) return 'Done.'
    await turn.callTool('submit_result', isStudent(turn) ? STUDY : ruled(scores.shift() ?? 9))
    return 'Judged.'
  }
  daemon = await start()
})
afterEach(async () => {
  await daemon.stop()
  vi.unstubAllEnvs()
  await rm(home, {recursive: true, force: true})
})

const start = () =>
  startServices(StandIn.layer({page: {async setViewportSize() {}, async evaluate() {}}}), {
    claude: false,
    codex: false,
    pi: false,
    actor: scripted(turn => play(turn), {
      label: 'Actor',
      discovery: {
        installed: true,
        auth: 'signed_in',
        models: [{id: 'one', label: 'One', options: []}],
        defaultModel: 'one',
      } as never,
    }).harness,
  })
const execute = (request: RunRequest) => CommandRunner.use(runner => runner.run({session: 'hero', ...request}))
const run = <A = unknown>(command: string, input: unknown = {}) => daemon.run(execute({command, input})) as Promise<A>
const fails = (command: string, input: unknown = {}) => daemon.run(Effect.flip(execute({command, input})))
const finished = async (thread: string) => run<Conversation>('agent.read', {thread, wait: true})

describe('a conversation', () => {
  it('edits the character of its session, as an agent, and says what it did', async () => {
    let answer: unknown
    play = async turn => {
      answer = await turn.callTool('exh_call', {
        command: 'state.set',
        input: {path: 'look.exposure', value: 0.4},
        session: 'somebody-else',
      })
      return 'It is brighter.'
    }
    const {thread, session} = await run<Started>('agent.send', {text: 'Brighter, please'})
    expect(session).toBe('hero')
    expect(await finished(thread)).toMatchObject({
      kind: 'chat',
      title: 'Brighter, please',
      running: false,
      messages: [
        {by: 'person', text: 'Brighter, please'},
        {by: 'agent', text: 'It is brighter.'},
      ],
    })
    expect(text(answer)).toContain('look.exposure')
    expect(await run('state.get', {path: 'look.exposure'})).toMatchObject({value: 0.4})
    expect(await run('history')).toMatchObject({undo: [{client: 'agent.artist'}]})
    expect(await run('agent.list')).toMatchObject({talks: [{thread}]})
  })

  it('has no way to other characters, to setup or to files of the person', async () => {
    const answers: Array<unknown> = []
    const outside = join(home, 'outside.png')
    play = async turn => {
      for (const [command, input] of [
        ['daemon.stop', {}],
        ['session.open', {name: 'other'}],
        ['agent.send', {text: 'hello'}],
        ['recreate', {pictures: [picture]}],
        ['setup', {'accept-epic-terms': true}],
        ['render', {view: 'face', out: outside}],
        ['session.save', {path: '../../../escaped.exhuman'}],
        ['render', {view: 'face', out: 'mine.png'}],
      ] as const)
        answers.push(await turn.callTool('exh_call', {command, input}))
      const tools = (await turn.tools()).map(({name}) => name)
      expect(tools).toEqual(expect.arrayContaining(['exh_run', 'exh_call', 'exh_guide']))
      expect(tools).not.toContain('exh_status')
      return 'Tried.'
    }
    const {thread} = await run<Started>('agent.send', {text: 'Try'})
    expect(await finished(thread)).toMatchObject({messages: [{}, {text: 'Tried.'}]})
    for (const refused of answers.slice(0, 5)) expect(text(refused)).toContain('for the person at the computer')
    for (const refused of answers.slice(5, 7)) expect(text(refused)).toContain('do not write to')
    expect(existsSync(outside)).toBe(false)
    expect(existsSync(join(home, 'agents', 'files', 'hero', 'mine.png'))).toBe(true)
  })

  it('takes a message while the agent works, and goes on in the same thread after', async () => {
    let begun = () => {}
    const working = new Promise<void>(resolve => (begun = resolve))
    play = async turn => {
      if (turn.index > 0) return `Heard ${turn.history.length} before.`
      begun()
      return `Then ${(await turn.steered()).text}`
    }
    const {thread} = await run<Started>('agent.send', {text: 'First'})
    await working
    await run('agent.send', {text: 'also this', thread})
    expect((await finished(thread)).messages.at(-1)?.text).toBe('Then also this')
    expect(await run('agent.send', {text: 'More', thread})).toMatchObject({thread})
    expect((await finished(thread)).messages).toHaveLength(4)
  })

  it('stops, and is forgotten', async () => {
    play = turn =>
      new Promise((_resolve, reject) => turn.signal.addEventListener('abort', () => reject(new Error('x'))))
    const {thread} = await run<Started>('agent.send', {text: 'Take your time'})
    await vi.waitFor(async () => expect(await run('agent.list')).toMatchObject({talks: [{running: true}]}))
    expect(await run('agent.stop', {thread})).toEqual({stopped: true})
    expect(await finished(thread)).toMatchObject({running: false})
    expect(await run('agent.stop', {thread})).toEqual({stopped: false})
    await run('agent.forget', {thread})
    expect(await run('agent.list')).toEqual({talks: []})
    expect(await fails('agent.read', {thread})).toMatchObject({_tag: 'NotFound', resource: 'agentThread'})
  })

  it('says which agents there are, and keeps no store before the first word', async () => {
    expect(await run('agent.list')).toEqual({talks: []})
    expect(existsSync(join(home, 'agents'))).toBe(false)
    expect(await run('agent.models')).toMatchObject({
      model: 'actor/one',
      harnesses: [{id: 'actor', name: 'Actor', ready: true}],
    })
    expect(await fails('agent.send', {text: 'Hi', model: 'nobody/none'})).toMatchObject({_tag: 'InvalidInput'})
  })

  it('takes pictures only', async () => {
    const note = join(home, 'note.png')
    await writeFile(note, 'not a picture')
    expect(await fails('agent.send', {text: 'Look', pictures: [note]})).toMatchObject({_tag: 'InvalidInput'})
    await writeFile(note, Buffer.concat([PNG, Buffer.alloc(MAX_PICTURE_BYTES)]))
    expect(await fails('agent.send', {text: 'Look', pictures: [note]})).toMatchObject({
      message: expect.stringContaining('up to 3.5 MB'),
    })
    expect(pictureType(Buffer.from('RIFF1234WEBPVP8 '))).toBe('webp')
  })
})

describe('a recreation', () => {
  const recreated = async (input: object = {}) => {
    const {thread} = await run<Started>('recreate', {pictures: [picture], ...input})
    return thread
  }
  const status = () => run<Recreation>('recreate.status')

  it('makes each part, sends it back while it is not alike, and keeps the best attempt', async () => {
    scores = [9, 4, 6, 5, 9, 9, 9]
    let made = 0
    const briefs: Array<string> = []
    const maker = play
    play = async turn => {
      if (!isMaker(turn)) return maker(turn)
      briefs.push(turn.prompt)
      await turn.callTool('exh_call', {command: 'state.set', input: {path: 'look.exposure', value: ++made / 10}})
      return 'Made.'
    }
    const thread = await recreated()
    await finished(thread)
    const done = await status()
    expect(done).toMatchObject({thread, state: 'done', study: {summary: 'A synthetic person'}})
    expect(
      done.stages.map(({id, state, kept, attempts}) => [id, state, kept, attempts.map(a => a.ruling?.score)]),
    ).toEqual([
      ['figure', 'done', 1, [9]],
      ['face', 'done', 2, [4, 6, 5]],
      ['hair', 'done', 1, [9]],
      ['outfit', 'done', 1, [9]],
      ['finish', 'done', 1, [9]],
    ])
    // The one person who makes it remembers all of it, and hears what the critic said.
    expect(briefs[0]).toContain('A synthetic person')
    expect(briefs[2]).toContain('the jaw is wide -> narrow it')
    expect(
      new Set(done.stages.flatMap(({attempts}) => attempts.flatMap(({pictures}) => pictures))).size,
    ).toBeGreaterThan(5)
    expect(await readFile(done.project!, 'utf8')).toBe('synthetic project')
    expect(existsSync(done.sheet!)).toBe(true)
    expect((await run<{talks: AgentTalk[]}>('agent.list')).talks).toHaveLength(1)
    expect((await finished(thread)).messages).toHaveLength(14)
  })

  it('goes back to the best attempt, not to the last', async () => {
    scores = [9, 7, 3, 2]
    let exposure = 0
    const others = play
    play = async turn => {
      if (!isMaker(turn)) return others(turn)
      if (turn.prompt.includes('Now make the hair')) throw new Error('enough')
      await turn.callTool('exh_call', {command: 'state.set', input: {path: 'look.exposure', value: (exposure += 0.1)}})
      return 'Made.'
    }
    await finished(await recreated())
    expect(await status()).toMatchObject({state: 'failed', stages: [{}, {kept: 1}, {state: 'stopped'}, {}, {}]})
    // The first attempt at the face was the second edit.
    expect(await run('state.get', {path: 'look.exposure'})).toMatchObject({value: 0.2})
  })

  it('waits for the person when asked to, also over a restart of the daemon', async () => {
    const thread = await recreated({ask: true})
    await finished(thread)
    expect(await status()).toMatchObject({state: 'asking', question: {stage: 'figure'}})
    expect(await run('agent.list')).toMatchObject({talks: [{running: false, waiting: true}]})
    expect(await fails('recreate', {pictures: [picture]})).toMatchObject({_tag: 'InvalidInput'})

    await daemon.stop()
    daemon = await start()
    await run('recreate.answer', {change: 'taller'})
    await finished(thread)
    expect(await status()).toMatchObject({state: 'asking', stages: [{attempts: [{}, {number: 2}]}, {}, {}, {}, {}]})
    for (const _ of ['figure', 'face', 'hair', 'outfit', 'finish']) {
      expect(await run('recreate.answer')).toEqual({approved: true})
      await finished(thread)
    }
    expect(await status()).toMatchObject({state: 'done'})
    expect(await fails('recreate.answer')).toMatchObject({message: 'Nothing waits for an answer.'})
  })

  it('tells what it was asked for and shows its pictures, also to a new page after a restart', async () => {
    await finished(await recreated({notes: 'no glasses', height: 172}))
    await daemon.stop()
    daemon = await start()
    const {input} = await status()
    expect(input).toMatchObject({notes: 'no glasses', height: 172, rounds: 3, ask: false, model: 'actor/one'})
    const [header] = await daemon.run(Files.use(files => Stream.runCollect(files.read(input!.pictures[0]!))))
    expect(header).toMatchObject({type: 'header', mimeType: 'image/png', size: PNG.length})
    expect(await daemon.run(Effect.flip(Files.use(files => Stream.runCollect(files.read(picture)))))).toMatchObject({
      _tag: 'NotFound',
    })
  })

  it('is at work again while its maker answers what is said afterwards', async () => {
    const thread = await recreated()
    await finished(thread)
    const talks = () => run<{talks: AgentTalk[]}>('agent.list')
    expect(await talks()).toMatchObject({talks: [{thread, running: false}]})
    play = turn =>
      new Promise((_resolve, reject) => turn.signal.addEventListener('abort', () => reject(new Error('x'))))
    await run('agent.send', {thread, text: 'Longer hair'})
    await vi.waitFor(async () => expect(await talks()).toMatchObject({talks: [{thread, running: true}]}))
    expect(await run('agent.stop', {thread})).toEqual({stopped: true})
    await vi.waitFor(async () => expect(await talks()).toMatchObject({talks: [{thread, running: false}]}))
  })

  it('makes adults only', async () => {
    const others = play
    play = async turn => {
      if (!isStudent(turn)) return others(turn)
      await turn.callTool('submit_result', {...STUDY, adult: false})
      return 'Studied.'
    }
    await finished(await recreated())
    expect(await status()).toMatchObject({state: 'failed', problem: expect.stringContaining('adults only')})
  })
})

it('streams a conversation and announces it, without the bytes of the pictures', async () => {
  const heard: Array<DaemonEvent['type']> = []
  await daemon.run(
    Effect.scoped(
      Effect.gen(function* () {
        const hub = yield* EventHub
        yield* hub.listen(event => heard.push(event.type))
        play = async turn => {
          await turn.callTool('exh_call', {command: 'render', input: {view: 'face'}})
          return 'Rendered.'
        }
        const agents = yield* Agents
        const {thread} = yield* agents.send({session: 'hero', text: 'Render', pictures: []})
        const seen = yield* agents.watch(thread).pipe(
          Stream.takeUntil(part => part.type === 'event' && part.event.event.type === 'run.succeeded'),
          Stream.runCollect,
        )
        expect(seen[0]).toMatchObject({timeline: {thread}})
        expect(JSON.stringify(seen)).not.toContain(Buffer.from('still').toString('base64'))
        yield* agents.read(thread, true)
      }),
    ),
  )
  expect(heard).toContain('agents.changed')
})
