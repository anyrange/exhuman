import {mkdir, readFile, readdir, stat, symlink, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {describe, expect, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {managedFolder} from '../character-catalog.ts'
import {packFile} from '../pack-files.ts'
import {managed} from '../package-catalog.ts'
import {validate} from '../package-store.ts'
import * as PackageStore from '../services/PackageStore.ts'
import {patched, pinOf, temporaryFolder} from './support.ts'

const [occlusion, skin] = ['Runtime/studio/epic.ao', 'Runtime/studio/epic.skin'] as const
const bytes = {[occlusion]: Buffer.from('occlusion'), [skin]: Buffer.from('thickness')}
const files = new Map(Object.entries(bytes))
const list = (folder: string) => Effect.promise(() => readdir(folder))

/** A store in an empty folder where the two small files above are the pinned ones. */
const fixture = Effect.gen(function* () {
  const home = yield* temporaryFolder
  for (const [key, data] of files) yield* patched(packFile(key), pinOf(data))
  const roots = {pack: join(home, 'pack'), packages: join(home, 'packages')}
  const store = yield* PackageStore.PackageStore.pipe(Effect.provide(PackageStore.layer(roots)))
  return {store, home, packages: roots.packages, base: join(roots.packages, managedFolder)}
})

describe('publishGroup', () => {
  it.effect('puts all files in place, private', () =>
    Effect.gen(function* () {
      const {store, packages, base} = yield* fixture
      yield* store.publishGroup('maps', files)
      expect(yield* store.read(occlusion)).toEqual(bytes[occlusion])
      expect(yield* list(base)).toEqual(['maps'])
      if (process.platform === 'win32') return
      const mode = (path: string) => Effect.promise(async () => (await stat(path)).mode & 0o777)
      for (const folder of [packages, base, join(base, 'maps'), join(base, 'maps/Runtime/studio')])
        expect(yield* mode(folder), folder).toBe(0o700)
      expect(yield* mode(join(base, 'maps', skin))).toBe(0o600)
    }),
  )

  it.effect('replaces a damaged installation and keeps it beside the new one', () =>
    Effect.gen(function* () {
      const {store, base} = yield* fixture
      yield* store.publishGroup('maps', files)
      yield* Effect.promise(() => writeFile(join(base, 'maps', skin), 'damaged'))
      expect(yield* Effect.flip(store.read(skin))).toMatchObject({_tag: 'StoreError', reason: 'missing', file: skin})
      yield* store.publishGroup('maps', files)
      expect(yield* store.read(skin)).toEqual(bytes[skin])
      const [current, previous, ...others] = (yield* list(base)).toSorted()
      expect([current, others]).toEqual(['maps', []])
      expect(previous).toMatch(/^maps\.previous-[a-f0-9-]{36}$/)
    }),
  )

  it.effect('installs none of the files when one is not the pinned one', () =>
    Effect.gen(function* () {
      const {store, base} = yield* fixture
      yield* store.publishGroup('maps', files)
      const wrong = new Map(files).set(skin, Buffer.from('thickless'))
      expect(yield* Effect.flip(store.publishGroup('maps', wrong))).toMatchObject({reason: 'output', file: skin})
      expect(yield* store.read(skin)).toEqual(bytes[skin])
      expect(yield* list(base)).toEqual(['maps'])
    }),
  )

  it.effect('follows no link out of the store', () =>
    Effect.gen(function* () {
      const {store, home, packages, base} = yield* fixture
      const outside = join(home, 'outside')
      yield* Effect.promise(async () => {
        await mkdir(outside)
        await mkdir(packages)
        await symlink(outside, base, 'junction')
      })
      expect(yield* Effect.flip(store.publishGroup('maps', files))).toMatchObject({reason: 'link'})
      expect(yield* Effect.flip(store.folder(managedFolder, 'sources'))).toMatchObject({reason: 'link'})
      expect(yield* list(outside)).toEqual([])
    }),
  )

  it.effect('does not replace a link with a folder', () =>
    Effect.gen(function* () {
      const {store, home, base} = yield* fixture
      const outside = join(home, 'outside')
      yield* store.folder(managedFolder)
      yield* Effect.promise(async () => {
        await mkdir(outside)
        await symlink(outside, join(base, 'maps'), 'junction')
      })
      expect(yield* Effect.flip(store.publishGroup('maps', files))).toMatchObject({reason: 'link'})
      expect(yield* list(outside)).toEqual([])
      expect(yield* list(base)).toEqual(['maps'])
    }),
  )
})

it.effect('publishPackage replaces the one file, and only with the pinned bytes', () =>
  Effect.gen(function* () {
    const {store, packages} = yield* fixture
    const {key = '', path = ''} = managed.lips ?? {}
    const relief = Buffer.from('relief')
    yield* patched(packFile(key), {...pinOf(relief), legacy: undefined})
    expect(yield* store.has('lips')).toBe(false)
    expect(yield* Effect.flip(store.publishPackage('lips', Buffer.from('other')))).toMatchObject({reason: 'output'})
    expect(yield* list(packages)).toEqual([])
    yield* store.publishPackage('lips', relief)
    yield* store.publishPackage('lips', relief)
    expect(yield* store.has('lips')).toBe(true)
    expect(yield* list(packages)).toEqual([path])
    expect(yield* Effect.promise(() => readFile(join(packages, path)))).toEqual(relief)
  }),
)

it('an older encoding is accepted only with its own size and hash', () => {
  const current = Buffer.from('new')
  const old = Buffer.from('old')
  const record = {...pinOf(current), legacy: pinOf(old)}
  for (const data of [current, old]) expect(validate(data, record)).toBe(data)
  expect(() => validate(Buffer.from('odd'), record)).toThrow(/checksum/)
  expect(() => validate(old, {...record, legacy: {...record.legacy, bytes: 4}})).toThrow(/checksum/)
})
