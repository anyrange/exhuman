// Batch B01 (epic, presets): shapes local to the epic body solver, its sculpt passes and the
// Creator preset library. Phase 1c merges them into the shared files.
import type {Vector3} from 'three'
import type {
  EpicArchive,
  EpicEngine,
  EpicSolveOptions,
  IdentityFile,
  NativeBody,
  PoseId,
  ProgressCallback,
  ShapeFitter,
} from './engine.ts'
import type {EpicFrame, HeadFrame, RawCoefficients, RestShape, TapeSamples} from './frame.ts'
import type {SparseSkin} from './geometry.ts'
import type {MeasurementWorkerRequest} from './workers.ts'
import type {BodyDetail, CreatorBodyFile, HeadSettings} from './state.ts'

// ---------------------------------------------------------------------------------------------
// epic/sampling.ts, epic/tapes.ts

/** One tape sample: `[i, j, k, a, b, c]`, three vertex ids and their barycentric weights. */
export type TapePoint = number[]
/** The samples of one contour, in order along the tape (empty for semantic scores). */
export type Tape = TapePoint[]

/** `epic/sampling.ts` `halfEdges`: half-edge adjacency of the welded triangles. */
export interface HalfEdges {
  t: Uint32Array
  /** First outgoing half-edge per vertex, `-1` when none. */
  first: Int32Array
  /** Twin half-edge, `-1` on a border. */
  opposite: Int32Array
}

// ---------------------------------------------------------------------------------------------
// epic/measurement-worker.ts

/**
 * A request as the worker reads it: `root` on the first message, the solve fields on the rest.
 * Flattened because the handler tests `data.root` rather than a discriminant.
 */
export type MeasurementWorkerMessage = {root?: string} & Exclude<MeasurementWorkerRequest, {root: string}>

// ---------------------------------------------------------------------------------------------
// epic/package-reader.ts

/** One entry of `setup/pack-files.json`. */
export interface PackFileRecord {
  group: string
  bytes: number
  sha256: string
  legacy?: {bytes: number; sha256: string}
}

/** Options of `readRuntime` and `fetchRuntime`. */
export interface RuntimeReadOptions {
  /** A worker's base URL (`globalThis.conformRoot`). */
  root?: string
  signal?: AbortSignal
  onProgress?: ProgressCallback
}

/** `globalThis` as the package reader probes it: the Node check plus a worker's base URL. */
export type RuntimeGlobal = typeof globalThis & {
  readonly process?: {readonly versions?: {readonly node?: string}}
  conformRoot?: string
}

// ---------------------------------------------------------------------------------------------
// epic/export-terms.ts: worker programs import it too (through the hair export terms), and the
// WebWorker library has no DOM, so the module declares the members it uses structurally.

export interface ExportDialog {
  className: string
  innerHTML: string
  returnValue: string
  onclose: (() => void) | null
  setAttribute(name: string, value: string): void
  showModal(): void
  remove(): void
}

export interface ExportDocument {
  createElement(tag: 'dialog'): ExportDialog
  body: {append(node: ExportDialog): void}
}

export interface SessionStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

// ---------------------------------------------------------------------------------------------
// epic/solve.ts

/** `layout(data)`: the GUI space of the fitter. */
export interface FitLayout {
  /** GUI dimension: paired local channels plus the global channels. */
  D: number
  /** Number of paired local channels (the first global channel). */
  G: number
  penalty: Float64Array
  /** Raw channel → GUI channel. */
  map: Uint16Array
  /** GUI channels each hierarchy stage solves. */
  steps: Uint16Array[]
  /** Hierarchy stage per contour, `-1` when no stage fits it. */
  stage: Int16Array
  all: Uint16Array
}

/** `segmentJacobian`: one tape segment, linear in the GUI channels. */
export interface JacobianSegment {
  x: number
  y: number
  z: number
  idx: Uint16Array
  d: Float64Array
}

/** `buildRow`: one measurement row of the fit. */
export type FitRow =
  | {k: number; j: Float64Array; semantic: true; segments?: undefined; axis?: undefined}
  | {k: number; j: Float64Array; semantic?: undefined; segments: JacobianSegment[]; axis: boolean}

