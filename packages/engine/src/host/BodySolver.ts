import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import type {
  EngineKey,
  EngineRoot,
  EngineRuntime as LoadedRuntime,
  EpicEngine,
  IdentityFile,
  PresetLibrary,
  RangeBounds,
} from '../types/engine.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {FaceShape} from '../types/head.ts'
import type {BlendPreview, CalculateExtra, RuntimeBlendPlan, RuntimeFitOptions} from '../types/app.ts'
import type {AttachmentRef, BlendLayer, CreatorRoot, EditorState} from '../types/state.ts'
import * as AssetStore from './AssetStore.ts'
import * as EngineRuntime from './EngineRuntime.ts'

const IDENTITY_CACHE_CAPACITY = 10

export type IdentityErrorReason =
  | 'athleticMissing'
  | 'tooManyBlendLayers'
  | 'invalidBlend'
  | 'invalidBlendWeight'
  | 'unknownBlendSource'
  | 'prepareFailed'
  | 'readFailed'

export class IdentityError extends Schema.TaggedError<IdentityError>()('IdentityError', {
  reason: Schema.Literals([
    'athleticMissing',
    'tooManyBlendLayers',
    'invalidBlend',
    'invalidBlendWeight',
    'unknownBlendSource',
    'prepareFailed',
    'readFailed',
  ]),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'athleticMissing':
        return 'This project requires the local Athletic body data.'
      case 'tooManyBlendLayers':
        return 'Too many body blend layers'
      case 'invalidBlend':
        return 'Unrecognized regional blend'
      case 'invalidBlendWeight':
        return 'Invalid blend weight'
      case 'unknownBlendSource':
        return 'Unknown blend source'
      case 'prepareFailed':
        return 'Cannot prepare character identity assets.'
      case 'readFailed':
        return 'Cannot read character identity file.'
    }
  }
}

export interface SolvedIdentity {
  readonly engine: EngineKey
  readonly runtime: LoadedRuntime
  readonly library: PresetLibrary | null
  readonly file: IdentityFile | null
  readonly body: EngineRoot
  readonly fixed: boolean
  blendPlan: RuntimeBlendPlan | null
  activeFile: IdentityFile | null | undefined
}

export interface SolveOptions extends RuntimeFitOptions {
  readonly follow?: boolean | undefined
}

export interface BodySolverBackend {
  readonly athleticKey: string
  readonly calculate: (body: EngineRoot, state: EditorState, extra?: CalculateExtra) => BodyFrame
  readonly presetsFor: (engine: string) => readonly string[]
  readonly labelOf: (id: string) => string
  readonly hasRegions: (head: FaceShape) => boolean
  readonly readIdentity: (
    root: CreatorRoot,
    kind: string,
    bytes: Uint8Array<ArrayBuffer>,
    meta?: Partial<AttachmentRef>,
  ) => Promise<IdentityFile>
  readonly prepareLook: (state: EditorState) => Promise<void>
  readonly measurements: (ctx: {
    body: EngineRoot
    s: EditorState
    model: BodyFrame | undefined
    bounds: Record<string, {min: number; max: number} | undefined>
  }) => string
}

export class BodySolver extends Context.Service<
  BodySolver,
  {
    readonly open: (
      state: EditorState,
      previousPlan?: RuntimeBlendPlan | null,
    ) => Effect.Effect<
      SolvedIdentity,
      IdentityError | AssetStore.AssetMissing | AssetStore.AttachmentError | EngineRuntime.EngineLoadError
    >
    readonly planBlend: (
      identity: Pick<SolvedIdentity, 'runtime' | 'file'>,
      state: EditorState,
      previousPlan?: RuntimeBlendPlan | null,
    ) => Effect.Effect<RuntimeBlendPlan | null, IdentityError>
    readonly prepareBlend: (identity: SolvedIdentity, state: EditorState) => Effect.Effect<void, IdentityError>
    readonly solve: (identity: SolvedIdentity, state: EditorState, options?: SolveOptions) => BodyFrame
    readonly ranges: (identity: SolvedIdentity, state: EditorState, frame?: BodyFrame) => RangeBounds[]
    readonly measurements: (
      identity: SolvedIdentity,
      state: EditorState,
      frame: BodyFrame | undefined,
      bounds: RangeBounds[],
    ) => string
    readonly presetChoices: (engine: EngineKey) => [key: string, label: string][]
    readonly blendChoices: (runtime: LoadedRuntime, engine: EngineKey) => [key: string, label: string][]
  }
