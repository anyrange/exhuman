// Batch B03 (dna, rig): shapes local to the DNA codecs and the local rig builders.
// Phase 1c merges them into the shared files.
import type {Vector3} from 'three'
import type {SparseSkin} from './geometry.ts'
import type {EpicEvaluateOptions, ResidualFree} from './B01.ts'
import type {BodyTargets, EpicEngine, PoseId} from './engine.ts'
import type {EpicFrame} from './frame.ts'
import type {CreatorRoot, EditorState, HeadSettings} from './state.ts'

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
