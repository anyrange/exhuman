// Batch B03 (dna, rig): shapes local to the DNA codecs and the local rig builders.
// Phase 1c merges them into the shared files.
import type {Bone, BufferGeometry, Matrix4, Object3D, Quaternion, Skeleton, Vector3} from 'three'
import type {SparseSkin} from './geometry.ts'
import type {EpicEvaluateOptions, ResidualFree} from './B01.ts'
import type {BodyTargets, EpicEngine, HeadRuntime, PoseId} from './engine.ts'
import type {EpicFrame, HeadFrame} from './frame.ts'
import type {CreatorRoot, EditorState, HeadSettings, RigSettings} from './state.ts'

// ---------------------------------------------------------------------------------------------
// dna/format.ts

/** What `fileBytes` accepts: a picked file or bytes already in memory. */
export type DNAInput = (Blob | ArrayBuffer | ArrayBufferView) & {name?: string}

/** One section of a DNA file (`directory`). */
export interface DNALayer {
  /** Four lower-case characters: `desc`, `defn`, `bhvr`, `geom`, … */
  key: string
  revision: number
  payload: Uint8Array
}

/** `directory(bytes)`: the version and the sections by key. */
export interface DNADirectory {
  version: string
  layers: Map<string, DNALayer>
}

/** `descriptor(data)`: the descriptor layer, with the settings bytes after the metadata. */
export interface DNADescriptor {
  name: string
  /** Six identity bytes (archetype, gender, age, …). */
  identity: Uint8Array
  meta: Map<string, string>
  units: number[]
  axes: number[]
  lods: number
  complexity: string
  database: string
  settings: Uint8Array
}

// ---------------------------------------------------------------------------------------------
// dna/archive.ts

/** Element kinds of the assembly archive's packed arrays. */
export type AssemblyArrayKind = 'u1' | 'u2' | 'f4'

/**
 * The DNA assembly template (`unpackAssembly`): the JSON header plus the packed arrays it names,
 * read by key. Per-LOD arrays are read by built keys (`'ids' + lod`, `variant + lod + 'UV'`), so
 * the index signature stays `unknown` and each reader names the array type: `ids<lod>`,
 * `seam<lod>`, `bodyIndex<lod>` are `Uint16Array`; `w<lod>`, `delta<lod>` `Float32Array`; layer
 * bytes (`desc`, `bhvr`, `<variant>Def`, `<variant><lod>UV`, `<variant><lod>Topology`) `Uint8Array`.
 */
export interface AssemblyTable {
  version: 1
  /** Expected layer revision by key. */
  parts: Record<string, number>
  arrays: Record<string, [kind: AssemblyArrayKind, start: number, length: number]>
  /** Welded vertex count per LOD. */
  counts: number[]
  /** Influence limit per LOD (12, 8, 8, 4). */
  limits: number[]
  /** Per lower LOD (1..3), per joint: `[target joint, ratio]` pairs. */
  jointRules: [joint: number, ratio: number][][][]
  /** Four indices per polygon (`-1` pads a triangle), welded LOD-0 ids, per LOD. */
  faces: Int32Array[]
  [array: string]: unknown
}

/** Any decoded archive whose packed arrays are read by built keys (`transfer` reads `ids<lod>`, `w<lod>`, `delta<lod>`). */
export type PackedTable = {readonly [array: string]: unknown}

// ---------------------------------------------------------------------------------------------
// dna/geometry.ts, dna/rig.ts, dna/posed-rig.ts

/** The two body DNA layouts: the combined body and head mesh, or the separate body mesh. */
export type DNAVariant = 'combined' | 'body'

/** One LOD of a read body DNA geometry layer, in centimetres. */
export interface DNAMesh {
  positions: Float32Array
  normals: Float32Array
  skin: SparseSkin
}

// ---------------------------------------------------------------------------------------------
// dna/state.ts

/** `restore`: the editor metadata of a body DNA file, empty when absent, stale or invalid. */
export interface RestoredEditor {
  /** Shape prior controls (`fitter.D` values). */
  prior?: number[]
  /** The validated project fields (`projectState`), `null` when they failed validation. */
  state?: EditorState | null
}

/** `readDefinition`: the bind pose of a body DNA file, world space, metres. */
export interface DNARig {
  variant: DNAVariant
  restJoints: Float32Array
  restRotations: Float32Array
  /** Re-centred pose correctives of a posed file (`readPosedBehavior`), set by `importBodyDNA`. */
  corrections?: PosedCorrections
}

