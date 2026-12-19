import {starter} from '../content/starter.ts'
import {dnaKind, readIdentity, fingerprint} from '../epic/identity-files.ts'
import {prepareEyeSurfaces} from '../portrait/eye-accessories.ts'
import {prepareHeadMaterials} from '../portrait/head-material.ts'
import {prepareMakeup} from '../portrait/makeup-material.ts'
import {prepareLookEyes} from '../portrait/eye-atlas.ts'
import {prepareEpicGroom} from '../hair-studio/epic-grooms.ts'
import {addGarmentPreset} from '../clothing/atelier.ts'
import {petiteCard} from '../survey/petite-fit.ts'
import {hasRegions} from '../head/regions.ts'
// Resolve immutable identity assets separately from the editable project.
// The body solver and pose engine reuse typed arrays on each frame.
import {calculate, getEngine, project, presetsFor, faceSettings} from './models.ts'
import {loadEpicPresets} from '../presets/epic.ts'
import {athleticKey, loadAthleticBody} from '../epic/definition.ts'
import {normalizeProject, getAsset, saveAsset, labelOf, nativeProject} from './storage.ts'
import {keepFrame} from '../studio/stage.ts'
import type {EngineRoot, EngineRuntime, EpicEngine, IdentityFile, PresetLibrary} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {AttachmentRef, BlendLayer, CreatorRoot, EditorState} from '../types/state.ts'
import type {FaceShape} from '../types/B06.ts'
import type {KeptFrame} from '../types/B11.ts'
import type {
  BlendingHost,
  BlendPreview,
  EpicRuntime,
  RuntimeBlendPlan,
  RuntimeHost,
  StageWithImports,
  StudioWithAsset,
} from '../types/H1.ts'

const clone = structuredClone
const slots = ['outer', 'bottom', 'head'] as const
const creatorSource = (file: IdentityFile | null | undefined, s: EditorState) =>
  s.engine === 'epic' &&
  (file?.kind === 'preset' ||
    file?.kind === 'archive' ||
    file?.kind === 'blend' ||
    s.attachments?.body?.format === 'creator-body' ||
    s.layers?.length > 0)
const adapt = (body: EngineRoot, file: IdentityFile | null | undefined): EngineRoot =>
  file ? ({...body, evaluate: file.evaluate} as EpicEngine) : body
const engineData: Record<string, Promise<EngineRuntime>> = {}
export async function engineFor(key: string, progress?: (fraction: number) => unknown): Promise<EngineRuntime> {
  if (!engineData[key])
    engineData[key] = (async () => {
      const root = await getEngine(key, progress)
      const [library, athletic] =
        key === 'epic'
          ? await Promise.all([loadEpicPresets(root as EpicEngine), loadAthleticBody(root as EpicEngine)])
          : [null, null]
      return {root, library, athletic}
    })().catch(e => {
      delete engineData[key]
      throw e
    })
  return engineData[key]
}
export function stateFor(
  id: string,
  engine: string,
  library: PresetLibrary | null,
  prev?: Pick<EditorState, 'pose'>,
): EditorState {
  const entry = engine === 'epic' && id?.startsWith('ue:') ? library!.get(id) : null
  if (!entry) {
    const state = project(id, engine)
    const body = starter.bodies.find(b => b.id === state.preset)
    if (body?.fit === 'petite') petiteCard(state, body)
    for (const id of body?.outfit ?? []) addGarmentPreset(state, id)
    return state
  }
  const state = nativeProject(entry, prev)
  state.targets = {...entry.savedTargets}
  if (Object.keys(state.targets).length) state.solved = Array.from(entry.raw)
  return state
}

