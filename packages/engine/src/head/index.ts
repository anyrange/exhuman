import {pinnedVertices} from './sculpt.ts'
import {createCoupling} from './coupling.ts'
import {createWeld} from './weld.ts'
import {headFrame as frame} from './projection.ts'
import {shapeCrowns, styleSmile} from './dental-identity.ts'
import {toothWeights} from './teeth.ts'
import {dentalChannels, dentalParameters} from './dental.ts'
import {neckBlend} from './neck.ts'
import {createSupport} from './support.ts'
import {jawFit} from './jaw.ts'
import {smileCorrective} from './smile.ts'
import {createRegions, applyTransformEdit} from './regions.ts'
import {bindFaceModel} from '../conform/face-projection.ts'
import {createDmt} from './dmt.ts'
import {enableHandleMath} from './handle-math.ts'
import {makeStrokeTool} from './strokes.ts'
import {ocularFit} from './ocular.ts'
import {meshCurve} from './curves.ts'
import {precisionLayer, lidClosure} from './precision.ts'
import {agedFace} from './age.ts'
import {smoothingLayer} from './smoothing.ts'
import {createAnatomy} from './anatomy.ts'
import {readHead, HEAD, JOINTS, LEFT, RIGHT, LIDS} from './archive.ts'
import {readLibrary, registerNeutral as storeNeutral, nativeIdentity, importedNeutral} from './library.ts'
import {markerSet, measurements} from './landmarks.ts'
import {createIdentity, shapeDelta, registerPreset} from './identity.ts'
import {createRelief} from './relief.ts'
import {browMechanics, browMuscles} from './brow-muscles.ts'
import {createTissue} from './tissue/index.ts'
import {createRig, expressionMap, fittedBind, evaluateChannels} from './rig.ts'
import {
  controls,
  expressions,
  expressionPresets,
  allExpressionPresets,
  lashes,
  teethControls,
  presets,
  allPresets,
} from './catalog.ts'
import type {HeadFrame} from '../types/frame.ts'
import type {Affine3x4} from '../types/rig.ts'
import type {EncodedFace, FaceDatabase, FaceStateRecord, HeadSettings} from '../types/state.ts'
import type {
  AppliedHead,
  EyeSocket,
  FaceShape,
  FieldState,
  HeadArchive,
  HeadPicker,
  HeadPreviewState,
  HeadRecipe,
  HeadRegions,
  HeadBinding,
  HeadNeutral,
  HeadRest,
  HeadRuntimeApi,
  HeadSource,
  HeadWeld,
  ImportedEntry,
  LoadHeadOptions,
  PatchState,
  PreviewEntry,
  RegionInfo,
  RegionMark,
  WeldedRest,
} from '../types/head.ts'

export {controls, expressions, expressionPresets, lashes, teethControls, presets}
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))
function addMode(
  native: Float32Array,
  offset: number,
  modes: Float32Array,
  scales: Float32Array,
  id: number,
  amount: number,
): void {
  if (!amount || id < 0 || id >= scales.length) return
  const n = modes.length / scales.length,
    k = id * n,
    w = scales[id] * amount
  for (let j = 0; j < n; j++) native[offset + j] += modes[k + j] * w
}
function fitVariants(
  db: HeadArchive,
  delta: ArrayLike<number>,
  {teeth = {}, lashes: style = 'default'}: FaceShape,
  imported?: ImportedEntry | PreviewEntry | null,
): Float32Array {
  const native = db.native.slice()
  if (imported?.clean) native.set(imported.mesh.subarray(0, LIDS * 3))
  else for (let i = 0; i < LIDS * 3; i++) native[i] += delta[i + JOINTS * 3]
  const weights = toothWeights(teeth)
  for (let i = 0; i < weights.length; i++)
    if (weights[i]) addMode(native, HEAD * 3, db.toothModes, db.toothModesScale, i, weights[i])
  shapeCrowns(db, native, HEAD * 3, LEFT - HEAD, teeth)
  const lash = typeof style === 'number' ? style : lashes.findIndex(x => x.id === style)
  // Apply the centroid translation of the roots to each
  // connected strip, before variants or expression skinning.
  if (db.assetLashes) native.set(db.assetLashes, LIDS * 3)
  let index = 0
  for (let i = 0; i < db.stripCounts.length; i++) {
    for (let k = 0; k < 3; k++) {
      let d = 0
      const start = db.rootOffsets[i],
        end = db.rootOffsets[i + 1]
      for (let j = start; j < end; j++) d += delta[(JOINTS + db.rootIds[j]) * 3 + k]
      d /= end - start
      for (let j = 0; j < 2 * db.stripCounts[i]; j++) native[(LIDS + db.strips[index + j]) * 3 + k] += d
    }
    index += db.stripCounts[i] * 2
  }
  if (imported?.clean && imported.eyelashes) native.set(imported.eyelashes, LIDS * 3)
  else if (imported?.lashCorrection) {
    const correction = imported.lashCorrection
    for (let i = 0; i < correction.length; i++) native[i + LIDS * 3] += correction[i]
  }
  addMode(native, LIDS * 3, db.lashModes, db.lashModesScale, lash - 1, 1)
  return native
}

