// Batch B05 (conform, wardrobe, content, lips): shapes local to the template conformation, the
// studio wardrobe, the built-in content recipes and the lip presets. Phase 1c merges them into
// the shared files. The template and face fitting workers reach `conform/*` through this file,
// so it imports neither `context.ts` nor a DOM-only name, and no bridge to a page module.
import type {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Material,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Skeleton,
  Vector3,
} from 'three'
import type {Topology} from './geometry.ts'
import type {EpicArchive} from './engine.ts'
import type {EpicFrame} from './frame.ts'
import type {EditorState, Look} from './state-link.ts'

// ---------------------------------------------------------------------------------------------
// conform/fit-*: the template fitter

/** `conform/fit-runtime.ts` `packModel`: copies of the rig arrays the template solver reads (centimetres). */
export type FitModel = Pick<
  EpicArchive,
  | 'vertexCount'
  | 'jointNames'
  | 'rawNames'
  | 'surface'
  | 'dependent'
  | 'base'
  | 'globalBasis'
  | 'basisOffsets'
  | 'basisIds'
  | 'basis'
  | 'offsets'
  | 'jointIds'
  | 'weights'
  | 'jointBase'
  | 'jointBasis'
  | 'jointRotation'
  | 'parents'
  | 'triangles'
> & {topology: Topology}

/** One request of the template solver (`conform/fit.ts` `fitTemplate` → `templateSolver(...).run`). */
export interface TemplateFitRequest {
  /** Template points, centimetres. */
  positions: Float32Array
  /** Welded vertex id per template point, or `null` for the full welded order. */
  ids: Int32Array | null
  scale: number
  /** Bits: 1 mask, 2 fit pose, 4 fit rotation, 8 lock scale, 16 lock translation, 32 world rotations, 64 volume seed. */
  flags: number
  strength: number
  /** 342 world XYZW quaternions or 342 local XYZ Euler triplets; `null` to solve the pose. */
  inputAngles: Float32Array | null
}

/** What one template solve returns (`conform/fit-template.ts` `run`). */
export interface TemplateFitSolve {
  elapsed: number
  /** Control names: raw, globals, root translation and the pose drivers. */
  names: string[]
  /** Counters and the cost history: samples, pose drivers, weight, initial cost, iterations, … */
  info: Float32Array
  raw: Float32Array
  scale: number
  /** The 580 solved controls. */
  gui: Float32Array
  fittedPositionsCm: Float32Array
  vertexDeltasCm: Float32Array
  seamDeltasCm: Float32Array
  reconstructedPositionsCm: Float32Array
}

/** `conform/fit-volume.ts` `estimateEnds`: hand and foot joints refitted in the new rest frame. */
export interface EndEstimate {
  positions: Float32Array
  rotations: Float32Array
  deltas: Float32Array
}

/** The arguments of `estimateEnds` after the archive: positions, joints, rotations, scale, reference, reference joints. */
export type EndEstimateArgs = [
  positions: Float32Array,
  joints: Float32Array,
  rotations: Float32Array,
  scale: number,
  reference: Float32Array,
  referenceJoints: Float32Array,
]

/** The arguments of `jointDeltas`: the fitted joints, the target joints and the scale. */
export type JointDeltaArgs = [baseline: Float32Array, target: Float32Array, scale: number]

/** The template solver, in the page (`templateSolver`) or behind the worker (`conform/fit.ts` `background`). */
export interface TemplateFitter {
  run(cfg: TemplateFitRequest): Promise<TemplateFitSolve>
  jointDeltas(...args: JointDeltaArgs): Float32Array | Promise<Float32Array>
  estimate(...args: EndEstimateArgs): EndEstimate | Promise<EndEstimate>
  dispose?(): void
}

/** A request as the fit worker reads it: the sequence id and exactly one of the other keys. */
export interface FitWorkerMessage {
  id: number
  init?: {model: FitModel; root: string}
  request?: TemplateFitRequest
  joints?: JointDeltaArgs
  estimate?: EndEstimateArgs
}

