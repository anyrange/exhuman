import {lstat, readFile} from 'node:fs/promises'
import {dirname, isAbsolute, join} from 'node:path'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import pins from '../character-grooms/decoder-pins.json' with {type: 'json'}
import type {PinnedSource, Progress} from '../types.ts'
import * as Downloads from './Downloads.ts'
import * as PackageStore from './PackageStore.ts'

const name = 'Oodle ' + pins.version
const folder = 'decoder-' + pins.version

export class DecoderMissing extends Schema.TaggedError<DecoderMissing>()('DecoderMissing', {
  reason: Schema.Literals(['platform', 'override', 'missing', 'unusable']),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    switch (this.reason) {
      case 'platform':
        return 'The local texture and hairstyle decoder is unavailable for this platform.'
      case 'override':
        return `Set EXH_GROOM_OODLE to the licensed ${name} library or clear it, then run \`exh setup\` again.`
      case 'missing':
        return `The texture decoder ${name} is missing or incomplete. Run \`exh setup\`.`
      case 'unusable':
        return 'Materials require the licensed Oodle decoder and Python with NumPy, SciPy and WebP-enabled Pillow.'
    }
  }
}

/** The one native library a conversion may load: Epic's Oodle, in exactly the pinned version. */
export class Decoder extends Context.Service<
  Decoder,
  {
    /**
     * Its verified bytes. A conversion loads a copy of these, so replacing the installed file while it
     * runs changes nothing.
     */
    readonly library: Effect.Effect<Buffer, DecoderMissing>
    /** Downloads it when it is missing. Only after the person accepted the publisher's terms. */
    readonly install: (
      report: (event: Progress) => void,
    ) => Effect.Effect<void, DecoderMissing | Downloads.DownloadError | PackageStore.StoreError>
  }
>()('exh/setup/Decoder') {}

/** The library for this computer, if Epic publishes one. */
function platformPin(): PinnedSource | undefined {
  const supported = process.arch === 'x64' || (process.platform === 'darwin' && process.arch === 'arm64')
  return supported ? (pins.inputs as Readonly<Record<string, PinnedSource>>)[process.platform] : undefined
}

const make = Effect.gen(function* () {
  const downloads = yield* Downloads.Downloads
  const store = yield* PackageStore.PackageStore

  const verified = (path: string, pin: PinnedSource, reason: 'override' | 'missing') =>
    Effect.tryPromise({
      try: async () => {
        // The folder may not be a link either, unless the person chose the file.
        if (reason === 'missing' && !(await lstat(dirname(path))).isDirectory()) throw Error('Not a folder.')
        const info = await lstat(path)
        if (!info.isFile() || info.size !== pin.bytes) throw Error('Not the pinned library.')
        const bytes = await readFile(path)
        if (!Downloads.matches(bytes, pin)) throw Error('Not the pinned library.')
        return bytes
      },
      catch: cause => new DecoderMissing({reason, cause}),
    })

  const library = Effect.gen(function* () {
    const pin = platformPin()
    if (!pin) return yield* new DecoderMissing({reason: 'platform'})
    const override = process.env.EXH_GROOM_OODLE
    if (override)
      return isAbsolute(override)
        ? yield* verified(override, pin, 'override')
        : yield* new DecoderMissing({reason: 'override'})
    return yield* verified(join(store.packages, folder, pin.sha256), pin, 'missing')
  }).pipe(Effect.withSpan('Decoder.library'))

  const install = Effect.fn('Decoder.install')(function* (report: (event: Progress) => void) {
    yield* library.pipe(
      Effect.catchIf(
        missing => missing.reason === 'missing',
        () =>
          Effect.gen(function* () {
            const pin = platformPin()
            if (!pin) return yield* new DecoderMissing({reason: 'platform'})
            yield* downloads.sources(yield* store.folder(folder), [{...pin, name}], report)
            return yield* library
          }),
      ),
    )
  })

  return Decoder.of({library, install})
})

export const layer = Layer.effect(Decoder, make)