/** Options of the fitter's `solve` (and `createShape` `fit`, which adds `refine`). */
export interface FitOptions {
  priorWeight?: number
  semanticWeight?: number
  samples?: TapeSamples
  initial?: ArrayLike<number> | null
  prior?: ArrayLike<number> | null
  iterations?: number
  extended?: boolean
  relaxUnpinned?: boolean
  polish?: number
  /** `createShape` `fit`: extra solve passes on the refitted tapes. */
  refine?: number
}

/** Measurement targets by contour index: an object keyed by contour id, or a dense array. */
export type ContourTargets = Readonly<Record<number, number>>

/** A measured identity: what the native solver's `evaluate` returns and `adjustFat` iterates on. */
export interface MeasuredRaw {
  raw: Float32Array
  values: number[]
  samples: TapeSamples
}

// ---------------------------------------------------------------------------------------------
// epic/shape.ts, epic/blend.ts

/** `createShape` `evaluate` input: a solved coefficient vector and optionally its tapes. */
export interface ShapeInput {
  x?: Float64Array
  raw: RawCoefficients
  samples?: TapeSamples
  values?: number[]
}

/** A native solve before `createShape` rebuilds its surface (`identityMixer`). */
export interface NativeRaw {
  raw: RawCoefficients
  x?: undefined
  samples?: undefined
}

/** `identityMixer` options: the epic solve options plus the native solver and drag state. */
export interface MixerOptions extends Omit<EpicSolveOptions, 'measurementPreview'> {
  native?: NativeBody
  continueFit?: boolean
  measurementPreview?: MeasurementPreview
}

/** The previous native solve `identityMixer` continues from. */
export interface MixerContinuation {
  native: NativeBody
  revision: number
  tag: string
  pinKey: string
  anchor: MeasuredRaw
  hasFat: boolean
  canRelease: boolean
}

// ---------------------------------------------------------------------------------------------
// epic/native.ts

/** `createNativeBody` options. */
export interface NativeBodyOptions {
  shape?: ShapeFitter
  rangeFor?: EpicEngine['ranges']
}

/** The archive as `createNativeBody` reads it; a loaded engine adds its fitter and ranges. */
export type NativeSource = EpicArchive & {fitter?: ShapeFitter; ranges?: EpicEngine['ranges']}

/** Options of the native `evaluate(prior, targets, options)`. */
export interface NativeEvaluateOptions {
  initial?: ArrayLike<number> | null
  follow?: boolean
  solve?: boolean
}

/** The native solver's continuation state. */
export interface NativeContinuation {
  origin: Float32Array
  raw: Float32Array
  samples: TapeSamples
  height: number
}

/** Options of the native `ranges(options)`. */
export interface NativeRangeOptions {
  scaleByHeight?: boolean
  unlock?: boolean
  multiplier?: number
  scale?: number
  height?: number
  target?: number
}

// ---------------------------------------------------------------------------------------------
// epic/regions.ts, presets/epic.ts regional blends

/** One region of `regions-v1.bin`. */
export interface RegionRow {
  /** First entry of the region's sparse vertex weights. */
  offset: number
  count: number
  /** Raw shape channels of the region. */
  shape: number[]
  /** Raw skeleton channels of the region. */
  skeleton: number[]
  joints: number[]
  landmark?: number
}

/** `presets/epic.ts` `readRegions`: the decoded regional blend masks. */
export interface RegionMasks {
  table: Record<string, RegionRow>
  weights: Float32Array
  ids: Uint16Array
  keys: string[]
  select(region: string | string[], symmetry: boolean): RegionSelection
}

export interface RegionSelection {
  regions: string[]
  global: boolean
}

/** Non-PCA offsets of an identity, centimetres (`presets/epic.ts` `residuals`, `readDeltas`). */
export interface BodyResiduals {
  v: Float32Array
  j: Float32Array
  seam: Float32Array
  scale: number
  floor: boolean
}

/** `blendFields`: blended raw controls plus their residuals. */
export interface BlendedFields extends BodyResiduals {
  raw: Float32Array
}

/** What a regional blend reads of a source or donor identity. */
export interface BlendIdentity {
  raw: RawCoefficients
  restPositions?: Float32Array
  restJoints?: Float32Array
  restRotations?: Float32Array
  scale?: number
  floor?: boolean
}