/** The precomposed pose regression of `posing/solver-data.ts`, indexed by joint row and control column. */
export interface BehaviorMap {
  /** `row * 215 + col` → first of the 16 coefficients, or `-1`. */
  slots: Int32Array
  coefficients: Float32Array
  rows: Uint16Array
  cols: Uint16Array
}

/** One RBF solver of `posing/solver-data.ts` `drivers`: its pose ids and their quaternion samples. */
export type SolverDriver = [
  joint: number,
  radius: number,
  cut: number,
  normalize: unknown,
  axis: number,
  poses: number[],
  quaternions: ArrayLike<number>,
]

/** A `SolverDriver` with the samples re-read from a posed file. */
export type PosedDriver = [
  joint: number,
  radius: number,
  cut: number,
  normalize: unknown,
  axis: number,
  poses: number[],
  samples: Float32Array,
]

/** `readPosedBehavior`: the re-based correctives `posing/correctives.ts` `createCorrectives` takes. */
export interface PosedCorrections {
  drivers: PosedDriver[]
  rows: Uint16Array
  columns: Uint16Array
  values: Float64Array
}

// ---------------------------------------------------------------------------------------------
// dna/face.ts, dna/face-eyes.ts

/** Fit weights of one eye accessory mesh (`meshes[5]` shell, `meshes[7]` tear line). */
export interface EyeFitParameters {
  /** Shell distance above the eyeball, centimetres. */
  offset: number
  regularity: number
  alignment: number
  contact: number
  /** Share of an inner-corner overlap this mesh takes. */
  tear: number
}

/** One of the 50 meshes of the face archive (8 LODs of head, teeth, saliva, eyes, shells, lashes, …). */
export interface FaceMesh {
  name: string
  lod: number
  count: number
  /** Byte size of the mesh record in the geometry layer. */
  bytes: number
  /** The mesh whose positions this one is transferred from. */
  driver?: number
  /** The mesh this one snaps paired vertices to (`pair<i>`). */
  snap?: number
  eye?: EyeFitParameters
}

/**
 * The face DNA template (`dna/face.ts` `readArchive`): the JSON header plus the packed arrays it
 * names. Arrays read by built keys stay behind the `unknown` index signature: `uv<i>` and
 * `topology<i>` are `Uint8Array`; `ids<i>`, `pair<i>`, `locks<i>`, `side<i>_<s>`, `tris<i>_<s>`,
 * `match<i>_<s>` `Uint16Array`; `w<i>`, `delta<i>`, `points<i>_<s>`, `weight<i>_<s>`, `eye<s>` `Float32Array`.
 */
export interface FaceTable {
  version: 1
  parts: Record<string, number>
  arrays: Record<string, [kind: AssemblyArrayKind, start: number, length: number]>
  meshes: FaceMesh[]
  /** Four indices per polygon (`-1` pads a triangle), per mesh (`readArchive`). */
  faces: Int32Array[]
  parents: Uint16Array
  /** Neutral joint rotations, XYZ degrees. */
  rotation: Float32Array
  definition: Uint8Array
  originalPrefix: Uint8Array
  shortJbmd: Uint8Array
  desc: Uint8Array
  /** Eyeball triangles, left and right. */
  faces0: Uint16Array
  faces1: Uint16Array
  tear5: Uint16Array
  tear7: Uint16Array
  pair5: Uint16Array
  [array: string]: unknown
}

/** `mesh` in `dna/face-eyes.ts`: area-weighted normals and, when asked, cotangent Laplacian rows. */
export interface EyeMesh {
  normals: Vector3[]
  rows: false | Map<number, number>[]
}

/** A cached lid mesh with its rest depth above the eyeball. */
export interface EyeShape {
  normals: Vector3[]
  rows: Map<number, number>[]
  depth: Float64Array
}

/** `radial(p, faces)`: casts a point onto a closed eyeball from its centre. */
export type RadialCast = (point: Vector3) => {normal: Vector3; ray: Vector3; distance: number} | null

/** The six neutral arrays a face DNA file and the head runtime's `neutral` share, centimetres. */
export type FaceSnapshotField = 'head' | 'teeth' | 'eyeLeft' | 'eyeRight' | 'eyelashes' | 'joints'
export type FaceSnapshot = Record<FaceSnapshotField, Float32Array>

/** `head.neutral(settings)` as the face writer reads it (`head/index.ts`, B06). */
export interface FaceFit extends FaceSnapshot {
  /** Nine floats per joint: parent-relative translation, rotation, scale. */
  bindLocal: ArrayLike<number>
  parents: ArrayLike<number>
}

