import {chmod, mkdir, readFile, readdir, writeFile} from 'node:fs/promises'
import {dirname, join} from 'node:path'
import {expect, it} from '@effect/vitest'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import {characterPackages, managedFolder} from '../character-catalog.ts'
import decoderPins from '../character-grooms/decoder-pins.json' with {type: 'json'}
import {packFile} from '../pack-files.ts'
import * as Converters from '../services/Converters.ts'
import * as Decoder from '../services/Decoder.ts'
import * as Installer from '../services/Installer.ts'
import * as Python from '../services/Python.ts'
import {installerOn, offline, patched, pinOf, publisher, publisherArchive, temporaryFolder, toolsOn} from './support.ts'

const bodyKey = 'Runtime/epic/form-v1.bin'
const list = (folder: string) => Effect.promise(async () => (await readdir(folder)).toSorted())
const install = (report: (line: string) => void = () => {}) =>
  Effect.flatMap(Installer.Installer, installer => installer.install(report))

const folders = Effect.map(temporaryFolder, home => ({
  home,
  roots: {pack: join(home, 'pack'), packages: join(home, 'packages')},
  base: join(home, 'packages', managedFolder),
}))

/** Synthetic publisher files for the body model, and a publisher that has them. */
const syntheticBody = Effect.gen(function* () {
  const {archive, sources} = publisherArchive({'body_model.dna': 'not the body model'})
  const [source] = sources
  const [pinned] = characterPackages.body?.sources ?? []
  if (!source || !pinned) throw Error('The body model has a source.')
  yield* patched(pinned, {...source, direct: undefined})
  return {source, epic: publisher(() => new Response(new Uint8Array(archive)))}
})

/** Tools that pass their check: a program in Python's place and a synthetic decoder. */
const syntheticTools = (home: string) =>
  Effect.gen(function* () {
    const python = join(home, 'python')
    const decoder = join(home, 'decoder')
    yield* Effect.promise(async () => {
      await writeFile(python, '#!/bin/sh\nexit 0\n')
      await chmod(python, 0o755)
      await writeFile(decoder, 'library')
    })
    const pin = Reflect.get(decoderPins.inputs, process.platform) as object
    yield* patched(pin, pinOf(Buffer.from('library')))
    yield* patched(process.env, {EXH_CHARACTER_PYTHON: python, EXH_GROOM_OODLE: decoder})
  })

/** An installed body model that fails its check, so setup makes it again. */
const outdatedBody = (base: string) =>
  Effect.promise(async () => {
    const path = join(base, 'body', bodyKey)
    await mkdir(dirname(path), {recursive: true})
    await writeFile(path, 'installed before')
    return path
  })

it.live.skipIf(process.platform === 'win32')('a failing converter leaves the installed file', () =>
  Effect.gen(function* () {
    const {home, roots, base} = yield* folders
    yield* syntheticTools(home)
    const {source, epic} = yield* syntheticBody
    const installed = yield* outdatedBody(base)
    const lines: string[] = []
    const error = yield* install(line => lines.push(line)).pipe(
      Effect.provide(installerOn(roots, epic.client)),
      Effect.flip,
    )
    expect(error).toMatchObject({
      _tag: 'InstallError',
      group: 'body',
      step: 'Verifying the body model',
      cause: {_tag: 'ConversionError'},
    })
    expect(error.message).toBe(
      'Conversion failed for Body model during “Verifying the body model”. Verified sources were kept.',
    )
    expect(yield* Effect.promise(() => readFile(installed, 'utf8'))).toBe('installed before')
    expect(yield* list(base)).toEqual(['body', 'sources'])
    // The verified download stays for the next run.
    expect(yield* list(join(base, 'sources'))).toEqual([source.sha256])
    expect(lines).toContain('[body] Verified body_model.dna')
    expect(lines.at(-1)).toBe('[body] Verifying the body model')
  }),
)

it.live('nothing is downloaded when the tools do not work', () =>
  Effect.gen(function* () {
    const {home, roots} = yield* folders
    const {epic} = yield* syntheticBody
    yield* patched(process.env, {EXH_CHARACTER_PYTHON: join(home, 'missing')})
    const error = yield* install().pipe(Effect.provide(installerOn(roots, epic.client)), Effect.flip)
    expect(error).toMatchObject({group: 'body', step: 'Checking character conversion tools', file: null})
    expect(error.message).toContain('EXH_CHARACTER_PYTHON')
    expect(epic.requests).toEqual([])
    expect(yield* list(home)).toEqual([])
  }),
)

