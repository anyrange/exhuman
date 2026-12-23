// `qa`, the rulers and `render.diff` on the real character. Synthetic meshes cover the limits of each check
// (packages/engine/test/host/qa.test.mjs); this holds them against the built-in one, which has no faults.
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, expect, test} from 'vite-plus/test'
import {runRemote} from '../../src/client.ts'
import {missingRequirement} from '../support/live.ts'

const session = 'qa'
let skip: string | false = false
let dir = ''
const exh = async (command: string, input: unknown = {}) => (await runRemote(command, input, {session})) as any

beforeAll(async () => {
  skip = await missingRequirement()
  if (skip) return
  dir = await mkdtemp(join(tmpdir(), 'exh-qa-'))
  await exh('session.open', {name: session, preset: 'asian', replace: true})
}, 600_000)

afterAll(async () => {
  if (dir) await rm(dir, {recursive: true, force: true})
})

test('a built-in character has no faults, and a fault comes with the call that repairs it', async t => {
  if (skip) return t.skip(skip)
  expect(await exh('qa', {minSeverity: 'warning'})).toEqual({ok: true, findings: []})

  await exh('pose.set', {pose: 'contrapposto'})
  await exh('pose.joint', {joint: 'upperarm_r', rotation: [0, 12, 0]})
  const {ok, findings} = await exh('qa', {only: ['hand-in-body']})
  expect(ok).toBe(false)
  expect(findings[0]).toMatchObject({code: 'hand-in-body', where: 'right hand'})
  const [, joint, rotation] = /^exh pose\.joint (\w+) --rotation ([-\d,]+)$/.exec(findings[0].fix)!
  await exh('pose.joint', {joint, rotation: rotation!.split(',').map(Number)})
  expect(await exh('qa', {only: ['hand-in-body']})).toEqual({ok: true, findings: []})
})

test('rulers change the picture and are refused where no scale holds', async t => {
  if (skip) return t.skip(skip)
  const small = {width: 192, height: 256}
  const [plain, ruled] = [join(dir, 'plain.png'), join(dir, 'ruled.png')]
  await exh('render', {...small, out: plain})
  await exh('render', {...small, rulers: true, out: ruled})
  expect((await readFile(plain)).equals(await readFile(ruled))).toBe(false)
  await expect(exh('render', {...small, view: 'top', rulers: true})).rejects.toThrow(/level view/)
})

test('render.diff names what changed and leaves the session as it was', async t => {
  if (skip) return t.skip(skip)
  await exh('snapshot.create', {name: 'before'})
  await exh('hair.set', {style: 'bob'})
  const before = await exh('session.info')
  const same = await exh('render.diff', {a: String(before.revision), width: 192, height: 256})
  expect(same).toMatchObject({changedPercent: 0, areas: [], diff: []})
  const {areas, diff} = await exh('render.diff', {a: 'before', width: 192, height: 256, out: join(dir, 'diff.png')})
  expect(areas[0].area).toBe('hair')
  expect(diff.map(({path}: {path: string}) => path)).toContain('look.hair')
  await expect(exh('render.diff', {a: 'no-such'})).rejects.toThrow(/No snapshot/)
  const {stateHash, revision, undo} = await exh('session.info')
  expect({stateHash, revision, undo}).toEqual({
    stateHash: before.stateHash,
    revision: before.revision,
    undo: before.undo,
  })
})
