// Exercise real session persistence and recovery with detached synthetic page states.
import {mkdtemp, mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import {afterEach, beforeEach, expect, it, vi} from 'vite-plus/test'
import {canonical, Journal, type State} from '../src/journal.ts'
import {digest, parseIndex} from '../src/parked-journal.ts'
import {Sessions} from '../src/services/Sessions.ts'
import {sessionDir, SessionStore, SessionStoreError} from '../src/services/SessionStore.ts'
import {startServices, type Services} from './support/daemon.ts'
import * as StandIn from './support/standIn.ts'

// Inject a failure at the commit point while all the files and other operations stay real.
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return {...fs, rename: vi.fn(fs.rename)}
})

let home: string
let daemon: Services
let document: State = {}
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-journal-'))
  vi.stubEnv('EXH_HOME', home)
  daemon = await startServices(StandIn.layer({document: () => document}))
})
afterEach(async () => {
  await daemon.stop()
  vi.unstubAllEnvs()
  await rm(home, {recursive: true, force: true})
})

const meta = {name: 'test', preset: 'synthetic', createdAt: new Date(0).toISOString(), savedPath: '/sample'}
const state = (n: number) => ({name: 'sample', n, array: [2, 1, 0]})
const idOf = (s: State) => digest(canonical(s))
const contents = (s: Live) => readFile(join(s.dir, 'session.json'), 'utf8')
const index = async (s: Live) => parseIndex(JSON.parse(await contents(s)))
/** A stored failure is about its cause: the disk, or what is on it. */
const run = <A>(effect: Effect.Effect<A, unknown>) =>
  daemon.run(effect.pipe(Effect.mapError(error => (error instanceof SessionStoreError ? error.cause : error))))
const store = () => Context.get(daemon.context, SessionStore)
const sessions = () => Context.get(daemon.context, Sessions)
const load = (name: string, ids?: WeakMap<object, string>) => run(store().load(name, ids))
const parked = (name: string) => run(store().summary(name))
const forget = (name: string) => run(store().forget(name))

/** An open session on a synthetic page that starts with `initial`. */
async function live(
  initial: State,
  journal = new Journal(),
  name = meta.name,
  objectIds = new WeakMap<object, string>(),
) {
  document = initial
  const s = daemon.session({meta: {...meta, name}, journal, objectIds})
  await run(s.openPage(meta.preset))
  return {
    dir: sessionDir(name),
    journal,
    state: s.state,
    persist: () => run(s.persist),
    restoreState: (next: State) => run(s.restoreState(next)),
    undo: (steps = 1) => run(s.travel('undo', steps, undefined)),
    redo: (steps = 1) => run(s.travel('redo', steps, undefined)),
    close: () => run(s.close),
  }
}
type Live = Awaited<ReturnType<typeof live>>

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
  const stored = await load(meta.name)
  if (!stored?.state) throw new Error('Missing legacy session')
  const s = await live(stored.state, stored.journal)
  const info = await parked(meta.name)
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
  expect(await parked(meta.name)).toEqual(info)
  const resumed = await load(meta.name)
  expect(resumed?.meta).toEqual(meta)
  expect(resumed?.state).toEqual(stored.state)
  expect(resumed?.journal.toJSON()).toEqual(journal.toJSON())
  if (!resumed?.state) throw new Error('Missing migrated session')
  const reopened = await live(resumed.state, resumed.journal)
  await reopened.redo()
  expect((await load(meta.name))?.state).toEqual(state(2))
  await reopened.undo(2)
  expect((await load(meta.name))?.state).toEqual(state(0))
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
  expect((await load(meta.name))?.journal.undo).toMatchObject([{before: state(0), after: state(2), input: {to: 2}}])
  expect((await stat(blob(0), {bigint: true})).mtimeNs).toBe(first.mtimeNs)
  await edit(2, 3)
  await expect(stat(blob(0))).rejects.toMatchObject({code: 'ENOENT'})
  await s.undo()
  await edit(2, 4)
  await expect(stat(blob(3))).rejects.toMatchObject({code: 'ENOENT'})
  expect((await load(meta.name))?.journal.snapshots.get('one')?.state).toEqual(state(1))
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
  const legacy = JSON.stringify({meta, state: s.state(), journal: s.journal})
  await writeFile(join(s.dir, 'session.json'), legacy)
  await expect(s.persist()).rejects.toThrow()
  expect(await contents(s)).toBe(legacy)
  expect((await load(meta.name))?.journal.toJSON()).toEqual(s.journal.toJSON())
  await rm(obstacle, {recursive: true})
  await s.persist()
  expect((await index(s)).version).toBe(2)
  expect((await load(meta.name))?.state).toEqual(state(1))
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
    await expect(stat(join(s.dir, '.journal-pending'))).rejects.toMatchObject({code: 'ENOENT'})
    expect((await load(meta.name))?.state).toEqual(state(0))
  } finally {
    failure.mockImplementation(fs.rename)
  }
  // A leftover staging file from a hard crash is cleared and reused on the next save.
  await writeFile(join(s.dir, '.journal-pending'), 'partial-crash-bytes')
  await s.persist()
  await expect(stat(join(s.dir, '.journal-pending'))).rejects.toMatchObject({code: 'ENOENT'})
  expect((await load(meta.name))?.state).toEqual(state(1))
  expect(await readdir(join(s.dir, 'objects'))).toEqual([idOf(state(1))])
})