/** One weighted donor of a blend. */
export interface ActiveDonor<F = BlendIdentity> {
  file: F
  alpha: number
  offset: BodyResiduals
}

export type BlendType = 'Both' | 'Shape' | 'Skeleton'

// ---------------------------------------------------------------------------------------------
// epic/soft-body.ts, epic/tissue.ts, epic/breasts.ts, epic/glutes.ts

/** A material point of a soft-tissue patch (the cage binds these). */
export interface CagePoint {
  /** Position offset (3 × vertex). */
  i: number
  edge: number
  u: number
  h: number
}

export interface BreastPoint extends CagePoint {
  upper: number
  lower: number
  rim: number
  foldDistance: number
}

export interface BreastPatch {
  side: 'left' | 'right'
  /** Position offset of the apex vertex. */
  center: number
  sign: number
  points: BreastPoint[]
}

export interface GlutePoint {
  i: number
  base: number
  roundness: number
  outer: number
  high: number
  dip: number
  fold: number
  lateral: number
  transition: number
  adductor: number
  upper: number
  lower: number
  core: number
}

export interface GlutePatch {
  points: GlutePoint[]
  mobile: CagePoint[]
  sign: number
  center: number
  side: 'left' | 'right'
}

/** `makeCage` input: a local frame, the material patch and the tissue material. */
export interface CageSpec extends CageMaterial {
  apex: Vector3
  normal: Vector3
  tangent: Vector3
  width: number
  height: number
  depth: number
  points: CagePoint[]
  sign: number
}

export interface CageMaterial {
  preload: number
  mu: number
  damping: number
  support: number
  gravity: number
  lowerSupport?: number
  limit?: number
}

export interface CageBinding {
  i: number
  edge: number
  weights: number[]
}

/** Cage bindings by material patch, kept for one drag (`torsoPreview`). */
export type CageBindingCache = Map<CagePoint[], CageBinding[]>

/** `makeCage`: a settled soft-tissue cage (`rest.breastCages`, `rest.gluteCages`). */
export interface Cage extends CageMaterial {
  rest: Vector3[]
  root: Vector3
  normal: Vector3
  sign: number
  bindings: CageBinding[]
  depth: number
  height: number
  /** Settled offsets of the upright body (`settleCages`). */
  upright?: Vector3[]
}

/** A particle of `tissue`. */
export interface TissueNode {
  rest: Vector3
  pos: Vector3
  old: Vector3
  velocity: Vector3
  mass: number
  volumeGrad: Vector3
  pinned: boolean
  inv: number
}

/** A tetrahedron of `tissue`. */
export interface TissueElement {
  points: TissueNode[]
  grad: Vector3[]
  volume: number
  ld: number
  lh: number
}

/** The frame a cage motion drives: posed joints and the skinned surface it displaces. */
export interface CageFrame {
  rotations: ArrayLike<number>
  joints: ArrayLike<number>
  positions: Float32Array
}

/** Mass, volume ratio and Jacobian diagnostics of one tissue cage (`epic/tissue.ts`). */
export interface TissueStats {
  mass: number
  volumeRatio: number
  minJ: number
  elements: number
}

/** Saved state of one cage controller (`cageMotion` `snapshot` / `restore`). */
export type CageSnapshot = Float64Array | null

/** Saved state of `softBodyMotion`: one cage snapshot, or a chest/hip pair. */
export type SoftBodySnapshot = CageSnapshot | [CageSnapshot, CageSnapshot]

/** Soft-body controller returned by `softBodyMotion` (one or two cage pairs). */
export interface SoftBodyMotion {
  apply(frame: CageFrame, time?: number, seek?: boolean): void
  snapshot(): SoftBodySnapshot
  // Method syntax: `softBodyMotion` may return either a one- or two-cage controller,
  // and each accepts snapshots produced by a controller with the same cage layout.
  restore(state: SoftBodySnapshot | undefined): void
  stats(): TissueStats[]
}

/** One row of `breastControls` / `gluteControls` before `.map`. */
export type TissueControlRow = [id: string, label: string, min: number, max: number, unit: string, tip: string]

export interface TissueControl {
  id: string
  label: string
  min: number
  max: number
  unit: string
  tip: string
  step: number
}

// ---------------------------------------------------------------------------------------------
// epic/sculpt.ts, epic/refine.ts, epic/shin.ts

