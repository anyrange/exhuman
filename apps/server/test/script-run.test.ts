// `run` with a script in the daemon: the session it opens, its one undo step, rollback and its answer.
import {mkdtemp, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach, beforeEach, expect, it, vi} from 'vite-plus/test'
import * as Effect from 'effect/Effect'
import {CommandRunner} from '../src/services/CommandRunner.ts'
import {startServices, type Services} from './support/daemon.ts'
import * as StandIn from './support/standIn.ts'

vi.setConfig({testTimeout: 60_000})

let home = ''
let daemon: Services

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-script-'))
  vi.stubEnv('EXH_HOME', home)
  daemon = await startServices(StandIn.layer())
})
afterEach(async () => {
  await daemon.stop()
  vi.unstubAllEnvs()
  await rm(home, {recursive: true, force: true})
})

const execute = (command: string, input: unknown = {}, session: string | undefined = 'hero') =>
  CommandRunner.use(runner => runner.run({command, input, session, cwd: home}))
const run = (...request: Parameters<typeof execute>) => daemon.run(execute(...request))
const fails = (...request: Parameters<typeof execute>) => daemon.run(Effect.flip(execute(...request)))
const exposure = async () => ((await run('state.get', {path: 'look.exposure'})) as {value: number}).value

it('opens the session, makes one undo step, and tells what changed in words', async () => {
  await writeFile(
    join(home, 'hero.js'),
    `state.set('look.exposure', 0.2)\nstate.set('look.exposure', args.to)\nlog((await state.get('look.exposure')).value)`,
  )
  expect(await run('run', {file: 'hero.js', args: {to: 0.4}, save: 'out/hero.exhuman'})).toEqual({
    session: 'hero',
    opened: true,
    changes: ['state.set path=look.exposure value=0.2', 'state.set path=look.exposure value=0.4'],
    log: ['0.4'],
    files: [{path: join(home, 'out/hero.exhuman'), bytes: 17}],
    revision: 1,
  })
  expect((await stat(join(home, 'out/hero.exhuman'))).size).toBe(17)
  await run('undo')
  expect(await exposure()).toBe(0)
})

it('says that nothing changed when the character is the same afterwards', async () => {
  const script = `state.set('look.exposure', 0.4)`
  await run('run', {script})
  expect(await run('run', {script})).toEqual({session: 'hero', changes: [], revision: 1})
  // Over and over from the preset, too.
  expect(await run('run', {script, fresh: true})).toMatchObject({changes: [], revision: 1})
})

it('puts everything back after an error, in the script or in what follows it', async () => {
  await run('run', {script: `state.set('look.exposure', 0.1)`})
  const wrong = await fails('run', {script: `state.set('look.exposure', 0.4)\nstate.set()`})
  expect(wrong.message).toMatch(/^script:2:\d+ state\.set: /)
  expect(await exposure()).toBe(0.1)
  await writeFile(join(home, 'file'), '')
  await fails('run', {script: `state.set('look.exposure', 0.4)`, save: 'file/hero.exhuman'})
  expect(await exposure()).toBe(0.1)
})

it('refuses what cannot work before it opens a session', async () => {
  expect((await fails('run', {})).message).toMatch(/nothing to run/)
  expect((await fails('run', {script: ' '})).message).toMatch(/empty/)
  expect((await fails('run', {script: 'log(1)', commands: [{command: 'state.get'}]})).message).toMatch(/only one/)
  expect((await fails('run', {script: 'log(1)', views: ['fornt']})).message).toMatch(/unknown view "fornt"/)
  expect((await fails('run', {file: 'none.js'})).message).toMatch(/No file at/)
  // Steps keep asking for a session that is there.
  expect((await fails('run', {commands: [{command: 'state.get'}]}))._tag).toBe('SessionNotFound')
  expect(await run('session.list')).toEqual({sessions: []})
})
