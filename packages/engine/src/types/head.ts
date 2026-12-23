// Shapes of the face runtime, its archive, the identity solver and the anatomy layers. The motion
// preview worker reaches `head/index.ts` (`poseFromFit`), so this file imports neither `context.ts`
// nor a DOM-only name.
import type {Quaternion, Ray, Vector3} from 'three'
import type {EpicArchive} from './engine.ts'
import type {HeadFrame} from './frame.ts'
import type {EncodedFace, FaceStateRecord, HeadSettings, Likeness} from './state.ts'
import type {Affine3x4, FaceSnapshot} from './rig.ts'
import type {FaceBlendSource, FaceRegionState} from './conform.ts'

// ---------------------------------------------------------------------------------------------
// head/archive.ts: the face archive

/** `readHead` options: packed archive bytes (tests, workers) or a progress callback for the download. */
export interface ReadHeadOptions {
  bytes?: ArrayBufferView<ArrayBuffer>
  onProgress?: (progress: number) => void
  signal?: AbortSignal
}

/** Per region: min and max centre (cm), min and max Euler angles (degrees), min and max scale. */
export type RegionBounds = [
  min: number[],
  max: number[],
  minRotation: number[],
  maxRotation: number[],
  minScale: number,
  maxScale: number,
]

/** The editing envelope of a region (`head/landmarks.ts` `limits`): translations in mm from the centre. */
export interface RegionLimits {
  min: number[]
  max: number[]
  minRotation: number[]
  maxRotation: number[]
  minScale: number
  maxScale: number
}

/** One of the 22 face regions as `readHead` decodes it and the head modules decorate it. */
export interface HeadPatch {
  id: string
  modes: number
  /** Region centre, cm. */
  origin: number[]
  index: number
  /** Model point ids (joints first). */
  ids: Uint16Array
  weights: Float32Array
  /** Quantized PCA columns, `3 * ids.length` per mode. */
  pca: Int16Array
  /** Per-mode PCA scale. */
  quant: Float32Array
  /** Head vertex → row in `ids`, `-1` when absent. */
  row: Int32Array
  /** The opposite region's id (`markerSet`); its own id on the midline. */
  mirror: string
  limits: RegionLimits
  /** Regions sharing a point with this one (`createIdentity`). */
  neighbours: number[]
  /** Cached by `conform/face-projection.ts` `projection`. */
  projection?: {values: Float64Array; points: Float32Array}
}

/** A licensed Creator face of the archive library (`readLibrary`). */
export interface LibraryFace {
  name: string
  markers: number[]
}