>()('exh/engine/BodySolver') {}

function creatorSource(file: IdentityFile | null | undefined, state: EditorState): boolean {
  return (
    state.engine === 'epic' &&
    (file?.kind === 'preset' ||
      file?.kind === 'archive' ||
      file?.kind === 'blend' ||
      state.attachments?.body?.format === 'creator-body' ||
      state.layers?.length > 0)
  )
}

function adapt(body: EngineRoot, file: IdentityFile | null | undefined): EngineRoot {
  return file ? ({...body, evaluate: file.evaluate} as EpicEngine) : body
}

function designKey(id: string, raw?: number[] | null): string {
  return 'base/' + id + (raw ? '/' + JSON.stringify(raw) : '')
}

function layerKey(ops: BlendLayer[]): string {
  return JSON.stringify(ops.map(({sealed: _sealed, ...op}) => op))
}

function weighted(op: BlendLayer, files: IdentityFile[]) {
  return op.sources.map((row, index) => ({file: files[index]!, weight: row.weight}))
}

async function loadDefaultBackend(): Promise<BodySolverBackend> {
  const [
    modelsMod,
    storageMod,
    definitionMod,
    regionsMod,
    identityFilesMod,
    eyeAccessoriesMod,
    eyeAtlasMod,
    headMaterialMod,
    makeupMaterialMod,
    epicGroomsMod,
    exportMod,
  ] = await Promise.all([
    import('../app/models.ts'),
    import('../app/storage.ts'),
    import('../epic/definition.ts'),
    import('../head/regions.ts'),
    import('../epic/identity-files.ts'),
    import('../portrait/eye-accessories.ts'),
    import('../portrait/eye-atlas.ts'),
    import('../portrait/head-material.ts'),
    import('../portrait/makeup-material.ts'),
    import('../hair-studio/epic-grooms.ts'),
    import('../app/export.ts'),
  ])
  return {
    athleticKey: definitionMod.athleticKey,
    calculate: (body, state, extra) => modelsMod.calculate(body, state, extra),
    presetsFor: engine => modelsMod.presetsFor(engine),
    labelOf: id => storageMod.labelOf(id),
    hasRegions: head => regionsMod.hasRegions(head),
    readIdentity: (root, kind, bytes, meta) => identityFilesMod.readIdentity(root, kind, bytes, meta),
    async prepareLook(state) {
      await Promise.all([
        eyeAccessoriesMod.prepareEyeSurfaces(state.look),
        eyeAtlasMod.prepareLookEyes(state.look),
        makeupMaterialMod.prepareMakeup(state.look.creatorMakeup),
        epicGroomsMod.prepareEpicGroom(state.look.groom?.cut),
        state.engine === 'epic' ? headMaterialMod.prepareHeadMaterials() : null,
      ])
    },
    measurements: ctx => exportMod.measurements(ctx),
  }
}

