import {readFile} from 'node:fs/promises'
import {setImmediate as pause} from 'node:timers/promises'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import {convertBody} from '../character-body/index.ts'
import type {CharacterPackage} from '../character-catalog.ts'
import {dna, handles} from '../character-dna/index.ts'
import {grooms} from '../character-grooms/index.ts'
import {head} from '../character-head/index.ts'
import {convertMaps} from '../character-maps/index.ts'
import {materials} from '../character-materials/index.ts'
import {motion} from '../character-motion/index.ts'
import {rig} from '../character-rig/index.ts'
import {surfaces} from '../character-surfaces/index.ts'
import {packFile} from '../pack-files.ts'
import {validate} from '../package-store.ts'
import type {PythonConverter, PythonResult} from '../python-converter.ts'
import {OutputMismatch} from '../results.ts'
import type {Paths} from '../types.ts'
import * as Decoder from './Decoder.ts'
import * as PackageStore from './PackageStore.ts'
import * as Python from './Python.ts'

export class ConversionError extends Schema.TaggedError<ConversionError>()('ConversionError', {
  /** The title of the group. */
  title: Schema.String,
  step: Schema.String,
  /** The code of a failed file operation. */
  code: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    const code = this.code === undefined ? '' : ` (${this.code})`
    return `Conversion failed for ${this.title} during “${this.step}”${code}. Verified sources were kept.`
  }
}

/** Makes the files of a character group from its publisher files. */
export class Converters extends Context.Service<
  Converters,
  {
    /** Every output of the group by its key, each verified against its pin. It writes none of them. */
    readonly convert: (
      group: Pick<CharacterPackage, 'id' | 'title'>,
      sources: Paths,
      report: (step: string) => void,
    ) => Effect.Effect<
      ReadonlyMap<string, Uint8Array>,
      | ConversionError
      | OutputMismatch
      | Python.PythonMissing
      | Python.PythonFailed
      | Decoder.DecoderMissing
      | PackageStore.StoreError
    >
  }
>()('exh/setup/Converters') {}

const bodyKey = 'Runtime/epic/form-v1.bin'
const pythonConverters: Readonly<Record<string, PythonConverter>> = {
  head,
  rig,
  dna,
  handles,
  surfaces,
  motion,
  materials,
  grooms,
}

const make = Effect.gen(function* () {
  const python = yield* Python.Python
  const store = yield* PackageStore.PackageStore

  const convert = Effect.fn('Converters.convert')(function* (
    {id, title}: Pick<CharacterPackage, 'id' | 'title'>,
    sources: Paths,
    report: (step: string) => void,
  ) {
    let step = 'starting conversion'
    const next = (message: string) => {
      step = message
      report(message)
    }
    /** Runs converter code, whose unexpected failures are reported by the step they happened in. */
    const attempt = <A>(work: (signal: AbortSignal) => Promise<A>) =>
      Effect.tryPromise({
        try: work,
        catch: cause => {
          if (cause instanceof OutputMismatch) return cause
          const code = cause instanceof Error && 'code' in cause ? cause.code : undefined
          return new ConversionError({title, step, ...(typeof code === 'string' ? {code} : {}), cause})
        },
      })
    /** Between two steps of a long computation in this process, so an interruption gets through. */
    const pausing = (signal: AbortSignal) => async (message: string) => {
      next(message)
      await pause(undefined, {signal})
    }

    if (id === 'body')
      return yield* attempt(async signal => {
        const bytes = await convertBody(await readFile(sources['body_model.dna'] ?? ''), pausing(signal))
        return new Map([[bodyKey, validate(bytes, packFile(bodyKey))]])
      })
    if (id === 'maps') {
      const body = yield* store.read(bodyKey)
      return yield* attempt(signal => convertMaps(body, pausing(signal), signal))
    }

    const converter = pythonConverters[id]
    if (!converter) return yield* new ConversionError({title, step})
    const input = {sources, body: converter.needsBody ? yield* store.read(bodyKey) : undefined}
    if (converter.preparing) next(converter.preparing)
    const results: PythonResult[] = []
    for (const run of yield* attempt(() => converter.runs(input))) {
      next(run.step)
      results.push(yield* python.run(title, run))
    }
    if (converter.checking) next(converter.checking)
    return yield* attempt(() => converter.outputs(results, input))
  })

  return Converters.of({convert})
})

export const layer = Layer.effect(Converters, make)