/** The decoded face archive (`head/archive.ts` `readHead`), later decorated by the runtime. Centimetres. */
export interface HeadArchive {
  version: number
  patches: HeadPatch[]
  bounds: RegionBounds[]
  /** Raw rig control names (no `CTRL_expressions.` prefix). */
  raw: string[]
  jointNames: string[]
  channelNames: string[]
  /** Named vertices: `landmark_*`, `gizmo_<region>`. */
  markers: Record<string, number>
  /** Named measurement vertices (`pt_*`). */
  points: Record<string, number>
  library: Record<string, LibraryFace> | undefined
  reliefCount: number | undefined
  /** Table name → element type, byte offset and element count. */
  tables: Record<string, [type: 'f4' | 'u4' | 'u2' | 'i2' | 'u1', offset: number, count: number]>
  /** Row-major 3×4 DNA → welded template transform (cm → mm frame). */
  fit: Float32Array
  /** Neutral face, teeth, eyes and lashes, cm. */
  native: Float32Array
  /** Neutral joints then points of the regional model, cm. */
  mean: Float32Array
  /** Face weight per head vertex. */
  mask: Float32Array
  /** Head vertex → its mirror vertex. */
  mirror: Uint16Array
  teethFaces: Uint16Array
  eyeLeftFaces: Uint16Array
  eyeRightFaces: Uint16Array
  toothUV: Float32Array
  teethAtlasFaces: Uint16Array
  teethAtlasVertex: Uint16Array
  teethAtlasUV: Float32Array
  lashAtlasFaces: Uint16Array
  lashAtlasVertex: Uint16Array
  lashAtlasUV: Float32Array
  lashModes: Float32Array
  lashModesScale: Float32Array
  toothModes: Float32Array
  toothModesScale: Float32Array
  strips: Uint16Array
  stripCounts: Uint8Array
  stripTop: Uint8Array
  rootIds: Uint16Array
  rootOffsets: Uint16Array
  assetLashes?: Float32Array
  skinOffsets: Uint32Array
  skinIds: Uint16Array
  skinWeights: Float32Array
  jointControlOffsets: Uint32Array
  jointChannels: Uint16Array
  jointValues: Float32Array
  psdRows: Uint16Array
  psdCols: Uint16Array
  psdValues: Float32Array
  parents: Uint16Array
  /** Nine floats per joint: parent-relative translation, Euler degrees, scale. */
  bindLocal: Float32Array
  /** Nine floats per joint: a row-major 3×3 bind rotation. */
  bindRot: Float32Array
  bindOrigin: Float32Array
  reliefIds: Uint16Array
  reliefBase: Float32Array
  reliefUnit: Float32Array
  reliefVariants: Uint8Array | undefined
  reliefMask: Float32Array
  reliefIndex: Uint16Array
  reliefRow: Uint32Array
  /** Library tables, present when the archive ships Creator faces. */
  libraryValues?: Float32Array
  libraryDeltas?: Float32Array
  /** Per head vertex: the region with the largest weight. */
  strongest: Uint8Array
  /** Per head vertex: that weight. */
  best: Float32Array
  byName: Record<string, HeadPatch>
  /** Face identities by id (`readLibrary`, `registerNeutral`, `registerPreset`, `openFaceState`). */
  identities: Map<string, FaceIdentity>
  /** Set once the Creator solver loads (`enableCreator`). */
  regions?: FaceRegions
  dmt?: FaceDmt
}

// ---------------------------------------------------------------------------------------------
// head settings as the head modules read them

/** A sculpt stroke (`head/strokes.ts`): the drag vector and the solved coefficient changes per region. */
export interface StrokeRecord {
  id: string
  mirror: string | null | undefined
  vector: number[]
  /** `[region index, …coefficient increments]`. */
  regions: number[][]
}

/** A saved regional transform (`settings.transforms`). */
export interface RegionTransform {
  translation?: ArrayLike<number>
  rotation?: ArrayLike<number>
  scale?: number
}

/** One donor of a face blend: a preset id or a full shape, with its weight. */
export interface BlendItem {
  preset?: string
  settings?: FaceShape
  weight: number
  mode?: string
}

/** A blend entry: one donor or up to three (an array never carries `mode`). */
export type BlendOp = BlendItem | (BlendItem[] & {mode?: undefined})

/** A committed face edit (`head/operations.ts` `batch`), or a neck reset. A type alias, so it fits `FaceShape`'s index signature. */
export type FaceStep = {
  blend?: Record<string, BlendOp>
  blendMode?: string
  blendSides?: Record<string, boolean>
  blendModes?: Record<string, string>
  creatorBlend?: boolean
  symmetry?: boolean
  strokes?: Record<string, StrokeRecord>
  regionEdits?: Record<string, number[]>
  pair?: string
  resetNeck?: boolean
}

/** The precision handle layer (`head/precision.ts`): mm offsets (and an optional radius) by vertex. */
export interface PrecisionLayer {
  version?: number
  strength?: number
  points?: Record<string, number[]>
}

/** The smoothing paint layer (`head/smoothing.ts`): regional strengths and painted offsets by vertex, 0..100. */
export interface SmoothingLayer {
  cheeks?: number
  chin?: number
  forehead?: number
  paint?: Record<string, number>
  [region: string]: number | Record<string, number> | undefined
}

/** Per-side anatomy sliders (−100..100) by control id. */
export type AnatomySide = Record<string, number | undefined>

/** `settings.anatomy`: the structural and soft-tissue sliders of each side. */
export interface AnatomySettings {
  left?: AnatomySide
  right?: AnatomySide
}

/**
 * The face settings (`s.head`) as the head modules read them, every field optional: the runtime is
 * called with partial shapes (`{preset}`), blend donors and committed steps. Sculpt options
 * (`stabilize`, `threshold`, `regularization`) ride along.
 */
