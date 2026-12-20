// Exercise real session persistence and recovery with detached synthetic page states.
import {EventEmitter} from 'node:events'
import {mkdtemp, mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach, beforeEach, expect, it, vi} from 'vite-plus/test'
import type {EngineHost} from '../src/daemon/engine.ts'
import {Manager} from '../src/daemon/manager.ts'
import {digest, indexSchema} from '../src/daemon/parked-journal.ts'
import {Session} from '../src/daemon/session.ts'
import {canonical, Journal, type State} from '../src/journal.ts'

// Inject a failure at the commit point while all the files and other operations stay real.
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return {...fs, rename: vi.fn(fs.rename)}
})

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-journal-'))
  vi.stubEnv('EXH_HOME', home)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(home, {recursive: true, force: true})
})

const meta = {name: 'test', preset: 'synthetic', createdAt: new Date(0).toISOString(), savedPath: '/sample'}
const state = (n: number) => ({name: 'sample', n, array: [2, 1, 0]})
const idOf = (s: State) => digest(canonical(s))
const contents = (s: Session) => readFile(join(s.dir, 'session.json'), 'utf8')
const index = async (s: Session) => indexSchema.parse(JSON.parse(await contents(s)))
async function live(initial: State, journal = new Journal()) {
  let page = initial
  const s = new Session(meta.name, meta, {} as EngineHost, new EventEmitter(), () => {}, journal)
  vi.spyOn(s, 'evaluate').mockImplementation(async (_fn, input) => {
    if (input !== undefined) page = input as State
    return structuredClone(page)
  })
  await s.readState()
  return s
}

it('resumes legacy inline history, redo and snapshots, then parks them in the new format', async () => {
  const journal = new Journal()
  journal.record('set', {n: 1}, state(0), state(1), {client: 'web', coalesce: 'drag'})
  journal.record('set', {n: 2}, state(1), state(2))
  journal.snapshot('two', state(2), 'keep')
  journal.takeUndo()
  const dir = join(home, 'sessions', meta.name)
  await mkdir(dir, {recursive: true})
  const legacy = JSON.stringify({meta, state: state(1), journal})
  await writeFile(join(dir, 'session.json'), legacy)
  const stored = await Session.load(meta.name)
  if (!stored?.state) throw new Error('Missing legacy session')
  const s = await live(stored.state, stored.journal)
  const info = await Session.parked(meta.name)
  expect(info).toMatchObject({
    revision: 3,
    undo: 1,
    redo: 1,
    snapshots: ['two'],
    characterName: 'sample',
    savedPath: '/sample',
  })
  expect(await contents(s)).toBe(legacy)
  await s.persist()
  const disk = await index(s)
  expect(disk.journal.undo[0]?.after).toBe(disk.state)
  expect(disk.journal.redo[0]?.before).toBe(disk.state)
  expect(disk.journal.redo[0]?.after).toBe(disk.journal.snapshots[0]?.state)
  expect(await readdir(join(dir, 'objects'))).toHaveLength(5)
  expect(await Session.parked(meta.name)).toEqual(info)
  const resumed = await Session.load(meta.name)
  expect(resumed?.meta).toEqual(meta)
  expect(resumed?.state).toEqual(stored.state)
  expect(resumed?.journal.toJSON()).toEqual(journal.toJSON())
  if (!resumed?.state) throw new Error('Missing migrated session')
  const reopened = await live(resumed.state, resumed.journal)
  await reopened.redo()
  expect((await Session.load(meta.name))?.state).toEqual(state(2))
  await reopened.undo(2)
  expect((await Session.load(meta.name))?.state).toEqual(state(0))
})

it('collects only unreachable objects and preserves snapshots across eviction, coalescing and branching', async () => {
  const s = await live(state(0), new Journal(1))
  const edit = async (from: number, to: number, coalesce?: string) => {
    s.journal.record('set', {to}, state(from), state(to), {coalesce})
    await s.restoreState(state(to))
    await s.persist()
  }
  const blob = (i: number) => join(s.dir, 'objects', idOf(state(i)))
  await edit(0, 1, 'drag')
  const first = await stat(blob(0), {bigint: true})
  s.journal.snapshot('one', state(1))
  await edit(1, 2, 'drag')
  expect((await Session.load(meta.name))?.journal.undo).toMatchObject([
    {before: state(0), after: state(2), input: {to: 2}},
  ])
  expect((await stat(blob(0), {bigint: true})).mtimeNs).toBe(first.mtimeNs)
  await edit(2, 3)
  await expect(stat(blob(0))).rejects.toMatchObject({code: 'ENOENT'})
  await s.undo()
  await edit(2, 4)
  await expect(stat(blob(3))).rejects.toMatchObject({code: 'ENOENT'})
  expect((await Session.load(meta.name))?.journal.snapshots.get('one')?.state).toEqual(state(1))
  s.journal.snapshots.delete('one')
  await s.persist()
  await expect(stat(blob(1))).rejects.toMatchObject({code: 'ENOENT'})
  const foreign = join(s.dir, 'objects', 'unrelated')
  await writeFile(foreign, 'keep')
  for (let i = 0; i < 19; i++) await writeFile(join(s.dir, 'objects', digest(String(i))), 'orphan')
  const names = () => readdir(join(s.dir, 'objects'))
  const count = (await names()).length
  await s.persist()
  expect(await names()).toHaveLength(count - 16)
  await s.persist()
  expect(await names()).toHaveLength(count - 19)
  expect(await readFile(foreign, 'utf8')).toBe('keep')
})

