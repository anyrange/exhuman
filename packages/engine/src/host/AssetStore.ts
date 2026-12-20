import * as Cache from 'effect/Cache'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import {characterBase, missingCharacter} from '../../../setup/character-catalog.mjs'
import {readRuntime} from '../epic/package-reader.ts'
import type {EpicTables} from '../types/engine.ts'
import type {AttachmentRef} from '../types/state.ts'

export class AssetMissing extends Schema.TaggedError<AssetMissing>()('AssetMissing', {
  key: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Required local character asset "${this.key}" is unavailable.`
  }
}

export class AttachmentError extends Schema.TaggedError<AttachmentError>()('AttachmentError', {
  operation: Schema.Literals(['get', 'put']),
  cause: Schema.Defect(),
}) {
  override get message() {
    return this.operation === 'get'
      ? 'Open the bundled project to restore its source files.'
      : 'Cannot store the project attachment.'
  }
}

export type AssetBytes = Uint8Array<ArrayBuffer>

export interface AssetBackend {
  readonly loadTables: (signal: AbortSignal) => Promise<unknown>
  readonly readPackageFile: (key: string, signal: AbortSignal) => Promise<AssetBytes>
  readonly getAttachment: (id: string) => Promise<ArrayBuffer | Uint8Array>
  readonly putAttachment: (
    bytes: ArrayBuffer | Uint8Array,
    name: string,
    meta?: Record<string, unknown>,
  ) => Promise<AttachmentRef>
}

export class AssetStore extends Context.Service<
  AssetStore,
  {
    readonly tables: Effect.Effect<EpicTables, AssetMissing>
    readonly packageFile: (key: string) => Effect.Effect<AssetBytes, AssetMissing>
    readonly get: (id: string) => Effect.Effect<AssetBytes, AttachmentError | AssetMissing>
    readonly put: (
      bytes: ArrayBuffer | Uint8Array,
      name: string,
      meta?: Record<string, unknown>,
    ) => Effect.Effect<AttachmentRef, AttachmentError | AssetMissing>
  }
>()('exh/engine/AssetStore') {}

const decodeCatalog = Schema.decodeUnknownSync(Schema.Struct({present: Schema.Array(Schema.String)}))
const decodeTables = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))

function toOwnedBytes(bytes: ArrayBuffer | Uint8Array): AssetBytes {
  return bytes instanceof Uint8Array ? new Uint8Array(bytes) : new Uint8Array(bytes.slice(0))
}

const defaultBackend: AssetBackend = {
  async loadTables(signal) {
    // In a browser page, verify the local character package once before
    // evaluating epic/tables.ts or any module that imports it.
    if (typeof window !== 'undefined') {
      const response = await fetch(characterBase, {cache: 'no-store', signal})
      if (!response.ok || missingCharacter(decodeCatalog(await response.json()).present).length)
        throw Error('Local character files need preparation.')
    }
    const mod = await import('../epic/tables.ts')
    return mod.default
  },
  readPackageFile(key, signal) {
    return readRuntime(key, {signal})
  },
  async getAttachment(id) {
    const {getAsset} = await import('../app/storage.ts')
    return getAsset(id)
  },
  async putAttachment(bytes, name, meta) {
    const {saveAsset} = await import('../app/storage.ts')
    return saveAsset(bytes, name, meta)
  },
}

const make = (backend: AssetBackend = defaultBackend) =>
  Effect.gen(function* () {
    const tablesCache = yield* Cache.makeWith(
      (_key: 'tables') =>
        Effect.tryPromise({
          try: async signal => decodeTables(await backend.loadTables(signal)),
          catch: cause => new AssetMissing({key: 'tables', cause}),
        }),
      {capacity: 1, timeToLive: exit => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)},
    )
    const tables = Cache.get(tablesCache, 'tables').pipe(Effect.withSpan('AssetStore.tables'))

    // Cache owned bytes only; return a defensive copy because callers may
    // mutate or transfer buffers to dedicated workers.
    const files = yield* Cache.makeWith(
      (key: string) =>
        Effect.tryPromise({
          try: async signal => toOwnedBytes(await backend.readPackageFile(key, signal)),
          catch: cause => new AssetMissing({key, cause}),
        }),
      {capacity: 8, timeToLive: exit => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)},
    )
    const packageFile = Effect.fn('AssetStore.packageFile')(function* (key: string) {
      return (yield* Cache.get(files, key)).slice()
    })

    const get = Effect.fn('AssetStore.get')(function* (id: string) {
      yield* tables
      return yield* Effect.tryPromise({
        try: async () => toOwnedBytes(await backend.getAttachment(id)),
        catch: cause => new AttachmentError({operation: 'get', cause}),
      })
    })

    const put = Effect.fn('AssetStore.put')(function* (
      bytes: ArrayBuffer | Uint8Array,
      name: string,
      meta?: Record<string, unknown>,
    ) {
      yield* tables
      return yield* Effect.tryPromise({
        try: () => backend.putAttachment(bytes, name, meta),
        catch: cause => new AttachmentError({operation: 'put', cause}),
      })
    })

    return AssetStore.of({tables, packageFile, get, put})
  })

export const layer = Layer.effect(AssetStore, make())

export const layerWith = (backend: AssetBackend) => Layer.effect(AssetStore, make(backend))