it('retains the previous v2 index and cleans up staging when an object rename fails', async () => {
  const s = await live(state(0))
  await s.persist()
  const previous = await contents(s)
  await s.restoreState(state(1))
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  const targetObject = join(s.dir, 'objects', idOf(state(1)))
  const failure = vi.mocked(rename).mockImplementation(async (src, dest) => {
    if (dest === targetObject) throw new Error('failed to publish object')
    return fs.rename(src, dest)
  })
  try {
    await expect(s.persist()).rejects.toThrow('failed to publish object')
    expect(await contents(s)).toBe(previous)
    await expect(stat(join(s.dir, '.journal-pending'))).rejects.toMatchObject({code: 'ENOENT'})
    await expect(stat(targetObject)).rejects.toMatchObject({code: 'ENOENT'})
    expect((await load(meta.name))?.state).toEqual(state(0))
  } finally {
    failure.mockImplementation(fs.rename)
  }
  await s.persist()
  expect((await load(meta.name))?.state).toEqual(state(1))
  expect(await readdir(join(s.dir, 'objects'))).toEqual([idOf(state(1))])
})

it('rejects a damaged parked session on reopen without replacing it', async () => {
  const s = await live(state(1))
  await s.persist()
  const bytes = await contents(s)
  const obj = join(s.dir, 'objects', idOf(state(1)))
  await writeFile(obj, canonical(state(0)))
  expect(await run(sessions().info(meta.name))).toMatchObject({status: 'parked', characterName: 'sample'})
  await expect(run(sessions().open(meta.name))).rejects.toThrow(/integrity/)
  await rm(obj)
  await expect(run(sessions().open(meta.name))).rejects.toMatchObject({code: 'ENOENT'})
  expect(await contents(s)).toBe(bytes)
  const invalid = JSON.parse(bytes)
  invalid.state = '../foreign'
  await writeFile(join(s.dir, 'session.json'), JSON.stringify(invalid))
  await expect(load(meta.name)).rejects.toThrow()
  invalid.version = 999
  invalid.state = null
  await writeFile(join(s.dir, 'session.json'), JSON.stringify(invalid))
  await expect(load(meta.name)).rejects.toThrow()
})

