// `export game` through the daemon, with a synthetic engine page behind it.
import {mkdtemp, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {SessionName, type CommandOutput, type GameExportRequest, type InvokeResult} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {startDaemon, TOKEN, type Daemon} from './support/daemon.ts'
import {gameGlb} from './support/gameGlb.ts'
import {withClient} from './support/rpcClient.ts'
import * as StandIn from './support/standIn.ts'

let home = ''
let daemon: Daemon
const session = SessionName.make('game')
const requests: GameExportRequest[] = []
const FULL = 1000

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-game-'))
  process.env.EXH_HOME = home
  daemon = await startDaemon(
    StandIn.layer({
      exportGame: request => {
        requests.push(request)
        return Stream.fromIterable(
          request.lods.map(target => ({
            name: 'hero-game',
            triangles: FULL,
            notices: ['synthetic notice'],
            target,
            error: target === 1 ? 0 : 0.01,
            // The last level cannot get below 200 triangles.
            bytes: gameGlb({triangles: Math.max(200, target > 1 ? target : target * FULL)}),
          })),
        )
      },
    }),
  )
  await invoke('session.open', {name: session, preset: 'asian'})
})

afterAll(async () => {
  await daemon.stop()
  await rm(home, {recursive: true, force: true})
})

const invoke = (command: string, input: unknown) =>
  withClient({port: daemon.port, headers: {authorization: `Bearer ${TOKEN}`}}, client =>
    Effect.result(client['Command.Invoke']({command, input, session})),
  )
const exportGame = async (input: object) => {
  const answer = await invoke('export', {format: 'game', bones: 'godot', resolution: 512, ...input})
  if (answer._tag === 'Failure') throw answer.failure
  const result = answer.success as InvokeResult
  expect(result.outputMismatch).toBeUndefined()
  return result.output as CommandOutput<'export'>
}

describe('export game', () => {
  it('writes one file per level and reports on each', async () => {
    const out = join(home, 'levels', 'hero.glb')
    const {path, game, notices} = await exportGame({out, lod: [1, 0.5, 0.1]})
    expect((await readdir(join(home, 'levels'))).sort()).toEqual(['hero_LOD0.glb', 'hero_LOD1.glb', 'hero_LOD2.glb'])
    expect(path).toBe(join(home, 'levels', 'hero_LOD0.glb'))
    expect(notices).toContain('synthetic notice')
    expect(game?.lods.map(({level, triangles, bones}) => [level, triangles, bones])).toEqual([
      [0, 1000, 52],
      [1, 500, 52],
      [2, 200, 52],
    ])
    expect(game?.valid).toBe(true)
    expect(game?.problems.map(({level, code}) => [level, code])).toEqual([
      [1, 'lod_coarse'],
      [2, 'lod_target'],
      [2, 'lod_coarse'],
    ])
  })

  it('keeps the file name for a single level, and says when a file is wrong', async () => {
    const out = join(home, 'single', 'hero.glb')
    const {path, game} = await exportGame({out, twistBones: true})
    expect(path).toBe(out)
    expect(requests.at(-1)).toEqual({
      resolution: 512,
      bones: 'godot',
      twistBones: true,
      expressions: true,
      fullBody: false,
      hair: 'layered',
      faceHair: 'cards',
      textures: 'jpeg',
      lods: [1],
    })
    expect(game?.valid).toBe(false)
    expect(game?.problems.map(({code}) => code)).toEqual(['bone_count'])
  })

  it('passes on what the file should keep', async () => {
    await exportGame({out: join(home, 'keep', 'hero.glb'), fullBody: true, hair: 'mask', textures: 'png'})
    expect(requests.at(-1)).toMatchObject({fullBody: true, hair: 'mask', textures: 'png'})
    const answer = await invoke('export', {format: 'glb', fullBody: true})
    expect(answer._tag === 'Failure' && answer.failure.message).toMatch(/"fullBody" only applies to a game export/)
  })

  it('leaves out every picture when textures are none', async () => {
    await exportGame({out: join(home, 'bare', 'hero.glb'), textures: 'none'})
    expect(requests.at(-1)).toMatchObject({textures: 'none', hair: 'shell', faceHair: 'solid'})
    await exportGame({out: join(home, 'bald', 'hero.glb'), textures: 'none', hair: 'none', faceHair: 'none'})
    expect(requests.at(-1)).toMatchObject({hair: 'none', faceHair: 'none'})
    const answer = await invoke('export', {format: 'game', textures: 'none', hair: 'layered'})
    expect(answer._tag === 'Failure' && answer.failure.message).toMatch(/this export has none/)
  })

  it('takes full detail followed by triangle budgets', async () => {
    const {game} = await exportGame({out: join(home, 'budgets', 'hero.glb'), lod: [1, 600, 300]})
    expect(game?.lods.map(({triangles}) => triangles)).toEqual([1000, 600, 300])
  })

  it('refuses unclear levels, and game options on other formats', async () => {
    for (const lod of [
      [],
      [0.5, 1],
      [1, 0.5, 0.5],
      [50_000, 0.5],
      [1, 50_000, 0.5],
      [1, 1],
      [0],
      [1500.5],
      [1, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1],
    ]) {
      const answer = await invoke('export', {format: 'game', lod})
      expect([lod, answer._tag === 'Failure' && answer.failure._tag]).toEqual([lod, 'InvalidInput'])
    }
    const answer = await invoke('export', {format: 'glb', bones: 'godot'})
    expect(answer._tag === 'Failure' && answer.failure.message).toMatch(/"bones" only applies to a game export/)
  })
})