/** The sculpt amounts of `s.detail` the epic sculpt passes read, by `localControls` id. */
export interface SculptAmounts {
  contour?: number
  shinDefinition?: number
  ankles?: number
  feet?: number
  length?: number
  instep?: number
  head?: number
  hands?: number
  taper?: number
  deltoid?: number
  posture?: number
  abdomen?: number
  armProfile?: number
  forearmProfile?: number
  armCap?: number
  wristTaper?: number
  forearmTaper?: number
  muscleDefinition?: number
}

// ---------------------------------------------------------------------------------------------
// Sculpted rest shapes and the measurement drag

/**
 * A rest shape after the sculpt passes (`epic/sculpt.ts`, `epic/torso.ts`). Its `breastCages` and
 * `gluteCages` hold `Cage[] | null`; they stay `unknown` as in `RestShape` so any rest flows in.
 */
export type SculptedRest = RestShape & {
  /** Positions before the torso sculpt (`shapeTorso`). */
  torsoBase?: Float32Array
  /** Normals the muscle definition displaced along (`epic/sculpt.ts`). */
  definitionNormals?: Float32Array
}

/** An epic frame whose rest carries the sculpt fields. */
export type SculptedFrame = EpicFrame & {rest: SculptedRest}

/** Moves positions by a fixed displacement (`epic/torso.ts` `displacement`). */
export type Displace = (positions: Float32Array) => void

/**
 * `options.measurementPreview` (`app/measurement-preview.ts`): native solve and sculpt state
 * carried across a measurement drag. `epic/blend.ts`, `epic/index.ts` and `epic/torso.ts` read
 * and fill it.
 */
export interface MeasurementPreview {
  /** The worker's latest solve. */
  sample?: {anchor: Float32Array; raw: Float32Array}
  fixedSculpt?: boolean
  sculpt?: {surface: Displace; skeleton: Displace; surveyCorrection: unknown}
  skin?: SparseSkin
  posed?: Displace
  bind?: Displace
  cages?: {breastCages?: unknown; gluteCages?: unknown}
}

/** `options.posePreview` as the epic solve reads it. */
export interface EpicPosePreview {
  face?: unknown
  posed?: Displace
}

/** Options of the epic `evaluate`: the shared options with the epic drag states narrowed. */
export interface EpicEvaluateOptions extends Omit<EpicSolveOptions, 'measurementPreview' | 'posePreview' | 'detail'> {
  measurementPreview?: MeasurementPreview
  posePreview?: EpicPosePreview
  detail?: BodyDetail
  /** Weld the face to the body (`head/weld.ts`); read by blended identities. */
  coupledFace?: boolean
  /** Solve the body state only, without the head (`state/index.ts` `creatorFiles`). */
  bodyStateOnly?: boolean
}

/** `loadEpic` options. */
export interface LoadEpicOptions {
  bytes?: Uint8Array<ArrayBuffer>
  onProgress?: ProgressCallback
  poseSkin?: EpicArchive['poseSkin']
  native?: boolean
}

/** `epic/surface-preview.ts` `surfacePreview`: the reused preview frame. */
export interface SurfacePreviewFrame {
  base: Float32Array
  positions: Float32Array
  normals: Float32Array
  delta: Float32Array
  scale: number
  /** Remeasured tapes (`epic/torso.ts` `torsoPreview`). */
  values?: number[]
}

// ---------------------------------------------------------------------------------------------
// Posing callbacks

/** Poser options: the epic options with joint angles as plain arrays (`epic/stance.ts` builds them). */
export interface PoserOptions extends Omit<EpicEvaluateOptions, 'angles' | 'manualAngles'> {
  angles?: Record<string, number[] | number>
  manualAngles?: Record<string, number[] | number>
}

/** The stance-corrected poser (`posing/index.ts` `createPoser`, wrapped by `stanceSolver`). */
export type EpicPoser = (rest: RestShape, poseId: string, options: PoserOptions) => EpicPoseOut

/** What the poser returns, as the epic modules read it. */
export interface EpicPoseOut {
  positions: Float32Array
  joints: Float32Array
  rotations: Float32Array
  skin: SparseSkin
  skinMatrices: Float64Array | null
  poseEuler: Float64Array
  localTRS: Float64Array | null
  balancedShoulders: boolean
}

