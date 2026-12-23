import {join} from 'node:path'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import {anatomyArchive, anatomyMembers} from '../anatomy-source.ts'
import type {AssetRoots} from '../asset-roots.ts'
import {type CharacterPackage, characterPackages, managedFolder, missingCharacter} from '../character-catalog.ts'
import {decoderTest} from '../character-surfaces/index.ts'
import {type ManagedPackage, conversions, managed} from '../package-catalog.ts'
import type {Progress} from '../types.ts'
import * as Converters from './Converters.ts'
import * as Decoder from './Decoder.ts'
import * as Downloads from './Downloads.ts'
import * as PackageStore from './PackageStore.ts'
import * as Python from './Python.ts'

/** Installing stopped. Groups before this one are installed, and what it downloaded is kept. */
export class InstallError extends Schema.TaggedError<InstallError>()('InstallError', {
  /** The id of the group or optional package. */
  group: Schema.String,
  /** What it was doing, in the words of its progress line. */
  step: Schema.String,
  /** The file it was about, when it was about one. */
  file: Schema.NullOr(Schema.String),
  /** What went wrong, in our words. */
  problem: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return this.problem
  }
}

export interface GroupStatus {
  readonly item: CharacterPackage
  readonly missing: number
}
export interface PackageStatus {
  readonly id: string
  readonly item: ManagedPackage
  readonly installed: boolean
}
export interface InstallStatus {
  readonly ready: boolean
  readonly groups: readonly GroupStatus[]
  readonly optional: readonly PackageStatus[]
  readonly tools: {readonly python: string | null; readonly decoder: string; readonly reason?: string}
}

/** `exh setup`: brings the character files onto this computer, group by group. */
export class Installer extends Context.Service<
  Installer,
  {
    /** What is installed, and whether the conversion tools work. It downloads nothing. */
    readonly status: Effect.Effect<InstallStatus>
    /**
     * Installs every group that is missing, in order. Only after the person accepted the publishers'
     * terms. `report` gets the lines to show them.
     */
    readonly install: (
      report: (line: string) => void,
    ) => Effect.Effect<readonly {readonly id: string; readonly seconds: number}[], InstallError>
    /** The optional packages. One that fails is reported and skipped. */
    readonly installOptional: (report: (line: string) => void) => Effect.Effect<void>
  }
>()('exh/setup/Installer') {}

const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1)