/** Validated native layers of an imported face, by layer key. */
export type FaceLayers = Record<string, Uint8Array>

/** What an imported face remembers per head rig and identity id. */
export interface FaceOriginal {
  snapshot: FaceSnapshot
  layers: FaceLayers | null
}

/** The face settings a face DNA file carries (`s.head`, possibly partial). */
export type FaceHead = Partial<HeadSettings>

/** `enableHead` options. */
export type HeadOptions = Parameters<EpicEngine['enableHead']>[0]

export interface FaceExportOptions {
  head?: FaceHead
  name?: string
  includeMetadata?: boolean
  headOptions?: HeadOptions
}

export interface FaceImportOptions {
  headOptions?: HeadOptions
  /** Read the file without registering its identity. */
  inspect?: boolean
}

/** One mesh of an imported face (`readMesh`), centimetres. */
export interface FaceMeshData {
  name: string
  lod: number
  positions: Float32Array
  normals: Float32Array
}

/** `readSkeleton`: world joints (cm) and the file's local translations and rotations. */
export interface FaceSkeleton {
  joints: Float32Array
  translations: Float32Array
  rotation: Float32Array
}

/** `importFaceDNA`. */
export interface ImportedFace extends FaceSkeleton {
  name: string
  info: {
    version: string
    variant: string
    mesh: string
    vertices: number
    joints: number
    lods: number
    meshes: number
    counts: number[]
    rawControls: number
    guiControls: number
    groups: number
    hasState: boolean
    identity: string | null
    database: string
  }
  head: FaceHead | null
  meshes: FaceMeshData[]
}

/** `faceLayout(key)`: the LOD 0 layout of one face part. */
export interface FaceLayout {
  name: string
  count: number
  uv: Uint8Array
  layout: Uint8Array
}

/** `eyeAccessoryFit` `part`: one eye surface's vertex ids, UVs and triangles. */
export interface EyeAccessoryPart {
  ids: Uint16Array
  uv: Float32Array
  triangles: Uint16Array
}

/** `eyeAccessoryFit()`: the shell and tear-line layouts and their fitter. */
export interface EyeAccessoryFit {
  shell: EyeAccessoryPart
  tear: EyeAccessoryPart
  fit(anchor: Float32Array, left: Float32Array, right: Float32Array): {shell: Float32Array; tear: Float32Array}
}

// ---------------------------------------------------------------------------------------------
// dna/index.ts

/**
 * The root the DNA importers and exporters take. `epic/identity-files.ts` (B01) passes its
 * `CreatorRoot` view of the same epic root; `requireBody` and the face `model` check `engine`.
 */
export type DNARoot = EpicEngine | (CreatorRoot & {engine?: undefined})

// ---------------------------------------------------------------------------------------------
// dna/identity.ts

/** The bind pose `createIdentity` takes: a read DNA rig, or a captured preset (`variant: 'combined'`). */
export interface IdentityRig {
  variant: string
  restJoints: Float32Array
  restRotations: Float32Array
  corrections?: PosedCorrections
}

/** The LOD 0 surface `createIdentity` takes, centimetres. */
export interface IdentityMesh {
  positions: ArrayLike<number>
  skin: SparseSkin
}

/** `createIdentity` editor input: restored DNA metadata (`restore`) or a preset capture. */
export interface IdentityEditor {
  /**
   * Shape prior controls (`number[]`). `unknown[]` because `presets/epic.ts` `capture` (B01) builds
   * it with `Array.from` of an `any` root.
   */
  prior?: number[] | unknown[]
  state?: EditorState | null
  sourceRaw?: number[]
  /** The rest without authored residuals, for partial body-delta strengths. */
  zeroDelta?: (() => ResidualFree) | null
  /** Restore the head frame and surface joints after body edits. */
  calibrateHead?: boolean
  /** Never use the controlled (regular solve) path. */
  keepSnapshot?: boolean
}

/** Solve options of an identity: the project's fit inputs (`stateOptions`). */
export interface IdentityOptions extends EpicEvaluateOptions {
  scale?: unknown
}

/** An identity's `evaluate`: the root's solve with the identity's surface and residuals. */
export type IdentityEvaluate = (targets?: BodyTargets, poseId?: PoseId, options?: EpicEvaluateOptions) => EpicFrame