/** A fit worker reply as its owner reads it: `error` is set on failure. */
export interface FitWorkerReply {
  id: number
  value?: unknown
  error?: string
}

/** A pending request of the fit worker's owner. */
export interface FitTask {
  resolve(value: unknown): void
  reject(reason: unknown): void
}

/** A list `conform/fit.ts` validates with `every`: an array or a typed array. */
export type CheckedNumbers = ArrayLike<number> & {every(test: (value: number) => boolean): boolean}

/** Options of `conform/fit.ts` `fitTemplate`. */
export interface TemplateFitOptions {
  /** Welded vertex id per template point. */
  ids?: ArrayLike<number> | null
  /** Target joint centres, centimetres. */
  jointsCm?: CheckedNumbers | null
  scale?: number
  lockScale?: boolean
  lockTranslation?: boolean
  fitPose?: boolean
  fitRotation?: boolean
  mask?: boolean
  strength?: number
  signal?: AbortSignal
  estimateJoints?: boolean
  /** 342 world XYZW quaternions. */
  jointRotations?: ArrayLike<number> | null
  /** 342 local XYZ Euler triplets, radians. */
  jointRotationsRad?: CheckedNumbers | null
  robustPose?: boolean
}

/** RMS and maximum distance between two point sets, millimetres. */
export interface FitError {
  rmsMm: number
  maxMm: number
}

/** `fitTemplate` diagnostics. */
export interface TemplateFitDiagnostics {
  solver: 'js'
  poseRetry: {initialRmsMm: number | null; alternativeRmsMm: number | null; accepted: boolean} | null
  estimateJoints: boolean
  rotationsSupplied: boolean
  samples: number
  keypoints: number
  poseDrivers: number
  keypointWeight: number
  iterations: number
  costHistory: number[]
  neckSeam: boolean
  rbfSolvers: number
  twistSwingSetups: number
  elapsedMs: number
  rmsMm: number
  maxMm: number
  initial: FitError
  fit: FitError
  reconstructed: FitError
  neutral: FitError
  joints?: {before: FitError; after: FitError}
}

/** `conform/fit.ts` `fitTemplate`: the fitted identity and its rest shape, centimetres. */
export interface TemplateFit {
  /** The editor's 288-value symmetric projection. */
  prior: number[]
  raw: Float32Array
  scale: number
  translationCm: Float32Array
  gui: Float32Array
  /** Pose driver name → solved value. */
  pose: Record<string, number>
  diagnostics: TemplateFitDiagnostics
  fittedPositionsCm: Float32Array
  vertexDeltasCm: Float32Array
  seamDeltasCm: Float32Array
  restPositionsCm: Float32Array
  reconstructedPositionsCm: Float32Array
  fittedJointsCm: Float32Array
  jointDeltasCm: Float32Array | null
  restJointsCm: Float32Array
  restRotations: Float32Array
}

/** A pose driver of the fitter: joint, axis (0 x, 1 y, 2 z) and control id. */
export interface FitAxis {
  j: number
  k: number
  id: number
}

/** `conform/fit-skeleton.ts` `skeleton`: the pose kinematics of the fitter. */
export interface FitSkeleton {
  evaluate(state: Float64Array, centers: ArrayLike<number>, capture?: boolean): Float64Array
  fromAngles(state: Float64Array, angles: Float32Array): void
  capture(state: Float64Array, centers: ArrayLike<number>): FitPoseCapture
  bind: Quaternion[]
}

/** `skeleton(...).capture`: the posed rig of a solved state. */
export interface FitPoseCapture {
  posedJointsCm: Float32Array
  posedRotations: Float32Array
  posedLinear: Float32Array
  posedDefinition: Float32Array
  posedLocalScales: Float32Array
  posedTargets: Float32Array
  posedActivations: Float32Array
}