const make = Effect.gen(function* () {
  const downloads = yield* Downloads.Downloads
  const store = yield* PackageStore.PackageStore
  const decoder = yield* Decoder.Decoder
  const python = yield* Python.Python
  const converters = yield* Converters.Converters

  /** Loads the decoder in Python once, as a conversion will. */
  const testDecoder = python
    .run('Materials and makeup', decoderTest)
    .pipe(
      Effect.catchTag('PythonFailed', cause => Effect.fail(new Decoder.DecoderMissing({reason: 'unusable', cause}))),
    )

  const status = Effect.gen(function* () {
    const {present, installed} = yield* store.installed
    const files = new Set(present)
    const tools = yield* Effect.gen(function* () {
      const path = yield* python.check
      yield* testDecoder
      return {python: path, decoder: 'ready'}
    }).pipe(Effect.catch(error => Effect.succeed({python: null, decoder: 'missing', reason: error.message})))
    return {
      ready: missingCharacter(present).length === 0,
      groups: Object.values(characterPackages).map(item => ({
        item,
        missing: item.outputs.filter(key => !files.has(key)).length,
      })),
      optional: Object.entries(managed).map(([id, item]) => ({id, item, installed: installed.includes(id)})),
      tools,
    }
  }).pipe(Effect.withSpan('Installer.status'))

  const isInstalled = Effect.fnUntraced(function* (item: CharacterPackage) {
    for (const key of item.outputs)
      if (!(yield* Effect.match(store.read(key), {onSuccess: () => true, onFailure: () => false}))) return false
    return true
  })

  const installTools = Effect.fnUntraced(function* (report: (step: string) => void) {
    report('Checking character conversion tools')
    yield* python.install(report)
    yield* decoder.install(({message}) => {
      if (message !== undefined) report(message)
    })
    report(decoderTest.step)
    yield* testDecoder
  })

  /** Installs one group unless it is there. `tools` runs first, so nothing is fetched that cannot be used. */
  const installGroup = Effect.fn('Installer.installGroup')(function* <E extends Error>(
    item: CharacterPackage,
    report: (line: string) => void,
    tools: (next: (step: string) => void) => Effect.Effect<void, E>,
  ) {
    let step = ''
    let last = ''
    const show = (text: string) => {
      if (text !== last) report(`[${item.id}] ${text}`)
      last = text
    }
    const next = (message: string) => {
      step = message
      show(message)
    }
    const received = ({bytes, message}: Progress) =>
      message === undefined ? show(`${megabytes(bytes)} / ${megabytes(item.bytes)} MB`) : next(message)

    return yield* Effect.gen(function* () {
      report(`[${item.id}] ${item.title}`)
      next('Checking local files…')
      if (yield* isInstalled(item)) return
      // The skin shading is baked in this process and needs no tools.
      if (item.id !== 'maps') yield* tools(next)
      const cache = yield* store.folder(managedFolder, 'sources')
      const sources = yield* downloads.sources(cache, item.sources, received)
      next('Converting on this computer…')
      const files = yield* converters.convert(item, sources, next)
      next('Checking generated files…')
      yield* store.publishGroup(item.id, files)
    }).pipe(
      Effect.mapError(
        cause =>
          new InstallError({
            group: item.id,
            step,
            file: 'file' in cause && typeof cause.file === 'string' ? cause.file : null,
            problem: cause.message,
            cause,
          }),
      ),
    )
  })

  const install = Effect.fn('Installer.install')(function* (report: (line: string) => void) {
    // Checked once: the tools do not change between two groups.
    let ready = false
    const tools = Effect.fnUntraced(function* (next: (step: string) => void) {
      if (ready) return
      yield* installTools(next)
      ready = true
    })
    const groups: {id: string; seconds: number}[] = []
    for (const item of Object.values(characterPackages)) {
      const started = Date.now()
      yield* installGroup(item, report, tools)
      groups.push({id: item.id, seconds: (Date.now() - started) / 1000})
    }
    return groups
  })

  const installAnatomy = Effect.fnUntraced(function* (report: (bytes: number) => void) {
    const {convertAtlas, memberRange, parseObj, unpackMember} = yield* Effect.promise(() => import('../anatomy.ts'))
    const folder = yield* store.folder('downloads')
    const counts = new Map<string, number>()
    const parts = yield* Effect.forEach(
      anatomyMembers,
      member => {
        const file = member.id + '.obj'
        const {start, bytes} = memberRange(member)
        return downloads.receive(
          {file, url: anatomyArchive.url, bytes, range: {start, of: anatomyArchive.bytes}, minutes: 1.5},
          {
            partial: join(folder, file + '.part'),
            received: count => {
              counts.set(file, count)
              report([...counts.values()].reduce((sum, value) => sum + value, 0))
            },
            accept: record =>
              Effect.try({
                try: () => parseObj(member.name, unpackMember(member, record)),
                catch: cause => new Downloads.DownloadError({file, reason: 'digest', cause}),
              }),
          },
        )
      },
      {concurrency: 4},
    )
    const atlas = yield* Effect.tryPromise({
      try: () => convertAtlas(parts),
      catch: cause => new Converters.ConversionError({title: conversions.anatomy.title, step: 'Packing', cause}),
    })
    yield* store.publishPackage('anatomy', atlas)
  })

  const installLips = Effect.fnUntraced(function* (report: (bytes: number) => void) {
    const {convertLips} = yield* Effect.promise(() => import('../lip-relief.ts'))
    const {title, url, bytes, sha256} = conversions.lips
    const file = 'lpshead.zip'
    yield* downloads.receive(
      {file, url, bytes, minutes: 30, redirects: new URL(url).host},
      {
        partial: join(yield* store.folder('downloads'), file + '.part'),
        received: report,
        accept: Effect.fnUntraced(function* (archive: Buffer) {
          if (!Downloads.matches(archive, {bytes, sha256}))
            return yield* new Downloads.DownloadError({file, reason: 'digest'})
          const relief = yield* Effect.try({
            try: () => convertLips(archive),
            catch: cause => new Converters.ConversionError({title, step: 'Packing', cause}),
          })
          yield* store.publishPackage('lips', relief)
        }),
      },
    )
  })

  const installOptional = Effect.fn('Installer.installOptional')(function* (report: (line: string) => void) {
    const steps = {anatomy: installAnatomy, lips: installLips}
    for (const [id, step] of Object.entries(steps)) {
      report(`[optional:${id}] installing`)
      if (yield* store.has(id)) continue
      yield* step(bytes => report(`[optional:${id}] ${bytes} bytes`)).pipe(
        Effect.catch(error => Effect.sync(() => report(`[optional:${id}] skipped: ${error.message}`))),
      )
    }
  })

  return Installer.of({status, install, installOptional})
})

export const layer = Layer.effect(Installer, make)

/** The installer with its services, on the asset folders `roots` and the client that reaches the publishers. */
export const layerLive = (roots: AssetRoots) =>
  layer.pipe(
    Layer.provide(Converters.layer),
    Layer.provide(Python.layer),
    Layer.provide(Decoder.layer),
    Layer.provide(Downloads.layer),
    Layer.provide(PackageStore.layer(roots)),
    Layer.provide(FetchHttpClient.layer),
  )