/** `createIdentity`: the neutral fit of an imported or captured body and its solver. */
export interface DNAIdentity {
  prior: number[]
  state: EditorState | null
  restPositions: Float32Array
  restJoints: Float32Array
  restRotations: Float32Array
  skin: SparseSkin
  /** The editor controls regenerate the file exactly: `evaluate` is the root's own. */
  exactFit: boolean
  evaluate: IdentityEvaluate
}

/** The validated native layers and neutral of an imported body (`retainNative`), kept per frame. */
export interface RetainedNative {
  variant: DNAVariant
  restPositions: Float32Array
  restJoints: Float32Array
  restRotations: Float32Array
  skin: SparseSkin
  fixed?: string | null
  defn?: Uint8Array
  geom?: Uint8Array
  bhvr?: Uint8Array
  rbfb?: Uint8Array
  rbfe?: Uint8Array
  jbmd?: Uint8Array
  twsw?: Uint8Array
  mlbh?: Uint8Array
}

/** `exportBodyDNA` options (`epic/package-writer.ts` `writeDNA`). */
export interface BodyExportOptions {
  variant?: DNAVariant
  name?: string
  state?: EditorState
  includeMetadata?: boolean
}

/** `importBodyDNA`: the identity of a body DNA file with its native layers retained. */
export interface ImportedBody extends DNAIdentity {
  name: string
  fixed: string | null
  scale: number
  info: {
    version: string
    variant: DNAVariant
    fixed: string | null
    posed?: boolean
    mesh: string
    vertices: number
    joints: number
    lods: number
    counts: number[]
    database: string
    solvers: number
    hasState: boolean
  }
}

// ---------------------------------------------------------------------------------------------
// rig/sparse.ts: the parts of a glTF 2.0 document the compactor reads and rewrites

export interface GltfNode {
  name?: string
  matrix?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  children?: number[]
  skin?: number
  mesh?: number
}

export interface GltfScene {
  name?: string
  nodes: number[]
}

export interface GltfBufferView {
  buffer: number
  byteOffset?: number
  byteLength: number
  byteStride?: number
}

export interface GltfAccessor {
  bufferView?: number
  byteOffset?: number
  /** 5123 unsigned short, 5125 unsigned int, 5126 float. */
  componentType: number
  count: number
  /** `'SCALAR'`, `'VEC3'`, … */
  type: string
  min?: number[]
  max?: number[]
  sparse?: {
    count: number
    indices: {bufferView: number; componentType: number}
    values: {bufferView: number}
  }
}

export interface GltfPrimitive {
  /** Morph targets: attribute name → accessor. */
  targets?: Record<string, number>[]
}

export interface GltfAnimationSampler {
  input: number
  output: number
}

export interface GltfDocument {
  scene?: number
  scenes: GltfScene[]
  nodes: GltfNode[]
  meshes: {primitives: GltfPrimitive[]}[]
  accessors: GltfAccessor[]
  bufferViews: GltfBufferView[]
  buffers: {byteLength: number}[]
  animations?: {samplers: GltfAnimationSampler[]}[]
  [key: string]: unknown
}

/** `chunks(glb)`: the JSON and binary chunks of a binary glTF. */
export interface GlbChunks {
  json: GltfDocument
  bin: Uint8Array
}

// ---------------------------------------------------------------------------------------------
// rig/morphs.ts

/** One entry of `rig/mapping.json`: an expression and its raw face controls. */
export interface ExpressionPose {
  name: string
  /** Raw control name → value in [0, 1]. */
  channels: Record<string, number>
}

/** A decoded expression shape (`decodeShapes`): the displacement of the face, teeth, eyes and lashes, metres. */
export interface ExpressionShape {
  name: string
  delta: Float32Array
}

/**
 * `head.previewPose(settings)` (`head/index.ts` `poseFromFit`, B06): face, teeth, eye and lash
 * positions for raw controls, written into `out` when given. Its inferred type makes `out` required.
 */
export type PreviewPose = (raw: ArrayLike<number>, out?: Float32Array) => Float32Array

/** Reports `(done, total)` while a long rig step runs. */
export type RigProgress = (done: number, total: number) => unknown

// ---------------------------------------------------------------------------------------------
// rig/combined.ts, rig/alignment.ts, rig/transfer.ts, rig/reduce.ts, rig/multi.ts

/** Raw face controls (263): a sampled clip frame or a mapped expression (`poseRaw`). */
export type RawControls = Float32Array | number[]

/** An epic frame with its fitted head (`joinRig` throws without one). */
export type RigFrame = EpicFrame & {head: HeadFrame}

/** The epic root once the head runtime is loaded. */
export type HeadedEngine = EpicEngine & {readonly head: HeadRuntime}