/** `conform/fit-step.ts` `optimizer(...).evaluate`: one evaluated state. */
export interface FitFrame {
  state: Float64Array
  raw: Float32Array
  rest: Float32Array
  centers: Float64Array
  palette: Float64Array
  /** Blended skin matrices (12 per vertex) while posed, else `null`. */
  blend: Float64Array | null
  positions: Float32Array
}

/** Options of one Gauss-Newton step. */
export interface FitStepOptions {
  active: Uint8Array
  penalty: Float64Array
  symmetry?: boolean
  damping?: number
  poseChain?: number
}

/** Adds one residual: a pin (no normal) or a distance along a normal; `isJoint` follows a joint centre. */
export type FitConstraint = (
  i: number,
  tx: number,
  ty: number,
  tz: number,
  weight: number,
  nx?: number,
  ny?: number,
  nz?: number,
  isJoint?: boolean,
) => void

/** A pose derivative block of one joint: control id and the 12 derivative entries. */
export interface FitPoseDerivative {
  id: number
  d: Float64Array
}

/** A rigid fit of paired samples (`conform/fit-volume.ts` `volume`). */
export interface VolumeFit {
  center: Vector3
  destination: Vector3
  rotation: Quaternion
}

/** A weighted sample: vertex and weight. */
export type VolumeSample = [vertex: number, weight: number]

// ---------------------------------------------------------------------------------------------
// conform/face-*: the facial region fitter

/** One region of the face fitting model (`conform/face-fit-model.ts`). */
export interface FaceFitPatch {
  id: string
  index: number
  /** Model point ids (joints first), ascending. */
  ids: Uint32Array
  weights: Float32Array
  /** `modes` columns of `3 * ids.length` floats. */
  pca: Float32Array
  modes: number
  origin: number[]
}

/** `conform/face-fit-model.ts` `readFaceFitModel`: the neutral points, the head mask and the regional bases. */
export interface FaceFitModel {
  mean: Float32Array
  mask: Float32Array
  patches: FaceFitPatch[]
}

/** A region while `fitRegions` solves (`conform/face-fit-regions.ts` `region`). */
export interface FaceRegionBlock {
  ids: Uint32Array
  weights: Float32Array
  modes: number
  offset: number
  /** The PCA columns, then three translations and three infinitesimal rotations (all but the neck). */
  columns: Float32Array[]
  base: Float64Array
  local: Float64Array
  world: Float64Array
  rotation: Quaternion
  shift: Vector3
  frame: Matrix4
  diagonal: Float64Array
  factor: Float64Array
}

/** The face parts the fitter reads, by name (`head`, `teeth`, `eyeLeft`, `eyeRight`), centimetres. */
export type FaceTarget = {[part: string]: ArrayLike<number> | null | undefined}

/** Aligned face parts by name (`joints` and the four parts), centimetres. */
export type FaceParts = {[part: string]: Float32Array | undefined}

/** `conform/face-solve.ts` `solveFace`. */
export interface FaceSolve {
  /** Per mesh (`joints`, `head`, `teeth`, `eyeLeft`, `eyeRight`): the solved change. */
  delta: Record<string, Float32Array>
  /** One row per region: 1, translation (mm), quaternion, PCA weights. */
  patches: number[][]
}

/** A face worker request (`conform/face.ts` `solve`). */
export interface FaceWorkerMessage {
  /** The page's base URL. */
  base: string
  parts: FaceParts
}

/** A face worker reply as `conform/face.ts` reads it: `error` is set on failure. */
export interface FaceWorkerReply {
  value?: FaceSolve
  error?: string
}

/** A similarity registration (`conform/alignment.ts` `solveAlignment`): a rigid matrix and a separate scale. */
export interface Alignment {
  matrix: number[]
  scale: number
}

/** Options of `solveAlignment`. */
export interface AlignmentOptions {
  translation?: boolean
  rotation?: boolean
  scale?: boolean
  /** One non-negative weight per point. */
  mask?: ArrayLike<number>
}

/** `conform/face.ts` `conformFace`: the neutral meshes of the fitted face. */
export interface FaceConform {
  /** Mesh name → neutral points, centimetres. */
  snapshot: Record<string, ArrayLike<number>>
  templateFit: unknown
  transforms: Record<string, Alignment>
  diagnostics: Record<string, FitError>
}