export interface FaceShape {
  preset?: string
  recipe?: string
  values?: Record<string, number>
  symmetry?: boolean
  /** Landmark offsets (mm) by marker id or vertex. */
  edits?: Record<string, number[]>
  strokes?: Record<string, StrokeRecord>
  pairedLayout?: boolean
  pins?: (string | number)[]
  transforms?: Record<string, RegionTransform | undefined>
  blend?: Record<string, BlendOp | undefined>
  blendMode?: string
  blendModes?: Record<string, string>
  blendSides?: Record<string, boolean>
  creatorBlend?: boolean
  /** `[scale, x, y, z, qx, qy, qz, qw]` by region. */
  regionEdits?: Record<string, number[]>
  appliedBlends?: FaceStep[]
  /** Fitted region rows of an imported face (`fittedPatches` validates them). */
  templateFit?: unknown
  bounds?: boolean
  resetNeck?: boolean
  hfVariant?: number
  hfStrength?: number
  hfIterations?: number
  hfRegions?: Record<string, number>
  /** Expression channels, or an expression preset id. */
  expression?: Record<string, number> | string
  rawExpression?: Record<string, number>
  tissue?: boolean
  smileCompression?: number
  smileStyle?: SmileStyle
  teeth?: TeethSettings
  /** A lash groom id or its index. */
  lashes?: string | number
  precision?: PrecisionLayer
  smoothing?: SmoothingLayer
  /** exhuman: the age layer (`head/age.ts` reads it). */
  age?: unknown
  anatomy?: AnatomySettings
  /** A person's own shape, added after everything else (`head/likeness.ts`). */
  likeness?: Likeness
  neckFit?: Record<string, number>
  neckInfluence?: number
  globalDelta?: number
  detailScale?: number
  scale?: number
  added?: (number | {vertex?: number} | null)[]
  removed?: (string | number)[]
  stabilize?: boolean
  threshold?: number
  regularization?: number
  [key: string]: unknown
}

/** Tooth controls by id (`head/catalog.ts` `teethControls`, crown controls), `variant` and `jawOpen`. */
export type TeethSettings = Record<string, number | undefined>

/** The smile profile (`head/dental-identity.ts` `smileControls`). */
export type SmileStyle = Record<string, number | undefined>

// ---------------------------------------------------------------------------------------------
// head/identity.ts, head/library.ts, head/regions.ts: the regional identity

/** The editable state of one region during a solve (`patchState` always allocates `Float64Array` weights). */
export interface PatchState extends FaceRegionState {
  weights: Float64Array
  translation: number[]
  /** XYZ Euler angles in degrees (ZYX order). */
  rotation: number[]
}

/** A region state stored with an identity: the residual offsets are filled in by `storeResidual`. */
export type StoredPatch = Omit<PatchState, 'weights'> & {
  weights: FaceRegionState['weights']
  unit: number
  offsets?: Float32Array
}

/** A region of a stored identity (library, preset, imported or decoded face). */
export interface IdentityPatch {
  translation: ArrayLike<number>
  rotation: number[]
  scale: number
  weights: ArrayLike<number>
  unit: number
  offsets?: Float32Array
  quaternion?: Quaternion
}

/** An imported neutral (`registerNeutral`), cm. */
export interface ImportedNeutral {
  joints: Float32Array
  /** Face, teeth and eyes. */
  mesh: Float32Array
  /** Joints then points, relative to the archive's mean. */
  displacement: Float32Array
  eyelashes: Float32Array | null
  lashCorrection?: Float32Array
}

/** `importedNeutral`: the imported neutral and whether the shape leaves it untouched. */
export interface ImportedEntry extends ImportedNeutral {
  clean: boolean
}

/** A face identity in `db.identities`. */
export interface FaceIdentity {
  id: string
  name?: string
  patches: IdentityPatch[]
  /** Landmark vertices. */
  markers: number[]
  imported?: ImportedNeutral
  /** A decoded `.face` state (`state/face.ts`). */
  archive?: true
}

/** A library face as the editor lists it (`readLibrary`). */
export interface LibraryEntry {
  id: string
  name: string
  label: string
  faceId: string
}

