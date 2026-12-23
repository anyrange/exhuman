import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Semaphore from 'effect/Semaphore'
import type {ExportedAsset, GameAsset, GameAssetOptions} from '../types/export.ts'
import type {ExportHost} from '../types/app.ts'
import type {EditorState} from '../types/state.ts'
import * as Document from './Document.ts'
import * as EngineSession from './EngineSession.ts'
import * as Groom from './Groom.ts'
import * as Motion from './Motion.ts'
import * as Stage from './Stage.ts'

export type ExportErrorReason = 'notMounted' | 'invalidInput' | 'declined' | 'buildFailed' | 'projectFailed'

export class ExportError extends Schema.TaggedError<ExportError>()('ExportError', {
  reason: Schema.Literals(['notMounted', 'invalidInput', 'declined', 'buildFailed', 'projectFailed']),
  format: Schema.optional(Schema.String),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'notMounted':
        return 'Cannot export before the character is ready.'
      case 'invalidInput':
        return 'Invalid export resolution.'
      case 'declined':
        return 'Export was declined by the editor.'
      case 'buildFailed':
        return `Failed to build the ${this.format ?? 'export'} file.`
      case 'projectFailed':
        return 'Failed to pack the project file.'
    }
  }
}

export type ExportFailure = ExportError | Groom.GroomError | Stage.StageError

export const defaultTextureSize = 2048

export interface ExportOptions {
  /** Texture atlas size in pixels; the default is `defaultTextureSize`. */
  readonly resolution?: number | undefined
  /** Animation clips to add, by name. */
  readonly clips?: readonly string[] | undefined
}

export interface ExportedFile {
  readonly name: string
  readonly type: string
  readonly bytes: Uint8Array<ArrayBuffer>
  /** What the file leaves out or changes, for the caller to show. */
  readonly notices: ReadonlyArray<string>
}

export interface GameOptions extends Pick<ExportOptions, 'resolution'>, GameAssetOptions {}

export interface ExportedGame {
  readonly name: string
  readonly triangles: number
  readonly levels: ReadonlyArray<{
    readonly target: number
    readonly error: number
    readonly bytes: Uint8Array<ArrayBuffer>
  }>
  readonly notices: ReadonlyArray<string>
}

export interface ProjectFile {
  readonly name: string
  readonly bytes: Uint8Array<ArrayBuffer>
}

export interface ExporterBackend {
  readonly defaultResolution: () => number
  readonly build: (host: ExportHost, format: string, clips?: readonly string[]) => Promise<ExportedAsset | false>
  readonly buildGame: (host: ExportHost, options: GameAssetOptions) => Promise<GameAsset | false>
  readonly bundle: (state: EditorState) => Promise<Uint8Array>
}

export class Exporter extends Context.Service<
  Exporter,
  {
    readonly file: (format: string, options?: ExportOptions) => Effect.Effect<ExportedFile, ExportFailure>
    readonly game: (options: GameOptions) => Effect.Effect<ExportedGame, ExportFailure>
    readonly project: Effect.Effect<ProjectFile, ExportError>
  }
>()('exh/engine/Exporter') {}

export async function assetBytes(data: ExportedAsset['data']): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof data === 'string') return new TextEncoder().encode(data)
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
  // Copy a view of a shared or larger buffer, so the result can be sent as it is.
  return new Uint8Array(data)
}

async function loadDefaultBackend(): Promise<ExporterBackend> {
  const [exportMod, storageMod] = await Promise.all([import('../app/export.ts'), import('../app/storage.ts')])
  return {
    defaultResolution: () => defaultTextureSize,
    build: (host, format, clips) => exportMod.buildAsset(host, format, clips),
    buildGame: (host, options) => exportMod.buildGame(host, options),
    bundle: state => storageMod.bundle(state),
  }
}