/** A region of the face model as the head binds it (`conform/face-projection.ts` `bindFaceModel`). */
export interface BoundFacePatch extends Omit<FaceFitPatch, 'origin'> {
  origin: Float32Array
  /** Head vertex → row in `ids`, `-1` when absent. */
  row: Int32Array
  /** Per-mode quantization scale. */
  quant: Float32Array
}

/** The landmark table rows `bindFaceModel` checks a region against (`head/archive.ts` `readHead`). */
export interface FacePatchTemplate {
  id: string
  modes: number
  ids: ArrayLike<number> & {every(test: (value: number, index: number) => boolean): boolean}
  row: Int32Array
}

/** A bound region with the head's adjacency and the projection cache (`head/identity.ts`). */
export interface FaceRegion extends Omit<BoundFacePatch, 'ids' | 'pca' | 'origin'> {
  ids: Uint32Array | Uint16Array
  pca: Float32Array | Int16Array
  origin: Float32Array | number[]
  /** Regions sharing a point with this one. */
  neighbours: number[]
  mirror?: string
  /** Cached by `projection`. */
  projection?: {values: Float64Array; points: Float32Array}
}

/** A sculpt detail applied on top of a region (`head/identity.ts`). */
export interface FaceDetailPatch {
  unit: number
  offsets: Float32Array
}

/** The editable transform and shape of one region (`head/identity.ts`). */
export interface FaceRegionState {
  weights: Float64Array | number[]
  quaternion: Quaternion
  scale: number
  translation: number[]
  details: {patch: FaceDetailPatch; amount: number}[]
}

/** One blend source: a region state table and its weight. */
export interface FaceBlendSource {
  src: FaceRegionState[]
  weight: number
}

// ---------------------------------------------------------------------------------------------
// conform/apply.ts, conform/body.ts, conform/match.ts, conform/topology.ts

/** The template parts a mesh can fill. */
export type ConformSlot = 'combined' | 'body' | 'head' | 'teeth' | 'eyeLeft' | 'eyeRight'
/** The four facial neutral meshes (`HeadNeutral` fields read by conform and template export). */
export type FaceConformSlot = 'head' | 'teeth' | 'eyeLeft' | 'eyeRight'

/** A joint of an imported GLB rig (`conform/geometry.js` `readGLB`), metres. */
export interface MeshJoint {
  position?: number[]
  rotation?: number[]
}

/** A read mesh (`conform/geometry.js` `readGeometry`): positions in centimetres, OBJ or GLB. */
export interface ConformMesh {
  format?: string
  name?: string
  positions: Float32Array
  uv: Float32Array
  triangles: ArrayLike<number>
  /** UV id per triangle corner, `-1` without UVs. */
  tex: Int32Array
  joints?: Map<string, MeshJoint>
}

/** `conform/topology.ts` `layout`: a Creator template's polygons and UVs. */
export interface TemplateLayout {
  slot: string
  /** Welded point count. */
  count: number
  name: string
  /** The body's welded ids in the combined order: `body` only, `null` for `combined`, unset for the face parts. */
  ids: Uint32Array | null | undefined
  uv: Float32Array
  /** Layout corner → welded vertex. */
  vertex: Uint32Array
  /** Layout corner → UV. */
  tex: Uint32Array
  /** Four corners per polygon, `-1` pads a triangle. */
  faces: Int32Array
  triangleCount: number
}

/** `conform/match.ts` `indexLayout`: the template's triangles by sorted corner key, and its UV grid. */
export interface TemplateIndex {
  triangles: Map<number, number>
  grid: Map<number, number[]>
}

/** Options of `matchTemplate`. */
export interface MatchOptions {
  byUV?: boolean
  seamToleranceCm?: number
}