/** `regions.bounds`: a region's transform and its editing envelope, mm and degrees. */
export interface RegionInfo extends RegionLimits {
  origin: number[]
  translation: number[]
  rotation: number[]
  scale: number
}

/** `createRegions`: the Creator regional model bound to the head. */
export interface FaceRegions {
  size: number
  bounds(state: PatchState[], id: string): RegionInfo
  /** `kind`: 1 relative translation, 2 absolute translation, 3 rotation, 4 scale. */
  transform(
    state: PatchState[],
    id: string,
    kind: number,
    value: number | number[],
    options?: {symmetry?: boolean; bounds?: boolean},
  ): PatchState[]
  blend(
    state: PatchState[],
    id: string,
    sources: FaceBlendSource[],
    mode?: string,
    symmetry?: boolean,
    absolute?: boolean,
  ): PatchState[]
  geometry(state: FaceRegionState[], detailScale?: number): Float32Array
  /** Region centres, three per region, cm. */
  origins: Float32Array
  details(state: PatchState[], buffer: Float32Array, scale?: number): void
}

// ---------------------------------------------------------------------------------------------
// head/sculpt.ts, head/dmt.ts, head/strokes.ts, head/landmarks.ts

/** The coefficients of a region while sculpting (dmt packs them as `Float32Array` views). */
export type Coefficients = Float64Array | Float32Array | number[]

/** What the landmark sculpt reads and writes per region. */
export interface RegionPose {
  scale: number
  quaternion: Quaternion
  weights: Coefficients
}

/** A region of the model the sculpt solves on: the head archive or the bound fitting model. */
export interface SculptPatch {
  index: number
  modes: number
  ids: ArrayLike<number>
  row: Int32Array
  weights: ArrayLike<number>
  pca: ArrayLike<number>
  quant: ArrayLike<number>
}

/** The sculpt's model: its regions and the strongest weight per head vertex. */
export interface SculptModel {
  patches: SculptPatch[]
  best: ArrayLike<number>
}

/** A sculpt marker: a landmark (string ids) or a dmt marker (numeric ids). */
export interface SculptMarker {
  id: string | number
  vertex: number
  mirror?: string | number | null
}

/** Sculpt options read from the head settings. */
export interface SculptSettings {
  pins?: (string | number)[]
  symmetry?: boolean
  stabilize?: boolean
  threshold?: number
  regularization?: number
}

/** Brings a marker's drag (mm) into its regions' local frame, cm. */
export type LocalDelta<M extends SculptModel = SculptModel> = (
  db: M,
  state: RegionPose[],
  mark: SculptMarker,
  delta: number[],
  settings: SculptSettings,
) => number[]

/** `createSculpt`: moves the region coefficients toward marker targets. */
export type Sculpt = (
  state: RegionPose[],
  markers: SculptMarker[],
  targets: Map<number, number[]>,
  settings: SculptSettings,
) => void

/** `createDmt`: the Creator landmark solver. */
export interface FaceDmt {
  /** `pairs`: vertex and mirror marker per marker; `params`: packed regions; `ops`: five floats per edit. */
  solve(
    pairs: ArrayLike<number>,
    params: ArrayLike<number>,
    ops: ArrayLike<number>,
    settings?: SculptSettings,
  ): Float32Array
  forward(state: PatchState[], markers: Landmark[], ops: Float32Array, settings: SculptSettings): void
}

/** An editable landmark (`markerSet` `markers`). */
export interface Landmark {
  id: string
  vertex: number
  mirror: string | undefined
  /** The strongest region's id. */
  region: string
  label: string
  custom: boolean
}

/** A region handle (`markerSet` `gizmos`). */
export interface Gizmo {
  id: string
  vertex: number
  label: string
  mirror: string
  region: string
  limits: RegionLimits
}

/** `markerSet`: the region handles and the landmark layout of a shape. */
export interface MarkerSet {
  gizmos: Gizmo[]
  landmarks: Landmark[]
  markers(h?: FaceShape): Landmark[]
  /** Adds or removes a landmark pair; false when nothing changed. */
  writeLayout(h: FaceShape, v: number, add: boolean): boolean
}

/** `createIdentity`: solves a shape into region states. */
export type IdentitySolve = (settings: FaceShape) => PatchState[]