function matching(a: AttachmentRef | null | undefined, b: AttachmentRef | null | undefined): boolean {
  return a?.id === b?.id && a?.fit === b?.fit
}
export function bindRuntime(ctx: RuntimeHost): void {
  const cache = new Map<string, unknown>()
  async function asset<T>(key: string, fn: () => T | Promise<T>): Promise<T> {
    if (cache.has(key)) return cache.get(key) as T
    const result = await fn()
    if (cache.size >= 10) cache.delete(cache.keys().next().value!)
    cache.set(key, result)
    return result
  }
  async function identity(s: EditorState, engine: EngineRuntime): Promise<IdentityFile | null> {
    if (s.engine !== 'epic') return null
    for (const kind of ['face', 'body']) {
      const meta = s.attachments[kind]
      if (!meta) continue
      const identity = await asset(kind + '/' + meta.id, async () =>
        readIdentity(
          engine.root as unknown as CreatorRoot,
          kind,
          (await getAsset(meta.id)) as Uint8Array<ArrayBuffer>,
          meta,
        ),
      )
      if (kind === 'body') return identity
    }
    if (s.preset.startsWith('ue:')) return asset(s.preset, () => engine.library!.load(s.preset))
    return null
  }
  // A fitted design can share its preset ID with an unfitted blend donor.
  const designKey = (id: string, raw?: number[] | null) => 'base/' + id + (raw ? '/' + JSON.stringify(raw) : '')
  async function baseFile(id: string, engine: EngineRuntime, sourceRaw?: number[] | null): Promise<IdentityFile> {
    if (id === athleticKey)
      return asset(id, async () => {
        if (!engine.athletic) throw Error('This blend requires the local Athletic body data.')
        const name = 'Athletic'
        const file = await readIdentity(
          engine.root as unknown as CreatorRoot,
          'body',
          engine.athletic as Uint8Array<ArrayBuffer>,
          {
            name,
            format: 'creator-body',
          },
        )
        return {...file, id, name}
      })
    if (id.startsWith('ue:')) return asset(id, () => engine.library!.load(id))
    if (id !== 'neutral' && !presetsFor('epic').includes(id)) throw Error('Unknown blend source')
    return asset(designKey(id, sourceRaw), () => {
      const {raw, x, positions, joints, rotations} = (engine.root as EpicEngine).designRest(id, sourceRaw)
      // Generated designs have no archive scale, seam or residual edits.
      // Only a pinned source needs evaluate(), with its exact saved raw vector.
      return {
        id,
        name: labelOf(id),
        kind: 'design',
        raw,
        prior: Array.from(x!),
        scale: 1,
        floor: true,
        restPositions: positions,
        restJoints: joints,
        restRotations: rotations,
        evaluate: (engine.root as EpicEngine).evaluate,
      }
    })
  }
  ctx.warmBlend = async keys => {
    const engine = ctx.runtime,
      state = ctx.s
    const donors: [string, (number[] | null)?][] = keys.map(id => [id])
    if (!ctx.file && !state.prior) donors.unshift([state.preset, state.sourceRaw])
    for (const [id, raw] of donors) {
      if (id.startsWith('ue:') || cache.has(designKey(id, raw))) continue
      // Yield between designs. If a gesture starts first, its plan will
      // finish preparation through the same asset cache.
      await new Promise(resolve => requestIdleCallback(resolve))
      if (ctx.s !== state || ctx.loading || ctx.pending || ctx.tab !== 'Body' || ctx.sub !== 'Blend') return
      await baseFile(id, engine, raw)
    }
  }
  // Sealing a layer affects editing only. Its geometry and saved pin anchor
  // are identical when it becomes the base of the next region gesture.
  const layerKey = (ops: BlendLayer[]) => JSON.stringify(ops.map(({sealed, ...op}) => op))
  const weighted = (op: BlendLayer, files: IdentityFile[]) =>
    op.sources.map((r, k) => ({file: files[k], weight: r.weight}))
  async function planBlend(s = ctx.s): Promise<RuntimeBlendPlan | null> {
    const e = ctx.runtime
    if (s.engine !== 'epic' || !s.layers?.length) return null
    if (s.layers.length > 40) throw Error('Too many body blend layers')
    const source =
      ctx.file && (!s.attachments.body || ctx.file.creatorState)
        ? ctx.file
        : !ctx.file && !s.prior
          ? await baseFile(s.preset, e, s.sourceRaw)
          : e.library!.fromFrame(
              calculate(adapt(e.root, ctx.file), {...s, solved: null, targets: {}, blend: {amount: 0}} as EditorState, {
                detail: {},
                clean: false,
                digits: null,
              }) as EpicFrame,
              {id: s.preset, name: s.name, head: s.head},
            )
    const masks = [...e.library!.groups, ...e.library!.regions]
    const layers: IdentityFile[][] = []
    for (const item of s.layers) {
      if (
        !masks.includes(item.region) ||
        !['Both', 'Shape', 'Skeleton'].includes(item.type) ||
        !item.sources?.length ||
        item.sources.length > 3
      )
        throw Error('Unrecognized regional blend')
      const files: IdentityFile[] = []
      for (const row of item.sources) {
        if (!Number.isFinite(row.weight) || row.weight < 0 || row.weight > 1) throw Error('Invalid blend weight')
        files.push(await baseFile(row.key, e))
      }
      layers.push(files)
    }
    const plan: RuntimeBlendPlan = {source, layers, anchors: []}
    const previous = ctx.layers
    if (previous?.source === source && previous.key === layerKey(s.layers.slice(0, -1))) {
      plan.prefix = {key: previous.key, file: previous.file!}
    }
    return plan
  }
  async function prepareBlend(s = ctx.s) {
    ctx.layers = await planBlend(s)
  }
  ctx.planBlend = planBlend
  function anchored(base: IdentityFile, op: BlendLayer, i: number): IdentityFile {
    if (op.anchor?.length !== 429 || !op.sources.some(r => r.weight > 0)) return base
    const {library, layers} = ctx as BlendingHost
    const prev = layers.anchors[i],
      anchor = JSON.stringify(op.anchor)
    if (prev?.base === base && prev.anchor === anchor) return prev.file
    const settings = {
      reference: true,
      bodyStateOnly: true,
      solved: op.anchor,
      prior: base.prior,
      sourceRaw: Array.from(base.raw),
      head: base.head,
    }
    const frame = base.evaluate({}, 'a', settings)
    const file = library.fromFrame(frame, {
      id: base.id,
      name: base.name,
      scale: base.scale,
      faceId: base.faceId,
      head: base.head,
    })
    layers.anchors[i] = {base, anchor, file}
    return file
  }
  function blendBase(): IdentityFile {
    const {s, library, layers} = ctx as BlendingHost
    // Retain just the input to the moving layer, not every full LOD 0 mesh.
    const prior = s.layers.slice(0, -1),
      key = layerKey(prior)
    if (layers.prefix?.key !== key) {
      let file = layers.source
      for (const [i, op] of prior.entries()) {
        file = library.blend(anchored(file, op, i), weighted(op, layers.layers[i]), op)
      }
      layers.prefix = {key, file}
    }
    return layers.prefix.file
  }
  function blended(): IdentityFile | null | undefined {
    const {s, library, file, layers} = ctx as BlendingHost
    if (!layers || !s.layers?.length) return file
    const key = layerKey(s.layers)
    if (layers.key !== key) {
      const last = s.layers.at(-1)!
      layers.lastBase = anchored(blendBase(), last, s.layers.length - 1)
      layers.file = library.blend(layers.lastBase, weighted(last, layers.layers.at(-1)!), last)
      layers.key = key
    }
    return layers.file === layers.source ? file : layers.file
  }
  function startBlendPreview(preview: BlendPreview, base: IdentityFile, file: IdentityFile, frame: EpicFrame): void {
    const {library, layers, s} = ctx as BlendingHost
    preview.render = library.previewBlend(base, file, frame, layers.layers.at(-1)!, s.layers.at(-1)!, s.bodyDelta ?? 1)
    preview.plan = layers
  }
  ctx.presetChoices = () => presetsFor(ctx.s.engine).map(key => [key, labelOf(key)])
  ctx.blendChoices = () =>
    ctx.runtime.athletic ? [[athleticKey, 'Athletic'], ...ctx.presetChoices()] : ctx.presetChoices()
  ctx.prepareBlend = prepareBlend
  ctx.openIdentity = async s => {
    const engine = await engineFor(s.engine)
    const file = await identity(s, engine)
    if (s.engine === 'epic' && s.detail?.muscleDefinition && !engine.athletic)
      throw Error('This project requires the local Athletic body data.')
    await Promise.all([
      prepareEyeSurfaces(s.look),
      prepareLookEyes(s.look),
      prepareMakeup(s.look.creatorMakeup),
      prepareEpicGroom(s.look.groom?.cut),
      s.engine === 'epic' ? prepareHeadMaterials() : null,
    ])
    if (hasRegions(s.head as FaceShape) || creatorSource(file, s))
      await (engine.root as EpicEngine).head?.enableCreator()
    ctx.s = s
    ctx.runtime = engine
    ctx.library = engine.library
    ctx.file = file
    ctx.body = adapt(engine.root, file)
    ctx.fixed = !s.parametric && !!(file?.kind === 'fixed' || file?.fixed || file?.info?.fixed)
    await prepareBlend(s)
  }
  ctx.fitIdentity = (
    follow = false,
    s = ctx.s,
    {inspectTeeth = false, bodyStateOnly = false, measurementPreview, posePreview, blendPreview} = {},
  ) => {
    const last = s.layers?.at(-1)
    const live =
      blendPreview &&
      ctx.layers &&
      !last?.pair &&
      (blendPreview.plan === ctx.layers || last?.sources.some(x => x.weight > 0)) &&
      !bodyStateOnly &&
      !s.solved &&
      !Object.keys(s.targets).length
    if (live && blendPreview.initial && !blendPreview.plan && (s.bodyDelta ?? 1) === 1) {
      // A marker adds a new layer over the displayed body. Its existing
      // sculpt and pose already give us the zero-weight reference frame.
      const initial = blendPreview.initial
      let base = blendBase()
      if (last!.anchor && base.kind === 'design') {
        const raw = Float32Array.from(last!.anchor)
        const {positions, joints} = (ctx.runtime.root as EpicEngine).fitter.evaluate({raw})
        base = {...base, raw, restPositions: positions, restJoints: joints}
      }
      if ((!last!.anchor || base.kind === 'design') && base.raw.every((v, i) => v === initial.raw[i])) {
        startBlendPreview(blendPreview, base, base, initial)
      }
    }
    if (live && blendPreview.plan === ctx.layers) {
      return calculate({evaluate: (_, id, opts) => blendPreview.render(last!.sources, id, opts)} as EpicEngine, s)
    }
    const result = blended()
    ctx.activeFile = result
    const body = adapt(ctx.runtime.root, result)
    const coupledFace = !bodyStateOnly && !!s.head && creatorSource(result, s) && (body as EpicEngine).head?.direct
    const opts = {continueFit: follow, inspectTeeth, coupledFace, bodyStateOnly, measurementPreview, posePreview}
    if (result && result !== ctx.file) {
      Object.assign(opts, {prior: result.prior, sourceRaw: Array.from(result.raw), blend: {amount: 0}})
    }
    const frame = calculate(body, s, opts)
    if (live) startBlendPreview(blendPreview, ctx.layers!.lastBase!, result!, frame as EpicFrame)
    return frame
  }
  // @ts-expect-error types/context.ts declares rangeTable rows as RangeEndpoints; the native table rows hold only min and max
  ctx.rangeTable = () => {
    if (ctx.s.engine !== 'epic') return []
    if (!ctx.activeFile) return (ctx.body as EpicEngine).native!.ranges(ctx.s.ranges)
    return (ctx.body as EpicEngine).native!.ranges({
      ...ctx.s.ranges,
      scale: ctx.activeFile.scale || 1,
      height: ((ctx.model as EpicFrame).creatorValues || (ctx.model as EpicFrame).values)[0],
      target: ctx.s.targets[0],
    })
  }
  ctx.restoreAssets = async () => {
    await ctx.stage.figure.surface.overrides.restore(
      ctx.s.attachments,
      getAsset,
      ctx.stage.renderer.capabilities.maxTextureSize,
    )
    const hair = ctx.stage.figure.studio as StudioWithAsset | null | undefined,
      item = ctx.s.attachments.groom
    if (hair && hair.assetId !== item?.id) hair.attach(item?.id, item ? await getAsset(item.id) : null)
    const wardrobe = ctx.stage.figure.wardrobe
    if (!wardrobe) return
    const active = ((ctx.stage as StageWithImports).imports ??= {})
    for (const slot of slots) {
      const file = ctx.s.attachments[slot]
      if (matching(active[slot], file)) continue
      if (file)
        await wardrobe.importGLB(await getAsset(file.id), {
          slot,
          fit: (file.fit as 'anchor' | 'auto' | undefined) || 'auto',
        })
      else wardrobe.removeImport(slot)
      active[slot] = file ? clone(file) : null
    }
  }
  ctx.compareFrame = async id => {
    const engine = ctx.runtime
    const other = stateFor(id === athleticKey ? 'neutral' : id, ctx.s.engine, ctx.library, ctx.s)
    Object.assign(other, {
      pose: ctx.s.pose,
      amount: ctx.s.amount,
      correctives: ctx.s.correctives,
      angles: ctx.s.angles,
      translations: ctx.s.translations,
      poseOffsets: ctx.s.poseOffsets,
      poseGround: ctx.s.poseGround,
      keepRootHeight: ctx.s.keepRootHeight,
    })
    const file = id === athleticKey ? await baseFile(id, engine) : await identity(other, engine)
    await Promise.all([prepareLookEyes(other.look), prepareMakeup(other.look.creatorMakeup)])
    if (hasRegions(other.head as FaceShape) || creatorSource(file, other))
      await (engine.root as EpicEngine).head?.enableCreator()
    const model = keepFrame(
      calculate(adapt(engine.root, file), other, {coupledFace: creatorSource(file, other)}) as unknown as KeptFrame,
    )
    const look = {...other.look, clothing: ctx.s.look.clothing, shade: ctx.s.look.shade}
    return {model, look, label: labelOf(id)}
  }
  ctx.importCreatorState = async (file, bytes, kind) => {
    const {root: b} = (await engineFor('epic')) as EpicRuntime
    const {applyParts} = await import('./preset-parts.ts')
    const id = await fingerprint(bytes),
      meta = {id, name: file.name, format: 'creator-' + kind}
    const source = project('neutral'),
      previous = ctx.s.engine === 'epic' ? ctx.snapshot() : project('neutral')
    const face = kind === 'face'
    const result = await asset(kind + '/' + id, () => readIdentity(b as unknown as CreatorRoot, kind, bytes, meta))
    if (face) {
      source.head = {...result.head, teeth: previous.head.teeth, lashes: previous.head.lashes}
    } else {
      source.prior = Array.from(result.prior)
      source.sourceRaw = Array.from(result.raw)
      source.bodyDelta = result.creatorState.delta
      source.targets = {...result.savedTargets}
      if (Object.keys(source.targets).length) source.solved = Array.from(result.raw)
    }
    source.attachments[kind] = await saveAsset(bytes, file.name, {format: 'creator-' + kind})
    const state = applyParts(previous, source, face ? 'head' : 'body')
    const count = face ? b.head!.markers(source.head).length : Object.keys(source.targets).length
    return {
      state,
      tab: face ? 'Face' : 'Body',
      message: result.name + ' · ' + count + (face ? ' landmarks' : ' pinned targets'),
    }
  }
  ctx.importDNA = async (file, bytes, metadata) => {
    const {root: b, library} = (await engineFor('epic')) as EpicRuntime
    const type = await dnaKind(bytes)
    const result = await asset(type + '/' + metadata.id, () => readIdentity(b as unknown as CreatorRoot, type, bytes))
    if (type === 'face') {
      const state = ctx.s.engine === 'epic' ? ctx.snapshot() : project('neutral')
      state.head = {...faceSettings(), ...result.head}
      state.attachments.face = metadata
      return {state, tab: 'Face', message: 'Face loaded · ' + result.name}
    }
    const state = result.state ? normalizeProject(result.state, library) : project('neutral')
    if (!result.state) {
      state.name = result.name || file.name.slice(0, -4)
      state.prior = Array.from(result.prior)
      state.pose = 'a'
      state.head = faceSettings()
    }
    state.attachments.body = metadata
    for (const slot of slots) if (state.look[slot] === 'custom') state.look[slot] = 'none'
    return {
      state,
      tab: 'Body',
      message: result.info.posed
        ? 'Posed DNA loaded · scan pose is the bind pose'
        : 'Body loaded · ' + result.info.lods + ' LODs',
    }
  }
}