/** `conform/match.ts` `matchTemplate`: the mesh in template order. */
export interface TemplateMatch {
  positions: Float32Array
  /** Mesh point → welded template vertex. */
  map: Int32Array
  split: number
  maxSeamCm: number
  mode: string
  byUV: boolean
  slot: string
  ids: Uint32Array | null | undefined
}

/** `conform/apply.ts` `preparePart`, or a part a custom fit hands over directly. */
export interface ConformPart {
  slot?: string
  positions?: Float32Array
  ids?: ArrayLike<number> | null
  mesh?: ConformMesh
  /** A custom scan fit that replaces the body solve (`app/custom-dialog.js`). */
  customFit?: BodyConform
  /** A custom face fit that replaces the face solve. */
  customFace?: FaceConform
}

/** The parts of one conform operation, by slot. */
export type ConformParts = {[slot: string]: ConformPart | undefined}

/** Options of `conformBody`, `bakeBody`, `preparePart` and `buildConform` (`app/conform-dialog.js`). */
export interface ConformOptions {
  units?: 'auto' | 'cm' | 'm' | 'mm'
  byUV?: boolean
  seamToleranceCm?: number
  fitPose?: boolean
  /** `fit` solves the joints, `import` reads the GLB rig, `keep` keeps the current ones. */
  joints?: 'fit' | 'import' | 'keep'
  estimateJoints?: boolean
  useRotations?: boolean
  signal?: AbortSignal
  isolate?: boolean
  fitCombinedHead?: boolean
  replaceMesh?: boolean
  bodyDelta?: number
  translation?: boolean
  rotation?: boolean
  scale?: boolean
  head?: EditorState['head']
}

/** `conform/body.ts` `conformBody`: the template fit grounded in metres. */
export interface BodyConform extends TemplateFit {
  positions: Float32Array
  centres: Float32Array
  rotations: Float32Array | null
  variant: string | undefined
  /** A custom fit's face (`conform/custom`). */
  face?: FaceConform
}

/** The neutral frame a conform starts from (`conform/apply.ts` `neutralFrame`), metres. */
export interface NeutralFrame {
  s: EditorState
  restPositions: Float32Array
  restJoints: Float32Array
  restRotations: Float32Array
}

/** The report of one conform (`ctx.lastConform`). */
export interface ConformReport {
  name: string
  source: string[]
  body?: TemplateFitDiagnostics
  face?: Record<string, FitError>
  alignment?: Record<string, Alignment>
  scale?: number
}

/** A digit control as `conform/apply.ts` reads it (`extremities/controls.ts` `digitControls`, B09, is untyped). */
export interface DigitControlRef {
  id: string
  kind: string
}

/** The editor members `conform/apply.ts` writes besides the document: the guide overlays and the drawer. */
export interface ConformEditor {
  marker: unknown
  gauge: unknown
  lastConform: ConformReport | undefined
  drawer(id: string | null): void
}

// ---------------------------------------------------------------------------------------------
// wardrobe/*: the studio wardrobe

/** The epic body the wardrobe pieces fit to (`studio/figure.ts` passes the engine root). */
export type WardrobeBody = Pick<
  EpicArchive,
  'anchor' | 'triangles' | 'topology' | 'jointNames' | 'vertexCount' | 'offsets' | 'jointIds' | 'weights'
>

/** The frame the wardrobe follows: the posed surface, its joints, the measurements (`values[7]`) and the tape samples (the satin skirt). */
export type WardrobeFrame = Pick<EpicFrame, 'positions' | 'normals' | 'joints' | 'stature' | 'values' | 'samples'>

/** The look fields the wardrobe reads. */
export type WardrobeLook = Partial<
  Pick<
    Look,
    | 'clothing'
    | 'outer'
    | 'bottom'
    | 'head'
    | 'shade'
    | 'top'
    | 'shorts'
    | 'trim'
    | 'scarfColor'
    | 'outerFit'
    | 'bottomFit'
    | 'bottomLength'
  >
>

/** A built-in or imported garment: `update` fits it to the frame and returns its object. */
export interface WardrobePiece {
  update(m: WardrobeFrame, look: WardrobeLook, limit?: ContactLimit | null, coat?: ArrayLike<number>): Mesh | Group
  dispose(): void
}