/** A head measurement (`measurements`), millimetres. */
export interface FaceGauge {
  id: string
  label: string
  a: number
  b: number
  value: number
  unit: 'mm'
}

/** The region handle being dragged (`transformInfo`, `editRegion`). */
export interface RegionMark {
  id: string
  mirror: string
}

/** A dragged landmark (`stroke`). */
export interface StrokeMark {
  id: string
  vertex: number
  mirror: string | undefined
}

// ---------------------------------------------------------------------------------------------
// head/index.ts: the runtime

/** What `loadHead` reads from the welded epic body. */
export type HeadSource = Pick<EpicArchive, 'anchor' | 'triangles' | 'surface' | 'jointNames' | 'topology'>

/** `loadHead` options: `readHead`'s, and the final progress tick. */
export type LoadHeadOptions = ReadHeadOptions

/** `ocularFit`: the rest and opened neutral, plus the lid points that move with the blink. */
export interface EyeSocket {
  rest: Float32Array
  open: Float32Array
  /** `[index, blink channel, y, z, x]`. */
  mobile?: [index: number, channel: number, y: number, z: number, x: number][]
}

/** The imported neutral a preview pose skins, when there is one. */
export interface PreviewEntry {
  clean: boolean
  mesh: Float32Array
  eyelashes: Float32Array | null
  lashCorrection: Float32Array | undefined
}

/** `previewState`: the fitted identity a worker re-poses (`poseFromFit`). */
export interface HeadPreviewState {
  rest: Float32Array
  base: Float32Array
  lids: EyeSocket
  entry: PreviewEntry | null | undefined
}

/** The fields of the solve a drag keeps (`facePreview`). */
export interface FieldState {
  levels?: Float64Array[]
}

/** The rest positions `apply` and `couple` displace, metres. */
export interface HeadRest {
  positions: Float32Array
  joints?: Float32Array
}

/** The fit `couple` welds onto the body (`recipe`). */
export interface HeadRecipe {
  projected: Float32Array
}

/** The welded result of `couple`: the rest with the coupled head. */
export interface CoupledRest {
  positions: Float32Array
  joints?: Float32Array
  headProjection: number[]
  attachmentTransform: number[]
}

/** `createRig`: skins a neutral with raw controls or calibrated joint channels. */
export interface FaceRig {
  (
    native: Float32Array,
    delta: ArrayLike<number>,
    raw: Float32Array,
    out?: Float32Array,
    calibrated?: Float32Array,
    anatomy?: AnatomySettings,
  ): Float32Array
  /** Applies the resting brow sliders to a neutral displacement. */
  browRest(base: Float32Array, anatomy: AnatomySettings | undefined): Float32Array
}

/** `brow-muscles.ts` `browMechanics`: recruits brow actions for the muscle channels. */
export type BrowMuscleSolve = (
  expr: Record<string, number> | undefined,
  raw: Float32Array,
  neutral: Float32Array,
  delta: Float32Array,
  overrides: Set<number> | undefined,
) => void

/** A head handle drag (`handle-math.ts` `prepareHandle`) options. */
export interface HandleOptions {
  speed: number
  limited?: boolean
  press: Ray
  right: Vector3
  up: Vector3
  normal: Vector3
  radius: number
  minAxis: number
  maxAxis: number
}

/** A handle drag result. */
export type HandleValue = {field: 'scale'; value: number} | {field: 'rotation' | 'translation'; value: number[]}

/** A picked head point (`picking.ts` `query`): metres. */
export interface HeadHit {
  id: number
  face: boolean
  point: Vector3
  normal: Vector3
  distance: number
}

/** The frame a picker reads: rest positions (metres) and the fitted head. */
export interface PickModel {
  positions?: ArrayLike<number>
  head?: {
    anchor: ArrayLike<number>
    teeth?: ArrayLike<number>
    eyeLeft?: ArrayLike<number>
    eyeRight?: ArrayLike<number>
  }
}

// ---------------------------------------------------------------------------------------------
// head/catalog.ts, head/brow-muscles.ts, head/teeth.ts, head/dental*.ts

/** A face recipe by id (`presets`, `allPresets`): semantic slider values or full settings. */
export interface FacePresetRecipe {
  label: string
  values?: Record<string, number>
  settings?: FaceShape
}