/** The head parts `HeadFrame` carries after the face surface, as `[key, first vertex]`. */
export type HeadPart = 'teeth' | 'eyeLeft' | 'eyeRight' | 'lashes'

/** `HeadFrame.layout` as the rig reads it: the atlas vertex of each teeth and lash render vertex. */
export interface HeadLayout {
  teethAtlas: {vertex: ArrayLike<number>}
  lashAtlas: {vertex: ArrayLike<number>}
}

/** A row-major 3×4 affine transform. */
export type Affine3x4 = [
  n11: number,
  n12: number,
  n13: number,
  n14: number,
  n21: number,
  n22: number,
  n23: number,
  n24: number,
  n31: number,
  n32: number,
  n33: number,
  n34: number,
]

/** `head.binding(settings)` (`head/index.ts`, B06) as the rig reads it: the local 870-joint face rig. */
export interface FaceBinding {
  jointNames: string[]
  parents: ArrayLike<number>
  /** Neutral joint positions, three per joint. */
  joints: ArrayLike<number>
  /** Nine floats per joint: a row-major 3×3 bind rotation. */
  bindRot: ArrayLike<number>
  /** Nine floats per joint: parent-relative translation, Euler degrees, scale. */
  bindLocal: ArrayLike<number>
  /** Neutral face surface, DNA units. */
  head: ArrayLike<number>
  /** The DNA → portrait transform. */
  transform: Affine3x4
  skinOffsets: ArrayLike<number>
  skinIds: ArrayLike<number>
  skinWeights: ArrayLike<number>
  /** Face weight per head vertex (1 inside the face, fading into the neck). */
  mask: ArrayLike<number>
  /** Joint channels (nine per joint) of raw face controls, written into `out`. */
  channels(raw: ArrayLike<number>, out: Float32Array): ArrayLike<number>
}

/** `basis` in `rig/combined.ts`: the frames that place the local face rig on the body. */
export interface RigSpace {
  /** DNA units → body space. */
  frame: Matrix4
  orient: Quaternion
  scale: number
  /** The portrait follower's model matrix. */
  model: Matrix4
  /** The fitted head frame. */
  root: Matrix4
  /** Vertices below this id ride the skinned face; the rest follow the portrait frame. */
  faceEnd: number
}

/** One skin influence: `[joint, weight]`. */
export type Influence = [joint: number, weight: number]

/** A bone's bind transform. */
export interface BoneBind {
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
}

/** `posedRig(b, m)` (`studio/rig-export.ts`, B11): the body skeleton the face is joined to. */
export interface PosedRigBase {
  root: Object3D
  bones: Bone[]
  skeleton: Skeleton
}

/** `facialTransfer`: fits face joint translations to the preview per frame (`corrections` by bone). */
export type FacialTransfer = (raw: RawControls, world: Matrix4[], corrections: Vector3[]) => void

/** `fitDisplacements`: poses the face joints for raw controls, then corrects their translations. */
export type DisplacementCorrection = (raw: RawControls, transfer?: FacialTransfer) => void

/** `joinRig`: the body skeleton with the local face rig attached. */
export interface RigAssembly {
  root: Object3D
  bones: Bone[]
  skeleton: Skeleton
  bind: BoneBind[]
  /** Body bone count: face bones follow. */
  count: number
  /** Face joint → bone index. */
  map: Int32Array
  /** Face joints with a bone of their own. */
  unique: number[]
  /** Face joints shared with the body (27). */
  reused: number[]
  expression(raw: RawControls, transfer?: FacialTransfer): void
  skin(g: BufferGeometry, name: string, shapes?: ExpressionShape[] | null): boolean
  space: RigSpace
  /** Mesh name → face vertex id per render vertex (`-1` for body vertices). */
  mapping: Map<string, Int32Array>
  /** Every influence of a face vertex, strongest first. */
  full: Influence[][]
  /** The four strongest influences of a face vertex, normalized (cached and reused). */
  influences(id: number): Influence[]
  /** Reduced body rows (`motionMetric` `body`), by welded vertex. */
  bodyRows: (Influence[] | null)[]
  readonly stats: {joints: number; body: number; face: number; shared: number; trimmed: number}
  /** Set by the exporter for multi-weight rigs (`multiWeightLayout`). */
  multi?: MultiWeightLayout
}

/** `multiWeightLayout`: more than four influences per vertex, in extra glTF weight sets. */
export interface MultiWeightLayout {
  apply(g: BufferGeometry, name: string): void
  face(id: number): Influence[]
  readonly maximum: number
  readonly sets: number
}