it('serializes reads, replacement and forget and leaves other directories alone', async () => {
  const a = await live(state(1))
  const b = await live(state(2))
  await a.persist()
  const [old, , next, , forgotten] = await Promise.all([
    load(meta.name),
    b.persist(),
    load(meta.name),
    forget(meta.name),
    load(meta.name),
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
  await forget(meta.name)
  expect(await readFile(file, 'utf8')).toBe('keep')
})

it('rejects invalid legacy metadata and skips damaged parked sessions when listing', async () => {
  const healthy = await live(state(1), new Journal(), 'healthy')
  await healthy.persist()
  const damagedDir = join(home, 'sessions', 'damaged')
  await mkdir(damagedDir, {recursive: true})
  const cases = [
    'null',
    '[]',
    '"scalar"',
    '{not-json',
    JSON.stringify({meta: 'not-an-object', state: state(0)}),
    JSON.stringify({meta: {name: 'damaged', preset: 'synthetic'}, state: state(0)}),
    JSON.stringify({meta: {name: 42, preset: 'synthetic', createdAt: new Date(0).toISOString()}, state: state(0)}),
  ]
  for (const payload of cases) {
    await writeFile(join(damagedDir, 'session.json'), payload)
    await expect(load('damaged')).rejects.toThrow()
    await expect(parked('damaged')).rejects.toThrow()
  }
  const rows = await run(sessions().list)
  expect(rows.map(r => r.name)).toEqual(['healthy'])
  expect(daemon.logs.some(line => line.includes('[damaged] could not list parked session'))).toBe(true)
  // Valid legacy session with a non-string state.name normalizes characterName to null.
  await writeFile(
    join(damagedDir, 'session.json'),
    JSON.stringify({meta: {...meta, name: 'damaged'}, state: {name: 123, n: 0}, journal: new Journal()}),
  )
  expect(await parked('damaged')).toMatchObject({characterName: null, revision: 0})
})

it('refuses to persist a closed session even when queued behind disk work', async () => {
  const s = await live(state(0))
  await s.persist()
  await s.close()
  await expect(s.persist()).rejects.toThrow(/closed session/i)

  const queued = await live(state(1), new Journal(), 'queued-close')
  await queued.persist()
  await queued.restoreState(state(2))
  // Queue a disk operation first, then enqueue persist() while still live, then close before it runs.
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  const {promise: hold, resolve: release} = Promise.withResolvers<void>()
  const {promise: blocked, resolve: notifyBlocked} = Promise.withResolvers<void>()
  const blocker = await live(state(10), new Journal(), 'queued-close')
  const holdRename = vi.mocked(rename).mockImplementationOnce(async (src, dest) => {
    notifyBlocked()
    await hold
    return fs.rename(src, dest)
  })
  try {
    const firstPersist = blocker.persist()
    await blocked
    const secondPersist = queued.persist()
    await queued.close()
    const forgotten = forget('queued-close')
    release()
    await firstPersist
    await expect(secondPersist).rejects.toThrow(/closed session/i)
    await forgotten
    await expect(stat(queued.dir)).rejects.toMatchObject({code: 'ENOENT'})
  } finally {
    holdRename.mockImplementation(fs.rename)
  }
})

it('cleans up intermediate objects when a coalesced drag returns to its starting state', async () => {
  const s = await live(state(0))
  await s.persist()
  s.journal.record('set', {n: 1}, state(0), state(1), {coalesce: 'drag'})
  await s.restoreState(state(1))
  await s.persist()
  expect(await stat(join(s.dir, 'objects', idOf(state(1))))).toBeTruthy()
  s.journal.record('set', {n: 0}, state(1), state(0), {coalesce: 'drag'})
  await s.restoreState(state(0))
  await s.persist()
  const loaded = await load(meta.name)
  expect(loaded?.state).toEqual(state(0))
  expect(loaded?.journal.undo).toHaveLength(0)
  expect(await readdir(join(s.dir, 'objects'))).toEqual([idOf(state(0))])
})

it('reuses cached object digests on resume and stays exact across 200-step history and subsequent edits', async () => {
  const s = await live(state(0))
  let before = state(0)
  for (let i = 1; i <= 205; i++) {
    const after = state(i)
    s.journal.record('set', {n: i}, structuredClone(before), after, i === 205 ? {coalesce: 'tail'} : {})
    if (i === 50) s.journal.snapshot('mid', after, 'milestone')
    before = after
  }
  await s.restoreState(before)
  await s.persist()
  await s.undo(2)
  const objectsDir = join(s.dir, 'objects')
  const beforeFiles = new Map<string, bigint>()
  for (const name of await readdir(objectsDir)) {
    beforeFiles.set(name, (await stat(join(objectsDir, name), {bigint: true})).mtimeNs)
  }

  const ids = new WeakMap<object, string>()
  const loaded = await load(meta.name, ids)
  if (!loaded?.state) throw new Error('Missing parked 200-step session')
  expect(loaded.journal.undo).toHaveLength(198)
  expect(loaded.journal.redo).toHaveLength(2)
  expect(loaded.journal.snapshots.get('mid')?.state).toEqual(state(50))
  expect(ids.get(loaded.state)).toBe(idOf(state(203)))
  expect(ids.get(loaded.journal.undo[0]!)).toMatch(/^[0-9a-f]{64}$/)
  expect(ids.get(loaded.journal.redo[0]!)).toMatch(/^[0-9a-f]{64}$/)
  expect(ids.get(loaded.journal.snapshots.get('mid')!.state)).toBe(idOf(state(50)))

  const reopened = await live(loaded.state, loaded.journal, meta.name, ids)
  await reopened.persist()
  for (const [name, mtimeNs] of beforeFiles) {
    expect((await stat(join(objectsDir, name), {bigint: true})).mtimeNs).toBe(mtimeNs)
  }

  // Subsequent redo, coalesced edit on the resumed top entry, and a new edit after resume.
  await reopened.redo(2)
  expect(reopened.state()).toEqual(state(205))
  reopened.journal.record('set', {n: 206}, structuredClone(state(205)), state(206), {coalesce: 'tail'})
  await reopened.restoreState(state(206))
  await reopened.persist()
  reopened.journal.record('set', {n: 207}, structuredClone(state(206)), state(207))
  await reopened.restoreState(state(207))
  await reopened.persist()

  // Existing retained objects (including snapshot 'mid' and step 200) were never rewritten.
  const midId = idOf(state(50))
  expect((await stat(join(objectsDir, midId), {bigint: true})).mtimeNs).toBe(beforeFiles.get(midId))

  const final = await load(meta.name)
  expect(final?.state).toEqual(state(207))
  expect(final?.journal.undo).toHaveLength(200)
  expect(final?.journal.redo).toHaveLength(0)
  expect(final?.journal.undo.at(-2)).toMatchObject({before: state(204), after: state(206), input: {n: 206}})
  expect(final?.journal.undo.at(-1)).toMatchObject({before: state(206), after: state(207), input: {n: 207}})
  expect(final?.journal.snapshots.get('mid')?.state).toEqual(state(50))
  // Coalesced intermediate state(205) and evicted state(5) were cleaned up.
  await expect(stat(join(objectsDir, idOf(state(205))))).rejects.toMatchObject({code: 'ENOENT'})
  await expect(stat(join(objectsDir, idOf(state(5))))).rejects.toMatchObject({code: 'ENOENT'})
})