/** An expression preset (`allExpressionPresets`): channel values by expression id. */
export interface ExpressionPreset {
  label: string
  values: Record<string, number>
}

/** A semantic slider operation: a region transform (region id) or a landmark offset (vertex), at full strength. */
export type SemanticOp = [
  target: string | number,
  x: number,
  y: number,
  z: number,
  scale?: number,
  rx?: number,
  ry?: number,
  rz?: number,
]

/** A semantic face slider (`semantics`). */
export type SemanticSlider = [group: string, id: string, label: string, ...ops: SemanticOp[]]

/** A raw-control driver of an expression: a control (base) name, or a name and a gain. */
export type ExpressionDriver = string | [control: string, gain: number]

/** An expression channel (`faces`): its raw-control drivers. Signed channels list the negative driver first. */
export type ExpressionChannel = [id: string, label: string, group: string, ...ops: ExpressionDriver[]]

/** A labelled slider of the face panels (`def`). */
export interface FaceControl {
  id: string
  label: string
  group: string
  min: number
  max: number
  step: number
  default: number
}

/** A tooth deformation mode (`toothModes`): the archive's negative and positive mode index (−1 when one-sided). */
export type ToothMode = [id: string, label: string, negative: number, positive: number]

/** A dental identity slider (`dental-identity.ts` `field`). */
export interface DentalField {
  id: string
  label: string
  min: number
  max: number
  step: number
}

/** `head/dental-model.json` in the epic tables: the model digest and its region layout. */
export interface DentalModelInfo {
  sha256: string
  /** Coefficient count per region. */
  inputs: number[]
  /** Region ids, in archive order. */
  regions: string[]
}

/** `createDentalModel`: region coefficients → the closed and open joint channel planes. */
export type DentalModel = (input: ArrayLike<number> & {every(test: (x: number) => boolean): boolean}) => Float32Array

/** The calibrated brow response of one side (`browMechanics`): landmarks (mm) and one column per action. */
export interface BrowGeometry {
  side: string
  p: number[][]
  indices: number[]
  columns: number[][][]
}

/** A tooth vertex the crown shaping moves (`crownMask`): native offset, lateral mm and its weights. */
export interface CrownRow {
  j: number
  x: number
  weight: number
  pair: number
  edge: number
  upper: boolean
}

// ---------------------------------------------------------------------------------------------
// head/anatomy.ts, head/lip-shape.ts, head/cheek-volume.ts, head/support.ts, head/jaw.ts, head/ocular.ts

/** A neutral-frame layer: displaces a joints-then-points neutral (cm) by the anatomy sliders. */
export type AnatomyLayer = (base: Float32Array, settings: AnatomySettings | undefined) => Float32Array

/** A labelled slider id pair. */
export type ControlLabel = [id: string, label: string]

/** A slider of the anatomy panel (`anatomy`). */
export interface AnatomyControl {
  id: string
  label: string
  structural?: boolean
  frame?: boolean
  paired?: boolean
  groom?: boolean
}

/** A local movement field: centre, falloff radii and translation at the centre (mm). */
export type AnatomyLobe = [
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  dx: number,
  dy: number,
  dz: number,
]

/** A lip cross section (`lipSection`), mm. */
export interface LipSection {
  x: number
  d: number
  u: number
  l: number
  below: number
  weight: number
}

/** A lip profile field: writes the displacement of a section into `v`. */
export type LipProfile = (section: LipSection, v: Vector3) => void

/** An anatomy field row: id, label, then lobes or one lip profile. */
export type AnatomyRow = [id: string, label: string, ...lobes: (AnatomyLobe | LipProfile)[]]

/** A cheek column sample (`createCheekVolume` `map`). */
export interface CheekVertex {
  index: number
  sign: number
  d: Vector3
  j: number
  s: number
  t: number
}

/** A soft-tissue pad (`support.ts` `pads`): centre, radii, direction, thickness change, optional profile. */
export type SupportPad = [
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  nx: number,
  ny: number,
  nz: number,
  depth: number,
  profile?: (u: number, v: number, w: number) => number,
]

/** One side of a pad field (`padField`). */
export interface PadField {
  sign: number
  axis: Vector3
  ids: number[]
  normal: (points: Vector3[]) => Vector3
  rest: Vector3
  weights: Float32Array
}