/** The studio wardrobe slots. */
export type WardrobeSlot = 'outer' | 'bottom' | 'head'

/** `wardrobe/ease.ts` `contactLimit(...)(m)`: caps the fabric allowance at a surface point by the room to nearby body surfaces. */
export type ContactLimit = (
  v: FabricVertex,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  amount: number,
) => number

/** A point of a cut pattern on the neutral skin (`wardrobe/tailor.ts` `fabricPoint`). */
export interface FabricPoint {
  /** Signed distance inside the pattern edge. */
  d: number
  /** 0 waist or top, 1 cuff or ankle, 2 neck or waistband. */
  edge: number
  u: number
  v: number
  x: number
  y: number
  z: number
  side: number
}

/** A vertex of the cut garment: a point on the skin edge `a`–`b` at `t`. */
export interface FabricVertex extends FabricPoint {
  a: number
  b: number
  t: number
  /** Set by `cut` once every vertex exists. */
  pressure: number
  bend: number
  sleeve: number
}

/** A cut vertex the relaxation moves. */
export interface RelaxedVertex {
  i: number
  relax: number
  passes: number
}

/** A back-of-knee vertex spanning the crease: blend amount and the weighted ring points. */
export interface KneeKnot {
  i: number
  blend: number
  weights: [id: number, weight: number][]
}

/** A cut garment (`wardrobe/tailor.ts` `cut`). */
export interface TailoredPiece {
  vertices: FabricVertex[]
  geometry: GarmentGeometry
  topo: Topology
  active: RelaxedVertex[]
  bridge: KneeKnot[]
  work: Float32Array
  source: Float32Array
  normal: Float32Array
  /** Knee flex, 0..1 (set per frame). */
  bend?: number
}

/** The fabric allowance of a cut vertex (`easeAt`). */
export interface FabricEase {
  amount: number
  ratio: number
  value: number
}

/** The attributes of a garment geometry (`wardrobe/core.ts` `createGeometry`). A type alias, so it fits three's attribute record. */
export type GarmentAttributes = {
  position: BufferAttribute
  normal: BufferAttribute
  color: BufferAttribute
  uv: BufferAttribute
  skinIndex: BufferAttribute
  skinWeight: BufferAttribute
}

/** A garment geometry with the attributes `createGeometry` sets. */
export type GarmentGeometry = BufferGeometry<GarmentAttributes>

/** The skin attributes `wardrobe/core.ts` `weights` writes. */
export type SkinAttributes = Pick<GarmentAttributes, 'skinIndex' | 'skinWeight'>

/** Garment colours (`wardrobe/core.ts` `colors`). */
export interface GarmentColors {
  base: Color
  trim: Color
}

/** A mesh whose material can be released (`wardrobe/core.ts` `release`). */
export type ReleasableMesh = Mesh<BufferGeometry, Material | Material[]>

/** One row of the satin skirt: a hem offset in millimetres or a fraction of the drop, a lift, a trim amount and a tone. */
export interface SatinRow {
  mm?: number
  f?: number
  h: number
  t: number
  value: number
  embroidery?: number
}

/** The head frame of the scarf (`wardrobe/wrap.ts` `fitting(...)(m, coat)`). */
export interface WrapFrame {
  origin: Vector3
  x: Vector3
  y: Vector3
  z: Vector3
  scale: number
  topY: number
  chinY: number
  foreheadY: number
  radius(h: number, a: number): number
  height(i: number, dx: number, dz: number): number
}

/** A node of the garment fitting BVH (`wardrobe/import.ts` `searchSurface`): a leaf of triangle ids, or two children. */
export type SurfaceNode =
  | {box: Box3; ids: number[]; left?: undefined; right?: undefined}
  | {box: Box3; ids?: undefined; left: SurfaceNode; right: SurfaceNode}