// ---------------------------------------------------------------------------------------------
// presets/epic.ts

/** One entry of the offline preset index (`loadEpicPresetFile`). */
export interface PresetEntry {
  name: string
  kind: 'preset' | 'fixed'
  size: number
  sha256: string
  deltaSize?: number
  deltaSHA256?: string
  version?: unknown
  model?: unknown
  scale: number
  floor: boolean
  source?: string
  faceId?: string | null
  head?: HeadSettings
  /** Archived measurement name → value. */
  targets?: Record<string, number>
}

/** Options of the preset readers: an abort signal, or a directory for the offline index builder. */
export interface PresetReadOptions {
  signal?: AbortSignal
  directory?: string
}

/** `projectedState` entry: the stored scale and grounding of a Creator state. */
export interface ProjectionEntry {
  scale?: number
  name?: string
  faceId?: string | null
  floor?: boolean
  head?: HeadSettings
}

/** `capture` description. */
export interface CaptureDescription {
  id: string
  name: string
  kind: string
  faceId?: string | null
  scale?: number
  floor?: boolean
  head?: HeadSettings
}

/** `capture` data: a rest surface in centimetres with its bind. */
export interface CaptureData {
  raw: RawCoefficients
  positions: ArrayLike<number>
  restJoints: Float32Array
  restRotations: Float32Array
  skin?: SparseSkin
  zeroDelta?: (() => {restPositions: Float32Array; restJoints: Float32Array}) | null
}

/** A blend drag's donor weights. */
export interface DonorWeight {
  weight: number
}

/** `mix` options: one blend layer. */
export interface MixOptions {
  type?: BlendType
  region?: string | string[]
  symmetry?: boolean
  sourceFrame?: EpicFrame
  head?: HeadSettings
}

/** `previewRig`: the shared poser and fold finisher. */
export interface PreviewRig {
  pose: EpicPoser
  finish: ReturnType<typeof import('../extremities/folds.ts').createFolds>
}

/** A capture's surface and bind as `reconstruct` returns them. */
export interface Reconstructed {
  positions: Float32Array
  restJoints: Float32Array
}

/** `withoutResidual`: a rest without the authored residuals, metres. */
export interface ResidualFree {
  restPositions: Float32Array
  restJoints: Float32Array
}

/**
 * `head/index.ts` (B06, untyped) `apply` as the preset library calls it: its inferred signature
 * makes every argument required, though `settings` and `inspectTeeth` have defaults.
 */
export type HeadApply = (
  rest: {positions: Float32Array},
  settings?: Partial<HeadSettings>,
  inspectTeeth?: boolean,
  preview?: unknown,
) => {head: HeadFrame}

/** The head runtime's library of Creator face presets, as `epic/projection.ts` and the blends probe it. */
export interface HeadPresetIndex {
  nativePresets?: Record<string, unknown>
}

/** `capture`: an identity file whose Creator state the importer fills in (`state/body.ts`). */
export type CapturedIdentity = Omit<IdentityFile, 'creatorState'> & {creatorState?: CreatorBodyFile['creatorState']}

/** `mix`: one evaluated blend layer. */
export interface BlendMixResult {
  source: IdentityFile
  active: ActiveDonor<IdentityFile>[]
  raw: Float32Array
  result: BlendedFields
  shape: boolean
  selection: RegionSelection
}

/** A blend source row: an opened identity and its weight. */
export interface BlendSourceRow {
  file: IdentityFile
  weight?: number | null
}

export type BlendMix = (source: IdentityFile, sources: BlendSourceRow[], options: MixOptions) => BlendMixResult | null

/** `dragFields` `sample`: blended controls and the rest fields of one drag position. */
export interface DragSample {
  raw: RawCoefficients
  scale: number
  positions: Float32Array
  restJoints: Float32Array
}

/** `dragFields`: the blend's endpoints, linear in the donor weights when `linear`. */
export interface DragFields {
  linear: boolean
  sample(sources: DonorWeight[]): DragSample
  controls(sources: DonorWeight[]): {raw: RawCoefficients; scale: number}
}

/** `dragPose`: poses one drag sample with the drag's fixed sculpt and binding. */
export type DragRender = (sample: DragSample, poseId: PoseId, options: EpicEvaluateOptions) => EpicFrame