/** A point the skeletal support moves (`support.ts` `prepare`). */
export interface SupportField {
  i: number
  side: number
  arch: number | null
  support: number
  lower: number
  corner: number
  chin: number
  pivot: boolean
}

/** A point the jaw fit moves (`jaw.ts`), mm. */
export interface JawField {
  index: number
  x: number
  y: number
  z: number
  support: number
  mandible: number
  mouth: number
  left: number
}

/** A periorbital point (`ocularFit`) with its falloffs. */
export interface OcularPoint {
  i: number
  u: number
  y: number
  medial: number
  lateral: number
  support: number
  fold: number
  height: number
  hood: number
  pad: number
  volume: number
  trough: number
  inner: number
  up: number
  down: number
  /** exhuman: the fold over the lid: how far it comes down, its forward edge, and how far outward. */
  curtain: number
  brim: number
  outside: number
}

/** A smoothing zone weight (`smoothZone`). */
export interface SmoothZone {
  mask: number
  forehead?: boolean
  chin?: number
}

/** A smoothed head vertex (`smoothingLayer` `rows`). */
export interface SmoothRow extends SmoothZone {
  id: number
}

/** A precision handle with its kernel (`precisionLayer` `weights`). */
export interface PrecisionPoint {
  id: number
  point: number[]
  field: Float32Array
  active: Uint16Array
}

/** What `smoothingStroke` asks of the head runtime. */
export interface StrokeHead {
  canDetail(id: number): boolean
  mirrorVertex(id: number): number
}

/** `smoothingStroke` brush options. */
export interface SmoothingBrush {
  mirror: boolean
  radius: number
  strength: number
  mode: string
}

/** `createCoupling`: places the fitted face (its joints and points) on a body in rest pose, metres. */
export interface HeadCoupling {
  evaluate(
    joints: ArrayLike<number>,
    positions: ArrayLike<number>,
    projected: ArrayLike<number>,
  ): {vertices: Float32Array; bodyScale: number}
}

/** The welded rest a coupled head rides on (`createWeld`, `previewAttachments`), metres. */
export interface WeldedRest extends CoupledRest {
  head: HeadFrame
}

/** `createWeld`: the cached joint of the body and the fitted face. */
export type HeadWeld = (rest: HeadRest, head: HeadFrame, recipe: HeadRecipe) => WeldedRest

/** The body a weld last coupled (`createWeld` `geometry`). */
export interface WeldGeometry {
  projected: Float32Array
  positions: Float32Array
  joints: Float32Array | undefined
  joined: {vertices: Float32Array; bodyScale: number}
  /** The coupled neutral in the welded template frame. */
  reference: Float32Array
}

/** `picking.ts` `createPicker`: ray queries against the displayed head, metres. */
export interface HeadPicker {
  query(model: PickModel, ray: Ray, position?: Vector3 | null): HeadHit | null
  update(model: PickModel): void
  /** The picked surface (cm) once a query built the tree. */
  readonly surface: Float32Array | undefined
}

// ---------------------------------------------------------------------------------------------
// head/index.ts: the runtime's API

/**
 * Head settings as callers pass them: the saved `HeadSettings` (whose nested fields `state.ts`
 * leaves `unknown`) or a shape built by the head modules. The runtime reads both as `FaceShape`;
 * `HeadRuntimeApi` declares its members as methods, so the implementations' `FaceShape`
 * parameters check against this union bivariantly.
 */
export type FaceInput = FaceShape | Partial<HeadSettings>

/** `neutral(settings)`: the fitted neutral in SKM_Face units (cm) and its local bind. */
export interface HeadNeutral {
  head: Float32Array
  teeth: Float32Array
  eyeLeft: Float32Array
  eyeRight: Float32Array
  eyelashes: Float32Array
  joints: Float32Array
  jointDelta: Float32Array
  /** The regional model's points with the fitted change. */
  modelVertices: Float32Array
  bindLocal: Float32Array
  bindRot: Float32Array
  parents: Uint16Array
  skinIds: Uint16Array
  skinWeights: Float32Array
  skinOffsets: Uint32Array
}