/** A garment point bound to the body: its nearest triangle and the offset in that triangle's frame. */
export interface GarmentSample {
  ids: number[]
  coeff: number[]
  x: number
  y: number
  z: number
}

/** A material of an imported garment, with the members the wardrobe sets when they exist. */
export type GarmentMaterial = Material & {color?: Color; wireframe?: boolean}

/** A node of an imported GLB scene as `loadGarment` probes it: meshes add these members. */
export type GLBNode = Object3D & {
  isMesh?: boolean
  isInstancedMesh?: boolean
  isSkinnedMesh?: boolean
  geometry?: BufferGeometry
  material?: GarmentMaterial | GarmentMaterial[]
  skeleton?: Skeleton
  getVertexPosition?(index: number, target: Vector3): Vector3
}

/** The nearest body triangle of a garment point. */
export interface SurfaceHit {
  ids: number[]
  coeff: number[]
  near: Vector3
}

/** An imported garment panel. */
export interface ImportedPanel {
  mesh: Mesh<BufferGeometry, GarmentMaterial | GarmentMaterial[]>
  mats: GarmentMaterial[]
  original: (Color | undefined)[]
  fit?: (m: WardrobeFrame, ease: number) => void
}

/** Options of `loadGarment` and `importGLB`. */
export interface GarmentImportOptions {
  slot?: WardrobeSlot
  fit?: 'auto' | 'anchor'
}

/** `loadGarment(...).info`. */
export interface GarmentImportInfo {
  slot: string
  fit: string
  meshes: number
  vertices: number
  name: string
}

/** A loaded GLB garment (`wardrobe/import.ts` `loadGarment`). */
export interface ImportedGarment extends WardrobePiece {
  group: Group
  update(m: WardrobeFrame, look: WardrobeLook): Group
  info: GarmentImportInfo
}

/** A file or blob `readLocalGLB` reads. */
export interface GLBFile {
  arrayBuffer(): Promise<ArrayBuffer>
}

/** What `readLocalGLB` accepts: a file or blob, bytes or a buffer. */
export type GLBInput = GLBFile | ArrayBufferView | ArrayBuffer

// ---------------------------------------------------------------------------------------------
// lips/*: lip maps and presets

/** Where a packed lip map came from. */
export type LipMapSource = 'photo' | 'generated'

/** Control values by id. */
export type LipValues = Record<string, number>

/** A portable lip recipe (`lips/recipe.ts` `captureLipPreset`, `checkedLipRecipe`). */
export interface LipRecipe {
  /** Mouth face sliders. */
  values: LipValues
  /** Lip anatomy by side (`left`, `right`). */
  anatomy: Record<string, LipValues>
  /** Mouth expression channels. */
  expression: LipValues
  /** Lip material: look fields by id, plus `lipMap`. */
  look: Record<string, unknown>
}

/** A checked saved lip preset (`checkedLipPreset`); `LipPreset` in `state.ts` is its stored form. */
export interface CheckedLipPreset extends LipRecipe {
  id: string
  name: string
  thumb: string
}

/** A lip material control (`portrait/complexion.ts` `appearanceControls`, `portrait/accents.ts` `accents`, B08). */
export interface LipFinishControl {
  id: string | number
  group: string
  type?: string
  min?: number
  max?: number
  default?: string | number
}

/** A preset table by id (`head/catalog.ts` `allPresets`, `allExpressionPresets`, B06): each entry's slider values. */
export type PresetValueTable = Record<string, {values?: LipValues} | undefined>

// ---------------------------------------------------------------------------------------------
// content/*

/** The source of a built-in foot preset (`content/foot-presets.ts` `preset`). */
export interface FootPresetSource {
  id: string
  name: string
  description: string
  /** Resting curl per toe, big toe first. */
  curl: number[]
  tip: number
  /** Foot controls by id; the presets set different subsets. */
  digits: Record<string, number | undefined>
  detail: Record<string, number | undefined>
}

/** The pattern parts `isBandStack` reads. */
export interface BandLayout {
  bands: readonly unknown[]
  paths: readonly unknown[]
}