const make = (providedBackend?: ExporterBackend) =>
  Effect.gen(function* () {
    const stage = yield* Stage.Stage
    const doc = yield* Document.Document
    const session = yield* EngineSession.EngineSession
    const groom = yield* Groom.Groom
    const motion = yield* Motion.Motion

    // An export moves the character to its bind pose and bakes the hair, so two must not overlap.
    const exporting = yield* Semaphore.make(1)
    let backend: ExporterBackend | undefined = providedBackend

    const ensureBackend = (reason: 'buildFailed' | 'projectFailed') =>
      Effect.suspend(() =>
        backend
          ? Effect.succeed(backend)
          : Effect.tryPromise({
              try: async () => (backend = await loadDefaultBackend()),
              catch: cause => new ExportError({reason, cause}),
            }),
      )

    /** The slices of the editor context that the export code reads, answered by the services. */
    const exportHost = (resolution: number, notices: string[]): ExportHost | undefined => {
      const identity = session.identitySync()
      const rawStage = stage.rawSync()
      const state = doc.stateSync()
      if (!identity || !rawStage || !state) return undefined
      const host = {
        dom: {busy: {textContent: ''}, references: {active: false}},
        resolution,
        get s() {
          return doc.stateSync() ?? state
        },
        get saveId() {
          return doc.originSync()?.id
        },
        get model() {
          return session.modelSync()
        },
        get bounds() {
          return session.boundsSync()
        },
        get isolatedHands() {
          return stage.isolatedHandsSync()
        },
        stage: rawStage,
        runtime: identity.runtime,
        library: identity.library,
        body: identity.body,
        activeFile: identity.activeFile,
        fitIdentity: session.fitIdentitySync,
        snapshot: (includeView = false) => session.snapshotSync(includeView),
        draw: (fit = false, follow = false, ranges = false) => {
          session.drawSync(fit, follow, ranges)
        },
        repaint() {},
        notify: (label: string, error = false) => {
          if (!error) notices.push(label)
        },
        motion: {
          get active() {
            return motion.isActiveSync()
          },
          stop: motion.stopSync,
          still: motion.stillPromise,
        },
        eyes: {still: motion.holdEyesStillPromise},
      }
      return host as unknown as ExportHost
    }

    /** Run one build on a character at rest, with the notices it gives. */
    const exportWith = <A>(
      format: string,
      resolution: number | undefined,
      build: (backend: ExporterBackend, host: ExportHost) => Promise<A | false>,
    ) =>
      Effect.gen(function* () {
        if (resolution !== undefined && (!Number.isInteger(resolution) || resolution < 1)) {
          return yield* Effect.fail(new ExportError({reason: 'invalidInput', format, cause: undefined}))
        }
        const resolved = yield* ensureBackend('buildFailed')
        return yield* exporting.withPermits(1)(
          Effect.gen(function* () {
            yield* session.idle
            yield* stage.surfaceReady
            yield* groom.settle()
            const notices: string[] = []
            const host = exportHost(resolution ?? resolved.defaultResolution(), notices)
            if (!host) return yield* Effect.fail(new ExportError({reason: 'notMounted', format, cause: undefined}))
            const built = yield* Effect.tryPromise({
              try: () => build(resolved, host),
              catch: cause => new ExportError({reason: 'buildFailed', format, cause}),
            })
            if (!built) return yield* Effect.fail(new ExportError({reason: 'declined', format, cause: undefined}))
            return {...built, notices}
          }),
        )
      })

    const file = Effect.fn('Exporter.file')((format: string, {resolution, clips}: ExportOptions = {}) =>
      exportWith(format, resolution, async (resolved, host) => {
        const asset = await resolved.build(host, format, clips)
        return asset && {name: asset.name, type: asset.type, bytes: await assetBytes(asset.data)}
      }),
    )

    const game = Effect.fn('Exporter.game')(({resolution, ...options}: GameOptions) =>
      exportWith('game', resolution, async (resolved, host) => {
        const built = await resolved.buildGame(host, options)
        if (!built) return false
        const levels = built.levels.map(async ({target, error, data}) => ({
          target,
          error,
          bytes: await assetBytes(data),
        }))
        return {name: built.name, triangles: built.triangles, levels: await Promise.all(levels)}
      }),
    )

    const project: Effect.Effect<ProjectFile, ExportError> = Effect.gen(function* () {
      const resolved = yield* ensureBackend('projectFailed')
      yield* session.idle
      return yield* Effect.tryPromise({
        try: async () => {
          const state = session.snapshotSync(true)
          return {name: state.name, bytes: await assetBytes(await resolved.bundle(state))}
        },
        catch: cause => new ExportError({reason: 'projectFailed', cause}),
      })
    }).pipe(Effect.withSpan('Exporter.project'))

    return Exporter.of({file, game, project})
  })

export const layer = Layer.effect(Exporter, make())

export const layerWith = (backend: ExporterBackend) => Layer.effect(Exporter, make(backend))