/** `binding(settings)`: the neutral with the joint names, the face mask and the expression evaluators. */
export interface HeadBinding extends HeadNeutral {
  jointNames: string[]
  mask: Float32Array
  /** The DNA → portrait transform, row-major 3×4 (a `Float32Array` copy, spread like a tuple). */
  transform: Affine3x4
  /** Joint channels (nine per joint) of raw face controls, written into `output`. */
  channels(raw: Float32Array, output: Float32Array): Float32Array
  /** Raw face controls of an expression on this neutral. */
  raw(pose: FaceInput): Float32Array
}

/** `apply`: the rest with the fitted head displaced onto it. */
export interface AppliedHead {
  positions: Float32Array
  joints: Float32Array | undefined
  head: HeadFrame
  /** The head frame's column-major matrix. */
  headProjection: number[]
}

/** The head runtime (`loadHead`), `root.head` once `enableHead` resolved. */
/** The regions of a head and their state. Native units: centimetres. */
export interface HeadRegions {
  readonly patches: ReadonlyArray<HeadPatch>
  /** Joints first, then the vertices of the head, teeth and eyes. */
  readonly mean: Float32Array
  readonly state: ReadonlyArray<PatchState>
  /** The vertex on the other side of the face, by head vertex. */
  readonly mirror: ArrayLike<number>
}

export interface HeadRuntimeApi {
  controls: FaceControl[]
  presets: Record<string, FacePresetRecipe>
  nativePresets: Record<string, LibraryEntry>
  expressions: FaceControl[]
  expressionPresets: Record<string, ExpressionPreset>
  teethControls: FaceControl[]
  lashes: {id: string; label: string}[]
  /** Raw rig control names. */
  rawControls: string[]
  /** The raw controls that an expression of a face sets. */
  expressionRaw(settings: FaceShape): Float32Array
  reliefCount: number
  precisionOffset(layer: PrecisionLayer | undefined, id: number): number[]
  facePreview(head: Pick<HeadFrame, 'anchor'> | null | undefined): FieldState
  gizmos: Gizmo[]
  landmarks: Landmark[]
  markers(h?: FaceInput): Landmark[]
  writeLayout(h: FaceInput, v: number, add: boolean): boolean
  stroke(h: FaceInput, before: FaceInput, mark: StrokeMark, value: number[]): void
  enableCreator(): Promise<void>
  enablePicking(): Promise<HeadPicker>
  readonly picker: HeadPicker | undefined
  transformInfo(h: FaceInput, id: string): RegionInfo | undefined
  editRegion(
    h: FaceInput,
    before: FaceInput,
    mark: RegionMark,
    field: string,
    value: number | number[],
    soft?: boolean | 'handle',
  ): void
  /** Whether the Creator solver is loaded. */
  readonly direct: boolean
  /** The regions of this face as the solver sees them (`match/sculpt.ts`). Centimetres. */
  regions(h?: FaceInput): HeadRegions
  mirrorVertex(id: number): number
  canDetail(id: number): boolean
  /** `preview`: a drag's field state (`facePreview`), kept while the gesture lasts. */
  apply<R extends HeadRest>(rest: R, settings?: FaceInput, inspectTeeth?: boolean, preview?: unknown): R & AppliedHead
  couple<R extends HeadRest>(rest: R, settings?: FaceInput, inspectTeeth?: boolean, preview?: unknown): R & WeldedRest
  previewPose(settings: FaceInput): (raw: Float32Array, out?: Float32Array) => Float32Array
  previewState(settings: FaceInput): HeadPreviewState
  /** Copies of the archive tables a motion worker poses with. */
  motionTables(): Record<string, unknown>
  neutral(settings?: FaceInput): HeadNeutral
  binding(settings?: FaceInput): HeadBinding
  archiveFace(settings: FaceInput): Promise<EncodedFace>
  openFaceState(id: string, state: FaceStateRecord): Promise<string>
  hasIdentity(id: string): boolean
  registerNeutral(
    id: string,
    snapshot:
      | Partial<Record<keyof FaceSnapshot, ArrayLike<number> & {every(test: (x: number) => boolean): boolean}>>
      | null
      | undefined,
  ): string
  measure(m: {positions: ArrayLike<number>}): FaceGauge[]
}