const readyTools = Layer.mergeAll(
  Layer.succeed(Python.Python, {
    check: Effect.succeed('/python'),
    install: () => Effect.succeed('/python'),
    run: () => Effect.succeed({stdout: Buffer.alloc(0), files: []}),
  }),
  Layer.succeed(Decoder.Decoder, {library: Effect.succeed(Buffer.alloc(0)), install: () => Effect.void}),
)

/** The installer with converters and tools of the test's own. */
const installerWith = (convert: Converters.Converters['Service']['convert'], tools: ReturnType<typeof toolsOn>) =>
  Installer.layer.pipe(
    Layer.provide(Layer.succeed(Converters.Converters, {convert})),
    Layer.provide(readyTools),
    Layer.provideMerge(tools),
  )

it.effect('cancelling cleans up and keeps what is installed', () =>
  Effect.gen(function* () {
    const {roots, base} = yield* folders
    const {source, epic} = yield* syntheticBody
    const installed = yield* outdatedBody(base)
    const converting = yield* Deferred.make<void>()
    const convert = () => Effect.andThen(Deferred.succeed(converting, undefined), Effect.never)
    const running = yield* install().pipe(
      Effect.provide(installerWith(convert, toolsOn(roots, epic.client))),
      Effect.forkChild,
    )
    yield* Deferred.await(converting)
    yield* Fiber.interrupt(running)
    expect(yield* Effect.promise(() => readFile(installed, 'utf8'))).toBe('installed before')
    expect(yield* list(base)).toEqual(['body', 'sources'])
    expect(yield* list(join(base, 'sources'))).toEqual([source.sha256])
  }),
)

it.effect('installs the groups in order, once, and a second run changes nothing', () =>
  Effect.gen(function* () {
    const {roots, base} = yield* folders
    const groups = Object.values(characterPackages)
    // Every output is its own name, and no group downloads anything.
    for (const key of groups.flatMap(({outputs}) => outputs))
      yield* patched(packFile(key), {...pinOf(Buffer.from(key)), legacy: undefined})
    const items = groups.flatMap(({sources}) => sources)
    const {archive, sources} = publisherArchive({source: 'source'})
    for (const item of items) yield* patched(item, {...sources[0], name: item.name, direct: undefined})
    const epic = publisher(() => new Response(new Uint8Array(archive)))
    const converted: string[] = []
    const convert: Converters.Converters['Service']['convert'] = ({id}) =>
      Effect.sync(() => {
        converted.push(id)
        return new Map((characterPackages[id]?.outputs ?? []).map(key => [key, Buffer.from(key)]))
      })
    const live = installerWith(convert, toolsOn(roots, epic.client))

    const result = yield* install().pipe(Effect.provide(live))
    const ids = groups.map(({id}) => id)
    expect(result.map(({id}) => id)).toEqual(ids)
    expect(converted).toEqual(ids)
    expect(epic.requests).toHaveLength(1)
    expect(yield* list(base)).toEqual([...ids, 'sources'].toSorted())

    const lines: string[] = []
    yield* install(line => lines.push(line)).pipe(Effect.provide(live))
    expect(converted).toHaveLength(ids.length)
    expect(lines).toEqual(groups.flatMap(({id, title}) => [`[${id}] ${title}`, `[${id}] Checking local files…`]))
    const status = yield* Effect.flatMap(Installer.Installer, installer => installer.status).pipe(Effect.provide(live))
    expect(status.ready).toBe(true)
    expect(status.groups.every(({missing}) => missing === 0)).toBe(true)
    expect(status.tools).toEqual({python: '/python', decoder: 'ready'})
  }),
)

it.effect('an optional package that fails is skipped with its reason', () =>
  Effect.gen(function* () {
    const {roots} = yield* folders
    const lines: string[] = []
    yield* Effect.flatMap(Installer.Installer, installer => installer.installOptional(line => lines.push(line))).pipe(
      Effect.provide(installerOn(roots, offline)),
    )
    expect(lines).toEqual([
      '[optional:anatomy] installing',
      expect.stringMatching(/^\[optional:anatomy\] skipped: Could not download /),
      '[optional:lips] installing',
      expect.stringMatching(/^\[optional:lips\] skipped: Could not download lpshead\.zip/),
    ])
    expect(yield* list(join(roots.packages, 'downloads'))).toEqual([])
  }),
)