const make = (providedBackend?: BodySolverBackend) =>
  Effect.gen(function* () {
    const engineRuntime = yield* EngineRuntime.EngineRuntime
    const assets = yield* AssetStore.AssetStore

    let backend: BodySolverBackend | undefined = providedBackend
    const identityCache = new Map<string, IdentityFile>()

    const ensureBackend = Effect.fn('BodySolver.ensureBackend')(function* () {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new IdentityError({reason: 'prepareFailed', cause}),
      })
      backend = loaded
      return loaded
    })

    const cachedIdentity = <E>(
      key: string,
      load: () => Effect.Effect<IdentityFile, E>,
    ): Effect.Effect<IdentityFile, E> =>
      Effect.gen(function* () {
        const existing = identityCache.get(key)
        if (existing) return existing
        const loaded = yield* load()
        if (identityCache.size >= IDENTITY_CACHE_CAPACITY) {
          const oldest = identityCache.keys().next().value
          if (oldest !== undefined) identityCache.delete(oldest)
        }
        identityCache.set(key, loaded)
        return loaded
      })

    const resolveIdentity = (
      state: EditorState,
      runtime: LoadedRuntime,
      resolvedBackend: BodySolverBackend,
    ): Effect.Effect<IdentityFile | null, IdentityError | AssetStore.AssetMissing | AssetStore.AttachmentError> =>
      Effect.gen(function* () {
        if (state.engine !== 'epic') return null
        for (const kind of ['face', 'body'] as const) {
          const meta = state.attachments[kind]
          if (!meta) continue
          const file = yield* cachedIdentity(kind + '/' + meta.id, () =>
            Effect.gen(function* () {
              const bytes = yield* assets.get(meta.id)
              return yield* Effect.tryPromise({
                try: () => resolvedBackend.readIdentity(runtime.root as CreatorRoot, kind, bytes, meta),
                catch: cause => new IdentityError({reason: 'readFailed', cause}),
              })
            }),
          )
          if (kind === 'body') return file
        }
        if (state.preset.startsWith('ue:') && runtime.library) {
          const library = runtime.library
          return yield* cachedIdentity(state.preset, () =>
            Effect.tryPromise({
              try: () => library.load(state.preset),
              catch: cause => new IdentityError({reason: 'readFailed', cause}),
            }),
          )
        }
        return null
      })

    const baseFile = (
      id: string,
      runtime: LoadedRuntime,
      resolvedBackend: BodySolverBackend,
      sourceRaw?: number[] | null,
    ): Effect.Effect<IdentityFile, IdentityError> =>
      Effect.gen(function* () {
        if (id === resolvedBackend.athleticKey) {
          return yield* cachedIdentity(id, () =>
            Effect.gen(function* () {
              if (!runtime.athletic) {
                return yield* Effect.fail(
                  new IdentityError({reason: 'athleticMissing', cause: Error('Athletic data missing')}),
                )
              }
              const athleticBytes = runtime.athletic as Uint8Array<ArrayBuffer>
              const name = 'Athletic'
              const file = yield* Effect.tryPromise({
                try: () =>
                  resolvedBackend.readIdentity(runtime.root as CreatorRoot, 'body', athleticBytes, {
                    name,
                    format: 'creator-body',
                  }),
                catch: cause => new IdentityError({reason: 'readFailed', cause}),
              })
              return {...file, id, name}
            }),
          )
        }
        if (id.startsWith('ue:') && runtime.library) {
          const library = runtime.library
          return yield* cachedIdentity(id, () =>
            Effect.tryPromise({
              try: () => library.load(id),
              catch: cause => new IdentityError({reason: 'readFailed', cause}),
            }),
          )
        }
        if (id !== 'neutral' && !resolvedBackend.presetsFor('epic').includes(id)) {
          return yield* Effect.fail(new IdentityError({reason: 'unknownBlendSource', cause: Error(id)}))
        }
        return yield* cachedIdentity(designKey(id, sourceRaw), () =>
          Effect.try({
            try: () => {
              const epicRoot = runtime.root as EpicEngine
              const {raw, x, positions, joints, rotations} = epicRoot.designRest(id, sourceRaw)
              return {
                id,
                name: resolvedBackend.labelOf(id),
                kind: 'design',
                raw,
                prior: Array.from(x ?? []),
                scale: 1,
                floor: true,
                restPositions: positions,
                restJoints: joints,
                restRotations: rotations,
                evaluate: (targets, pose, extra) => epicRoot.evaluate(targets, pose, extra),
              } as IdentityFile
            },
            catch: cause => new IdentityError({reason: 'readFailed', cause}),
          }),
        )
      })

    const planBlendWith = (
      identity: Pick<SolvedIdentity, 'runtime' | 'file'>,
      state: EditorState,
      resolvedBackend: BodySolverBackend,
      previousPlan?: RuntimeBlendPlan | null,
    ): Effect.Effect<RuntimeBlendPlan | null, IdentityError> =>
      Effect.gen(function* () {
        const runtime = identity.runtime
        if (state.engine !== 'epic' || !state.layers?.length) return null
        if (state.layers.length > 40) {
          return yield* Effect.fail(new IdentityError({reason: 'tooManyBlendLayers', cause: undefined}))
        }
        const library = runtime.library
        if (!library) {
          return yield* Effect.fail(new IdentityError({reason: 'invalidBlend', cause: Error('Library missing')}))
        }

        const source: IdentityFile =
          identity.file && (!state.attachments.body || identity.file.creatorState)
            ? identity.file
            : !identity.file && !state.prior
              ? yield* baseFile(state.preset, runtime, resolvedBackend, state.sourceRaw)
              : library.fromFrame(
                  resolvedBackend.calculate(
                    adapt(runtime.root, identity.file),
                    {...state, solved: null, targets: {}, blend: {amount: 0}} as EditorState,
                    {detail: {}, clean: false, digits: null},
                  ) as EpicFrame,
                  {id: state.preset, name: state.name, head: state.head},
                )

        const masks = [...library.groups, ...library.regions]
        const layers: IdentityFile[][] = []
        for (const item of state.layers) {
          if (
            !masks.includes(item.region) ||
            !['Both', 'Shape', 'Skeleton'].includes(item.type) ||
            !item.sources?.length ||
            item.sources.length > 3
          ) {
            return yield* Effect.fail(new IdentityError({reason: 'invalidBlend', cause: undefined}))
          }
          const files: IdentityFile[] = []
          for (const row of item.sources) {
            if (!Number.isFinite(row.weight) || row.weight < 0 || row.weight > 1) {
              return yield* Effect.fail(new IdentityError({reason: 'invalidBlendWeight', cause: undefined}))
            }
            files.push(yield* baseFile(row.key, runtime, resolvedBackend))
          }
          layers.push(files)
        }

        const plan: RuntimeBlendPlan = {source, layers, anchors: []}
        if (
          previousPlan?.source === source &&
          previousPlan.key === layerKey(state.layers.slice(0, -1)) &&
          previousPlan.file
        ) {
          plan.prefix = {key: previousPlan.key, file: previousPlan.file}
        }
        return plan
      })

    const planBlend = Effect.fn('BodySolver.planBlend')(function* (
      identity: Pick<SolvedIdentity, 'runtime' | 'file'>,
      state: EditorState,
      previousPlan?: RuntimeBlendPlan | null,
    ) {
      const resolvedBackend = yield* ensureBackend()
      return yield* planBlendWith(identity, state, resolvedBackend, previousPlan)
    })

    const prepareBlend = Effect.fn('BodySolver.prepareBlend')(function* (identity: SolvedIdentity, state: EditorState) {
      const resolvedBackend = yield* ensureBackend()
      identity.blendPlan = yield* planBlendWith(identity, state, resolvedBackend, identity.blendPlan)
    })

    const open = Effect.fn('BodySolver.open')(function* (state: EditorState, previousPlan?: RuntimeBlendPlan | null) {
      const engineKey: EngineKey = state.engine === 'momentum' ? 'momentum' : 'epic'
      const runtime = yield* engineRuntime.load(engineKey)
      const resolvedBackend = yield* ensureBackend()
      const file = yield* resolveIdentity(state, runtime, resolvedBackend)

      if (state.engine === 'epic' && state.detail?.muscleDefinition && !runtime.athletic) {
        return yield* Effect.fail(new IdentityError({reason: 'athleticMissing', cause: Error('Athletic data missing')}))
      }

      yield* Effect.tryPromise({
        try: async () => {
          await resolvedBackend.prepareLook(state)
          if (resolvedBackend.hasRegions(state.head as unknown as FaceShape) || creatorSource(file, state)) {
            await (runtime.root as EpicEngine).head?.enableCreator()
          }
        },
        catch: cause => new IdentityError({reason: 'prepareFailed', cause}),
      })

      const body = adapt(runtime.root, file)
      const fixed = !state.parametric && Boolean(file?.kind === 'fixed' || file?.fixed || file?.info?.fixed)
      const blendPlan = yield* planBlendWith({runtime, file}, state, resolvedBackend, previousPlan)

      return {
        engine: engineKey,
        runtime,
        library: runtime.library,
        file,
        body,
        fixed,
        blendPlan,
        activeFile: file,
      } satisfies SolvedIdentity
    })

    function anchored(identity: SolvedIdentity, base: IdentityFile, op: BlendLayer, index: number): IdentityFile {
      if (op.anchor?.length !== 429 || !op.sources.some(r => r.weight > 0)) return base
      const layers = identity.blendPlan
      const library = identity.library
      if (!layers || !library) return base
      const prev = layers.anchors[index]
      const anchor = JSON.stringify(op.anchor)
      if (prev?.base === base && prev.anchor === anchor) return prev.file
      const settings = {
        reference: true,
        bodyStateOnly: true,
        solved: op.anchor,
        ...(base.prior !== undefined ? {prior: base.prior} : {}),
        sourceRaw: Array.from(base.raw),
        ...(base.head !== undefined ? {head: base.head} : {}),
      }
      const frame = base.evaluate({}, 'a', settings)
      const file = library.fromFrame(frame, {
        id: base.id,
        name: base.name,
        ...(base.scale !== undefined ? {scale: base.scale} : {}),
        ...(base.faceId !== undefined ? {faceId: base.faceId} : {}),
        ...(base.head !== undefined ? {head: base.head} : {}),
      })
      layers.anchors[index] = {base, anchor, file}
      return file
    }

    function blendBase(identity: SolvedIdentity, state: EditorState): IdentityFile {
      const layers = identity.blendPlan!
      const library = identity.library as unknown as {
        blend: (base: IdentityFile, sources: {file: IdentityFile; weight: number}[], op: BlendLayer) => IdentityFile
      }
      const prior = state.layers.slice(0, -1)
      const key = layerKey(prior)
      if (layers.prefix?.key !== key) {
        let file = layers.source
        for (const [index, op] of prior.entries()) {
          const donorFiles = layers.layers[index]
          if (donorFiles) {
            file = library.blend(anchored(identity, file, op, index), weighted(op, donorFiles), op)
          }
        }
        layers.prefix = {key, file}
      }
      return layers.prefix.file
    }

    function blended(identity: SolvedIdentity, state: EditorState): IdentityFile | null | undefined {
      const layers = identity.blendPlan
      if (!layers || !state.layers?.length) return identity.file
      const key = layerKey(state.layers)
      if (layers.key !== key) {
        const last = state.layers.at(-1)
        const lastDonors = layers.layers.at(-1)
        if (last && lastDonors && identity.library) {
          const library = identity.library as unknown as {
            blend: (base: IdentityFile, sources: {file: IdentityFile; weight: number}[], op: BlendLayer) => IdentityFile
          }
          layers.lastBase = anchored(identity, blendBase(identity, state), last, state.layers.length - 1)
          layers.file = library.blend(layers.lastBase, weighted(last, lastDonors), last)
          layers.key = key
        }
      }
      return layers.file === layers.source ? identity.file : layers.file
    }

    function startBlendPreview(
      identity: SolvedIdentity,
      state: EditorState,
      preview: BlendPreview,
      base: IdentityFile,
      file: IdentityFile,
      frame: EpicFrame,
    ): void {
      const layers = identity.blendPlan
      const lastLayer = state.layers.at(-1)
      const lastDonors = layers?.layers.at(-1)
      if (!layers || !lastLayer || !lastDonors || !identity.library) return
      const library = identity.library as unknown as {
        previewBlend: (
          base: IdentityFile,
          file: IdentityFile,
          frame: EpicFrame,
          donors: IdentityFile[],
          op: BlendLayer,
          strength: number,
        ) => BlendPreview['render']
      }
      preview.render = library.previewBlend(base, file, frame, lastDonors, lastLayer, state.bodyDelta ?? 1)
      preview.plan = layers
    }

    // Synchronous hot path: zero Effect wrapper or extra allocations per frame.
    const solve = (identity: SolvedIdentity, state: EditorState, options: SolveOptions = {}): BodyFrame => {
      if (!backend) throw Error('BodySolver.open must complete before solve().')
      const {
        follow = false,
        inspectTeeth = false,
        bodyStateOnly = false,
        measurementPreview,
        posePreview,
        blendPreview,
      } = options
      const last = state.layers?.at(-1)
      const live = Boolean(
        blendPreview &&
        identity.blendPlan &&
        !last?.pair &&
        (blendPreview.plan === identity.blendPlan || last?.sources.some(x => x.weight > 0)) &&
        !bodyStateOnly &&
        !state.solved &&
        !Object.keys(state.targets).length,
      )
      if (live && blendPreview?.initial && !blendPreview.plan && (state.bodyDelta ?? 1) === 1 && last) {
        const initial = blendPreview.initial
        let base = blendBase(identity, state)
        if (last.anchor && base.kind === 'design') {
          const raw = Float32Array.from(last.anchor)
          const {positions, joints} = (identity.runtime.root as EpicEngine).fitter.evaluate({raw})
          base = {...base, raw, restPositions: positions, restJoints: joints}
        }
        if ((!last.anchor || base.kind === 'design') && base.raw.every((v, i) => v === initial.raw[i])) {
          startBlendPreview(identity, state, blendPreview, base, base, initial)
        }
      }
      if (live && blendPreview && blendPreview.plan === identity.blendPlan && last) {
        return backend.calculate(
          {evaluate: (_, id, opts) => blendPreview.render(last.sources, id, opts)} as EpicEngine,
          state,
        )
      }
      const result = blended(identity, state)
      identity.activeFile = result
      const body = adapt(identity.runtime.root, result)
      const coupledFace =
        !bodyStateOnly && !!state.head && creatorSource(result, state) && (body as EpicEngine).head?.direct
      const extra: CalculateExtra = {
        continueFit: follow,
        inspectTeeth,
        coupledFace,
        bodyStateOnly,
        ...(measurementPreview !== undefined ? {measurementPreview} : {}),
        ...(posePreview !== undefined ? {posePreview} : {}),
      }
      if (result && result !== identity.file) {
        Object.assign(extra, {prior: result.prior, sourceRaw: Array.from(result.raw), blend: {amount: 0}})
      }
      const frame = backend.calculate(body, state, extra)
      if (live && blendPreview && identity.blendPlan?.lastBase && result) {
        startBlendPreview(identity, state, blendPreview, identity.blendPlan.lastBase, result, frame as EpicFrame)
      }
      return frame
    }

    const ranges = (identity: SolvedIdentity, state: EditorState, frame?: BodyFrame): RangeBounds[] => {
      if (state.engine !== 'epic') return []
      const native = (identity.body as EpicEngine).native
      if (!native) return []
      if (!identity.activeFile) return native.ranges(state.ranges)
      const epicFrame = frame as EpicFrame | undefined
      const values = epicFrame?.creatorValues ?? epicFrame?.values
      const height = values?.[0]
      const target = state.targets[0]
      return native.ranges({
        ...state.ranges,
        scale: identity.activeFile.scale || 1,
        ...(height !== undefined ? {height} : {}),
        ...(target !== undefined ? {target} : {}),
      })
    }

    const measurements = (
      identity: SolvedIdentity,
      state: EditorState,
      frame: BodyFrame | undefined,
      bounds: RangeBounds[],
    ): string => {
      if (!backend) throw Error('BodySolver.open must complete before measurements().')
      const boundsRecord: Record<string, {min: number; max: number} | undefined> = {}
      for (const [index, entry] of bounds.entries()) {
        if (entry) boundsRecord[String(index)] = entry
      }
      return backend.measurements({body: identity.body, s: state, model: frame, bounds: boundsRecord})
    }

    const presetChoices = (engine: EngineKey): [key: string, label: string][] => {
      if (!backend) return []
      return backend.presetsFor(engine).map(key => [key, backend!.labelOf(key)])
    }

    const blendChoices = (runtime: LoadedRuntime, engine: EngineKey): [key: string, label: string][] => {
      const choices = presetChoices(engine)
      if (!backend || !runtime.athletic) return choices
      return [[backend.athleticKey, 'Athletic'], ...choices]
    }

    return BodySolver.of({
      open,
      planBlend,
      prepareBlend,
      solve,
      ranges,
      measurements,
      presetChoices,
      blendChoices,
    })
  })

export const layer = Layer.effect(BodySolver, make())

export const layerWith = (backend: BodySolverBackend) => Layer.effect(BodySolver, make(backend))
