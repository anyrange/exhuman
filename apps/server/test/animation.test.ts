// `render.frames` and the clips of an export through the daemon, with a synthetic engine page behind it.
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {SessionName, type InvokeResult} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vite-plus/test'
import {startDaemon, TOKEN, type Daemon} from './support/daemon.ts'
import {withClient} from './support/rpcClient.ts'
import * as StandIn from './support/standIn.ts'

let home = ''
let daemon: Daemon
let shown: {id: string; time: number; playing: boolean} | null = null
const session = SessionName.make('motion')
const played: Record<string, unknown>[] = []
const exported: unknown[] = []

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-motion-'))
  process.env.EXH_HOME = home
  daemon = await startDaemon(
    StandIn.layer({
      page: {async setViewportSize() {}, async evaluate() {}},
      command: (command, input) => {
        if (command === 'pose.params') return {clip: shown}
        if (command === 'catalog.list')
          return {
            clips: [
              {id: 'nod', seconds: 2, source: 'project', loop: false},
              {id: 'walk', seconds: 1, source: 'exhuman', loop: true},
            ],
          }
        if (command.startsWith('animation.')) {
          played.push({command, ...input})
          return command === 'animation.stop' ? {stopped: true} : {clip: input.clip, time: input.time, playing: false}
        }
        return undefined
      },
      exportFile: request => {
        exported.push(request)
        return Buffer.from('not a glb')
      },
    }),
  )
  await invoke('session.open', {name: session, preset: 'asian'})
})
beforeEach(() => {
  shown = null
  played.length = exported.length = 0
})
afterAll(async () => {
  await daemon.stop()
  await rm(home, {recursive: true, force: true})
})

const invoke = async (command: string, input: unknown) => {
  const answer = await withClient({port: daemon.port, headers: {authorization: `Bearer ${TOKEN}`}}, client =>
    Effect.result(client['Command.Invoke']({command, input, session})),
  )
  if (answer._tag === 'Failure') throw answer.failure
  return (answer.success as InvokeResult).output as Record<string, unknown>
}
const failure = (command: string, input: unknown) =>
  invoke(command, input).then(
    () => expect.fail('it worked'),
    (error: {message: string; hint?: string}) => `${error.message} ${error.hint ?? ''}`,
  )

describe('render.frames', () => {
  it('spreads the frames over a clip, first and last included, and leaves the pose as it was', async () => {
    const out = join(home, 'nod.png')
    const sheet = await invoke('render.frames', {clip: 'NOD', count: 5, out})
    expect(sheet).toMatchObject({path: out, clip: 'nod', seconds: 2, times: [0, 0.5, 1, 1.5, 2], width: 5})
    expect(String(await readFile(out))).toBe('sheet')
    expect(played.map(({command, time}) => [command, time])).toEqual([
      ...[0, 0.5, 1, 1.5, 2].map(time => ['animation.play', time]),
      ['animation.stop', undefined],
    ])
  })

  it('leaves the end of a loop out and puts back the clip that was on show', async () => {
    shown = {id: 'nod', time: 0.7, playing: false}
    expect((await invoke('render.frames', {clip: 'walk', count: 4})).times).toEqual([0, 0.25, 0.5, 0.75])
    expect(played.at(-1)).toMatchObject({command: 'animation.play', clip: 'nod', time: 0.7, play: false})
    expect((await invoke('render.frames', {clip: 'walk', count: 3, from: 0.2, to: 0.6})).times).toEqual([0.2, 0.4, 0.6])
  })

  it('names the clips there are, and refuses a stretch outside of the clip', async () => {
    expect(await failure('render.frames', {clip: 'run'})).toMatch(/Unknown clip "run".*nod, walk/)
    expect(await failure('render.frames', {clip: 'nod', from: 2})).toMatch(/2 s long/)
    expect(played).toEqual([])
  })
})

describe('export clips', () => {
  it('passes the clips on, one or several', async () => {
    await invoke('export', {format: 'animation', clip: 'walk'}).catch(() => {})
    await invoke('export', {format: 'animation', clips: ['nod', 'walk']}).catch(() => {})
    await invoke('export', {format: 'animation'}).catch(() => {})
    expect(exported.map(request => (request as {clips?: string[]}).clips)).toEqual([
      ['walk'],
      ['nod', 'walk'],
      undefined,
    ])
  })

  it('refuses clips for a format without motion', async () => {
    expect(await failure('export', {format: 'glb', clip: 'walk'})).toMatch(/"clip"/)
    expect(exported).toEqual([])
  })
})