it('keeps a failed migration readable and retries after an interrupted object write', async () => {
  const s = await live(state(1))
  s.journal.record('set', {}, state(0), state(1))
  const obstacle = join(s.dir, 'objects', idOf(state(0)))
  await mkdir(obstacle, {recursive: true})
  const legacy = JSON.stringify({meta, state: s.state, journal: s.journal})
  await writeFile(join(s.dir, 'session.json'), legacy)
  await expect(s.persist()).rejects.toThrow()
  expect(await contents(s)).toBe(legacy)
  expect((await Session.load(meta.name))?.journal.toJSON()).toEqual(s.journal.toJSON())
  await rm(obstacle, {recursive: true})
  await s.persist()
  expect((await index(s)).version).toBe(2)
  expect((await Session.load(meta.name))?.state).toEqual(state(1))
})

it('retains the previous index and its objects when the final rename fails', async () => {
  const s = await live(state(0))
  await s.persist()
  const previous = await contents(s)
  await s.restoreState(state(1))
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  const failure = vi.mocked(rename).mockImplementation(async (src, dest) => {
    if (dest === join(s.dir, 'session.json')) throw new Error('failed to publish index')
    return fs.rename(src, dest)
  })
  try {
    await expect(s.persist()).rejects.toThrow('failed to publish index')
    expect(await contents(s)).toBe(previous)
    expect((await Session.load(meta.name))?.state).toEqual(state(0))
  } finally {
    failure.mockImplementation(fs.rename)
  }
  await s.persist()
  expect((await Session.load(meta.name))?.state).toEqual(state(1))
  expect(await readdir(join(s.dir, 'objects'))).toEqual([idOf(state(1))])
})

it('rejects a damaged parked session on reopen without replacing it', async () => {
  const s = await live(state(1))
  await s.persist()
  const bytes = await contents(s)
  const obj = join(s.dir, 'objects', idOf(state(1)))
  await writeFile(obj, canonical(state(0)))
  const manager = new Manager(() => {})
  expect(await manager.info(meta.name)).toMatchObject({status: 'parked', characterName: 'sample'})
  await expect(manager.open(meta.name)).rejects.toThrow(/integrity/)
  await rm(obj)
  await expect(manager.open(meta.name)).rejects.toMatchObject({code: 'ENOENT'})
  expect(await contents(s)).toBe(bytes)
  const invalid = JSON.parse(bytes)
  invalid.state = '../foreign'
  await writeFile(join(s.dir, 'session.json'), JSON.stringify(invalid))
  await expect(Session.load(meta.name)).rejects.toThrow()
  invalid.version = 999
  invalid.state = null
  await writeFile(join(s.dir, 'session.json'), JSON.stringify(invalid))
  await expect(Session.load(meta.name)).rejects.toThrow()
})

it('serializes reads, replacement and forget and leaves other directories alone', async () => {
  const a = await live(state(1))
  const b = await live(state(2))
  await a.persist()
  const [old, , next, , forgotten] = await Promise.all([
    Session.load(meta.name),
    b.persist(),
    Session.load(meta.name),
    Session.forget(meta.name),
    Session.load(meta.name),
  ])
  expect(old?.state).toEqual(state(1))
  expect(next?.state).toEqual(state(2))
  expect(forgotten).toBeNull()
  await expect(stat(a.dir)).rejects.toMatchObject({code: 'ENOENT'})
  await mkdir(a.dir, {recursive: true})
  const outside = join(home, 'outside')
  await mkdir(outside)
  const file = join(outside, idOf(state(1)))
  await writeFile(file, 'keep')
  await symlink(outside, join(a.dir, 'objects'))
  await expect(a.persist()).rejects.toThrow()
  await Session.forget(meta.name)
  expect(await readFile(file, 'utf8')).toBe('keep')
})