/** `reduceWeights` options. */
export interface ReduceOptions {
  progress?: (fraction: number) => unknown
  lambda?: number
  fit?: number
  metric?: MotionMetric
}

// ---------------------------------------------------------------------------------------------
// rig/body-fit.ts, rig/animation.ts

/** `motionMetric`: body motion samples that keep nearby joints apart when reducing weights. */
export interface MotionMetric {
  body(progress?: (fraction: number) => unknown): Promise<number>
  mix(idx: number, full: Influence[]): Influence[]
  add(idx: number, row: Influence[], n: number, matrix: Float64Array, factor?: number): boolean
  rows: (Influence[] | null)[]
}

/** One frame of a motion clip's sampler (`motion/clip.ts`, B12). */
export interface ClipKeys {
  raw: RawControls
  rotations?: unknown
  translations?: unknown
}

/** A motion clip (`motion/clip.ts` `loadClip`, `motion/routines.ts` `loadRoutine`, B12) as the rig reads it. */
export interface MotionClip {
  id: string
  /** Seconds. */
  length: number
  fps: number
  /** The clip drives the body too, not only the face. */
  body?: boolean
  planted?: boolean
  sampler(): (t: number) => ClipKeys
}

/** `animation(…, source)`: the clip range to bake. */
export interface AnimationSource {
  clip: MotionClip
  start?: number
  end?: number
  fps?: number
}

/** A posed skeleton as `setBodyPose` reads it: world joints and rotations, or local TRS. */
export interface PosedSkeleton {
  joints: ArrayLike<number>
  rotations: ArrayLike<number>
  /** 10 floats per joint (T, R, S) when captured. */
  localTRS?: ArrayLike<number> | null
  scales?: ArrayLike<number>
}

/** A row of `trackTable`: one animated bone channel. */
export interface TrackRow {
  prop: Vector3 | Quaternion
  key: 'position' | 'quaternion' | 'scale'
  d: number
  name: string
  first: number[]
  data: Float32Array
  variable: boolean
}

// ---------------------------------------------------------------------------------------------
// rig/garments.ts

/** The neutral shell of a fitted stocking (`clothing/fitted.ts`, B21) as the binder reads it. */
export interface StockingShell {
  count: number
  baseVertex: ArrayLike<number>
  geometry?: BufferGeometry
  support: {
    primary: ArrayLike<number>
    other: ArrayLike<number>
    third: ArrayLike<number>
    wB: ArrayLike<number>
    wC: ArrayLike<number>
    /** Truthy for generated vertices, which refer to earlier ones. */
    derived: ArrayLike<unknown>
  } | null
}

/** Binds one neutral stocking geometry to the final body weights. */
export type StockingBinder = (geometry: BufferGeometry, shell: StockingShell) => void

/** A garment mesh that survived the export (`garmentReport` owners). */
export interface GarmentOwner {
  id: string
  name: string
  type: string
  inactiveMarks?: number
}

/** `garmentReport`. */
export interface GarmentReport {
  mode: string
  included: GarmentOwner[]
  omitted: {id: string; name: string; type: string; reason: string}[]
}

// ---------------------------------------------------------------------------------------------
// rig/schema.ts, rig/local.ts

/**
 * One entry of `extremities/controls.ts` `digitControls` (B09), as the rig reads it. Its inferred
 * type is `never[]`: the module fills the array after declaring it empty.
 */
export interface DigitControl {
  id: string
  /** `'pose'` for gesture controls, `'shape'` for identity controls. */
  kind: string
}

/** A document whose rig may be only a mode (`rigSignature` of a rig being built). */
export type RigDocument = Omit<EditorState, 'rig'> & {rig: Pick<RigSettings, 'mode'>}

/** UI members of `ctx` the rig commands (`rig/local.ts`) read; phase 2 replaces them. */
export interface RigUi {
  dom: {busy: {textContent: string | null}}
  /** The rigging panel's multi-weight switch. */
  rigMulti?: boolean
  repaint(): void
}

/** `app/storage.ts` `getAsset` (H1): the bytes of a stored attachment. */
export type AssetReader = (id: string) => Promise<ArrayBuffer | Uint8Array>

/** The cloth bounds a fitted stocking leaves for the next layer (`createFitted(...).cloth`, B21). */
export interface StockingLayer {
  left: unknown
  right: unknown
  top: unknown
  bottom: unknown
  thickness: unknown
}