function toAnchor(
  anchor: ArrayLike<number>,
  db: HeadArchive,
  vertices: ArrayLike<number>,
  out: Float32Array = new Float32Array(vertices.length),
): Float32Array {
  const a = db.fit
  for (let i = 0; i < out.length; i += 3) {
    const face = i < HEAD * 3,
      k = face ? db.mask[i / 3] : 1
    const x = vertices[i] - (face ? db.native[i] : 0)
    const y = vertices[i + 1] - (face ? db.native[i + 1] : 0)
    const z = vertices[i + 2] - (face ? db.native[i + 2] : 0)
    for (let c = 0; c < 3; c++) {
      const j = c * 4
      out[i + c] =
        (face ? anchor[i + c] : 0) + 0.01 * k * (a[j] * x + a[j + 1] * y + a[j + 2] * z + (face ? 0 : a[j + 3]))
    }
  }
  return out
}

/**
 * The head is fitted in its own template frame, then applied as a displacement
 * to the welded body before posing. Input arrays are never mutated. Forward
 * the returned rest.head to portrait.update via m.head or m.rest.head.
 */
export async function loadHead(data: HeadSource, options: LoadHeadOptions = {}): Promise<HeadRuntimeApi> {
  if (!data?.anchor || data.anchor.length !== 54412 * 3) throw Error('The face template requires the welded Epic body')
  const db = await readHead(options)
  const nativePresets = readLibrary(db)
  const listing = markerSet(db),
    identity = createIdentity(db, listing)
  const stroke = makeStrokeTool(db, listing, identity)
  let weld: HeadWeld | undefined, recipe: HeadRecipe, picker: HeadPicker | undefined
  async function enablePicking(): Promise<HeadPicker> {
    if (!picker) {
      const {createPicker} = await import('./picking.ts')
      picker = await createPicker(data.anchor, data.triangles, db)
    }
    return picker
  }
  let preparingCreator: Promise<void> | null | undefined
  async function enableCreator(): Promise<void> {
    if (db.dmt) return
    preparingCreator ??= prepareCreator().finally(() => {
      preparingCreator = null
    })
    return preparingCreator
  }
  async function prepareCreator(): Promise<void> {
    const {readFaceFitModel} = await import('../conform/face-fit-model.ts')
    const [model] = await Promise.all([readFaceFitModel(), enableHandleMath()])
    const projection = bindFaceModel(db, model)
    db.regions = createRegions(projection, db)
    db.dmt = createDmt(projection)
    identityKey = geometryKey = shapeKey = undefined
  }
  let infoKey: string | undefined, info: RegionInfo | undefined
  function transformInfo(h: FaceShape, id: string): RegionInfo | undefined {
    if (!db.regions) return
    const key = id + JSON.stringify(h)
    if (key !== infoKey) {
      info = db.regions.bounds(identity(h), id)
      infoKey = key
    }
    return info
  }
  function editRegion(
    h: FaceShape,
    before: FaceShape,
    mark: RegionMark,
    field: string,
    value: number | number[],
    soft?: boolean | 'handle',
  ): void {
    if (!db.regions) throw Error('The Creator transform tool is still loading.')
    return applyTransformEdit(db, identity, h, before, mark, field, value, soft)
  }
  const rig = createRig(db, data.anchor),
    relief = createRelief(db)
  const express = expressionMap(
    db,
    browMechanics(db, rig, v => toAnchor(data.anchor, db, v), data),
  )
  const jointsOnly = expressionMap(db),
    volume = createTissue(data)
  const {anchor} = data,
    bindInverse = frame(anchor).invert()
  const compress = smileCorrective(db, anchor),
    blendNeck = neckBlend(anchor)
  const base = toAnchor(anchor, db, db.native)
  const precision = precisionLayer(db, anchor),
    closeLids = lidClosure(db, anchor, meshCurve)
  // Keep the field attached to the displayed head. A thumbnail or a
  // comparison may have evaluated a different identity since the last draw.
  const fields = new WeakMap<ArrayLike<number>, Float64Array[]>()
  const facePreview = (head: Pick<HeadFrame, 'anchor'> | null | undefined): FieldState => ({
    levels: head?.anchor && fields.get(head.anchor),
  })
  let relax: ReturnType<typeof smoothingLayer> | undefined,
    unfiltered: Float32Array,
    smoothingKey: string | undefined,
    fieldState: FieldState
  const support = createSupport(db, anchor)
  const sculpt = createAnatomy(db, anchor),
    jaw = jawFit(db, anchor),
    orbit = ocularFit(db, anchor)
  let socket: EyeSocket, patches: PatchState[]
  const dental = dentalChannels()
  const layout = {
    dnaToAnchor: db.fit,
    lashBase: base.slice(LIDS * 3),
    blinkLeft: db.raw.indexOf('eyeBlinkL'),
    blinkRight: db.raw.indexOf('eyeBlinkR'),
    teethBase: base.slice(HEAD * 3, LEFT * 3),
    eyeLeftBase: base.slice(LEFT * 3, RIGHT * 3),
    eyeRightBase: base.slice(RIGHT * 3, LIDS * 3),
    teeth: db.teethFaces,
    toothUV: db.toothUV,
    eyeLeft: db.eyeLeftFaces,
    eyeRight: db.eyeRightFaces,
    teethAtlas: {vertex: db.teethAtlasVertex, faces: db.teethAtlasFaces, uv: db.teethAtlasUV},
    lashAtlas: {vertex: db.lashAtlasVertex, faces: db.lashAtlasFaces, uv: db.lashAtlasUV},
    strips: db.strips,
    stripCounts: db.stripCounts,
    stripTop: db.stripTop,
  }
  let identityKey: string | undefined,
    delta: Float32Array,
    geometryKey: string | undefined,
    cached: HeadFrame,
    imported: ImportedEntry | undefined,
    shapeKey: string | undefined,
    projected: Float32Array
  function registerNeutral(id: string, snapshot: Parameters<typeof storeNeutral>[2]): string {
    const entry = storeNeutral(db, id, snapshot),
      input = entry.imported!
    if (input.eyelashes && !input.lashCorrection) {
      const prediction = fitVariants(db, input.displacement, {})
      input.lashCorrection = input.eyelashes.map((x, i) => x - prediction[LIDS * 3 + i])
    }
    identityKey = geometryKey = shapeKey = undefined
    return id
  }
  // Capture the patch solve and the final sculpt at the same instant. No
  // expression, eyelash style or dental variant enters the shape.
  async function archiveFace(settings: FaceShape): Promise<EncodedFace> {
    await enableCreator()
    const {encodeFace} = await import('../state/face.ts')
    // The age stays a layer of the character. Baked into the shape as well it would count twice.
    fit({...settings, age: undefined})
    return encodeFace(db as FaceDatabase, patches, delta, listing.markers(settings), settings as HeadSettings)
  }
  async function openFaceState(id: string, state: FaceStateRecord): Promise<string> {
    await enableCreator()
    const {decodeFace} = await import('../state/face.ts')
    const entry = decodeFace(db as FaceDatabase, id, state)
    db.identities.set(id, entry)
    identityKey = geometryKey = shapeKey = infoKey = undefined
    return id
  }
  function hasIdentity(id: string): boolean {
    return Object.hasOwn(allPresets, id) || !!nativeIdentity(db, id)
  }
  function fit(source: FaceShape, preview?: FieldState): Float32Array {
    const settings = agedFace(source)
    const {
      expression,
      rawExpression,
      tissue,
      smileCompression,
      smileStyle,
      teeth,
      lashes,
      precision: points,
      smoothing,
      anatomy,
      hfVariant,
      hfStrength,
      hfRegions,
      hfIterations,
      neckFit,
      ...shape
    } = settings
    const key = JSON.stringify(shape)
    if (key !== shapeKey) {
      const entry = importedNeutral(db, shape)
      patches = identity(shape)
      projected = entry?.clean ? entry.displacement : shapeDelta(db, patches, shape)
      shapeKey = key
    }
    const id = JSON.stringify([key, points, anatomy, hfVariant, hfStrength, hfRegions, hfIterations])
    if (id !== identityKey) {
      const structure = jaw(relief(projected, settings), anatomy)
      const shaped = sculpt(support(structure, anatomy), anatomy)
      socket = orbit(rig.browRest(shaped, anatomy), anatomy)
      unfiltered = blendNeck(precision(socket.open, points), settings.neckInfluence)
      smoothingKey = undefined
      identityKey = id
    }
    const finish = JSON.stringify([smoothing, !!preview])
    if (finish !== smoothingKey) {
      imported = importedNeutral(db, shape)
      delta = unfiltered
      fieldState = preview ?? {}
      if (smoothing) {
        relax ??= smoothingLayer(db, anchor, data.triangles)
        const pins = settings.pins?.length ? pinnedVertices(listing.markers(settings), settings) : new Set<number>()
        if (points?.strength !== 0)
          for (const [i, v] of Object.entries(points?.points ?? {})) {
            if (v?.[0] === 0 && v[1] === 0 && v[2] === 0) pins.add(+i)
          }
        delta = relax(delta, smoothing, pins, fieldState)
      }
      if (imported && delta !== projected) imported.clean = false
      smoothingKey = finish
    }
    return fitVariants(db, delta, settings, imported)
  }
  // Snapshot for the DNA writer in SKM_Face native units. Do not bake the
  // current expression, motion, body fit, metres conversion or viewport pose.
  function neutral(settings: FaceShape = {}): HeadNeutral {
    const p = fit(settings)
    const part = (lo: number, hi?: number): Float32Array => p.subarray(3 * lo, hi === undefined ? p.length : 3 * hi)
    const joints = db.bindOrigin.slice(),
      jointDelta = delta.slice(0, JOINTS * 3)
    if (imported?.clean) joints.set(imported.joints)
    else for (let i = 0; i < joints.length; i++) joints[i] += jointDelta[i]
    const modelVertices = db.mean.slice()
    for (let i = 0; i < modelVertices.length; i++) modelVertices[i] += delta[i]
    return {
      head: part(0, HEAD),
      teeth: part(HEAD, LEFT),
      eyeLeft: part(LEFT, RIGHT),
      eyeRight: part(RIGHT, LIDS),
      eyelashes: part(LIDS),
      joints,
      jointDelta,
      modelVertices,
      bindLocal: fittedBind(db, delta),
      bindRot: db.bindRot.slice(),
      parents: db.parents.slice(),
      skinIds: db.skinIds.slice(),
      skinWeights: db.skinWeights.slice(),
      skinOffsets: db.skinOffsets.slice(),
    }
  }
  // Immutable local face binding in the DNA reference frame. Joined rigs
  // remap the 27 shared body joints by name, never by storage index.
  function binding(source: FaceShape = {}): HeadBinding {
    const settings = agedFace(source)
    if (db.jointNames?.length !== JOINTS) throw Error('The face binding tables need to be refreshed.')
    const fit = neutral(settings),
      base = delta
    return {
      ...fit,
      jointNames: db.jointNames.slice(),
      mask: db.mask.slice(),
      transform: db.fit.slice() as unknown as Affine3x4,
      channels: (raw: Float32Array, output: Float32Array): Float32Array =>
        evaluateChannels(db, styleSmile(db, raw, settings.smileStyle), output, settings.anatomy),
      raw: (pose: FaceShape): Float32Array => express(pose, fit.head, base),
    }
  }
  // Capture the fitted identity once. A live eye preview reuses this
  // palette without changing the authored geometry cache or body solver.
  function previewState(settings: FaceShape): HeadPreviewState {
    const rest = fit(settings)
    const entry = imported && {
      clean: imported.clean,
      mesh: imported.mesh,
      eyelashes: imported.eyelashes,
      lashCorrection: imported.lashCorrection,
    }
    return {rest, base: delta, lids: socket, entry}
  }
  // Workers only need the skin palette, expression channels and variants.
  // Slice views here so cloning a small table never copies the whole archive.
  function motionTables(): Record<string, unknown> {
    const tables: Record<string, unknown> = {}
    for (const key of [
      'raw',
      'native',
      'fit',
      'mask',
      'toothUV',
      'toothModes',
      'toothModesScale',
      'assetLashes',
      'stripCounts',
      'rootOffsets',
      'rootIds',
      'strips',
      'lashModes',
      'lashModesScale',
      'psdRows',
      'psdCols',
      'psdValues',
      'jointControlOffsets',
      'jointChannels',
      'jointValues',
      'parents',
      'bindLocal',
      'bindRot',
      'bindOrigin',
      'skinWeights',
      'skinOffsets',
      'skinIds',
    ] as const) {
      tables[key] = db[key]?.slice()
    }
    return tables
  }
  function previewPose(source: FaceShape): (raw: Float32Array, out?: Float32Array) => Float32Array {
    const settings = agedFace(source)
    return poseFromFit(db, anchor, settings, previewState(settings), rig, closeLids, compress)
  }
  function presentation(settings: FaceShape, inspectTeeth: boolean, preview?: FieldState): void {
    // The body solver owns neck placement. It does not alter the local
    // identity, facial smoothing, eyelashes or expression.
    const {neckFit, ...local} = settings
    const key = JSON.stringify([local, inspectTeeth, !!preview])
    if (key !== geometryKey) {
      const {age} = settings
      settings = agedFace(settings)
      let fitted = fit(settings, preview)
      // Only the named muscle controls switch to the volume. Direct joint
      // edits, gaze and the legacy brow channels retain their native behavior.
      // Bind to the resting surface before the lid or pose correctives run.
      const expr =
        typeof settings.expression === 'string'
          ? allExpressionPresets[settings.expression]?.values
          : settings.expression
      const simulate = settings.tissue === true && !inspectTeeth && browMuscles.some(([id]) => (expr?.[id] ?? 0) > 0)
      const rest = simulate ? toAnchor(anchor, db, fitted).subarray(0, LIDS * 3) : null
      const raw = inspectTeeth ? new Float32Array(263) : (simulate ? jointsOnly : express)(settings, fitted, delta)
      const posing = closeLids(delta, socket.open, raw, socket, !!settings.likeness?.strength)
      if (posing !== delta) fitted = fitVariants(db, posing, settings, imported)
      const channels = inspectTeeth ? dental(dentalParameters(db, patches), settings.teeth?.jawOpen) : undefined
      const posed = toAnchor(
        anchor,
        db,
        rig(fitted, posing, styleSmile(db, raw, settings.smileStyle), undefined, channels, settings.anatomy),
      )
      const p = inspectTeeth ? posed : compress(posed, raw, settings.smileCompression)
      if (simulate) volume.deform(rest!, p.subarray(0, HEAD * 3), expr)
      const part = (lo: number, hi?: number): Float32Array => p.subarray(3 * lo, hi === undefined ? p.length : 3 * hi)
      cached = {
        brows: settings.anatomy,
        scale: clamp(Number(settings.scale ?? 1), 0.75, 1.3),
        anchor: part(0, HEAD),
        teeth: part(HEAD, LEFT),
        eyeLeft: part(LEFT, RIGHT),
        eyeRight: part(RIGHT, LIDS),
        lashes: part(LIDS),
        ...(age === undefined ? {} : {age}),
        lashStyle: (settings.lashes ?? 'default') as string,
        inspectTeeth,
        raw,
        layout,
      }
      if (fieldState.levels) fields.set(cached.anchor, fieldState.levels)
      recipe = {projected}
      geometryKey = key
    }
  }
  function couple<R extends HeadRest>(
    rest: R,
    settings: FaceShape = {},
    inspectTeeth = false,
    preview?: FieldState,
  ): R & WeldedRest {
    if (!db.regions) throw Error('Load the Creator solver before fitting a face to a body.')
    weld ??= createWeld(db, createCoupling(db, data), anchor, toAnchor)
    presentation(settings, inspectTeeth, preview)
    return weld(rest, cached, recipe) as R & WeldedRest
  }
  function apply<R extends HeadRest>(
    rest: R,
    settings: FaceShape = {},
    inspectTeeth = false,
    preview?: FieldState,
  ): R & AppliedHead {
    presentation(settings, inspectTeeth, preview)
    const p = rest.positions.slice(),
      d = cached.anchor
    const m = frame(p).multiply(bindInverse).elements
    for (let i = 0; i < d.length; i += 3) {
      const x = d[i] - anchor[i],
        y = d[i + 1] - anchor[i + 1],
        z = d[i + 2] - anchor[i + 2]
      p[i] += m[0] * x + m[4] * y + m[8] * z
      p[i + 1] += m[1] * x + m[5] * y + m[9] * z
      p[i + 2] += m[2] * x + m[6] * y + m[10] * z
    }
    // The collar attachments reference actual vertices on the head.
    // Keep the same offsets as the unedited body when a patch moves.
    const joints = rest.joints?.slice()
    if (joints && data.surface)
      for (const [v, j] of data.surface)
        if (v < HEAD)
          for (let c = 0; c < 3; c++) {
            const i = 3 * v + c
            joints[3 * j + c] += p[i] - rest.positions[i]
          }
    return {...rest, positions: p, joints, head: cached, headProjection: m}
  }
  for (const [id, {settings}] of Object.entries(allPresets)) {
    if (!settings) continue
    fit(settings)
    registerPreset(
      db,
      id,
      identity(settings),
      delta!,
      listing.markers(settings).map(m => m.vertex),
    )
  }
  options.onProgress?.(1)
  return {
    controls,
    presets,
    nativePresets,
    expressions,
    expressionPresets,
    teethControls,
    lashes,
    rawControls: db.raw,
    /** The raw controls that an expression of this face sets. */
    expressionRaw: (settings: FaceShape): Float32Array => {
      const fitted = fit(settings)
      return express(settings, fitted, delta)
    },
    reliefCount: db.reliefCount ?? 0,
    precisionOffset: precision.offset,
    facePreview,
    ...listing,
    stroke,
    enableCreator,
    enablePicking,
    get picker() {
      return picker
    },
    transformInfo,
    editRegion,
    get direct() {
      return !!db.dmt
    },
    regions: (settings: FaceShape = {}): HeadRegions => ({
      patches: db.patches,
      mean: db.mean,
      state: identity(agedFace(settings)),
      mirror: db.mirror,
    }),
    mirrorVertex: (id: number): number => db.mirror[id],
    canDetail: (id: number): boolean => id >= 0 && id < HEAD && db.mask[id] >= 0.9,
    apply,
    couple,
    previewPose,
    previewState,
    motionTables,
    neutral,
    binding,
    archiveFace,
    openFaceState,
    hasIdentity,
    registerNeutral,
    measure: measurements(db),
  }
}

// A worker can animate the exact fitted identity, including imported faces,
// without loading project storage or running the identity fitter again.
export function poseFromFit(
  db: HeadArchive,
  anchor: ArrayLike<number>,
  source: FaceShape,
  {rest, base, lids, entry}: HeadPreviewState,
  rig = createRig(db, anchor),
  closeLids = lidClosure(db, anchor, meshCurve),
  compress = smileCorrective(db, anchor),
): (raw: Float32Array, out?: Float32Array) => Float32Array {
  const settings = agedFace(source)
  const tmp = new Float32Array(rest.length)
  return (raw, out) => {
    const pose = closeLids(base, lids.open, raw, lids, !!settings.likeness?.strength)
    const fitted = pose === base ? rest : fitVariants(db, pose, settings, entry)
    return compress(
      toAnchor(
        anchor,
        db,
        rig(fitted, pose, styleSmile(db, raw, settings.smileStyle), tmp, undefined, settings.anatomy),
        out,
      ),
      raw,
      settings.smileCompression,
    )
  }
}

export {frame as headFrame}
