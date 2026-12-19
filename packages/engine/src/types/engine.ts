// The character engine as the rest of the code uses it: the decoded Creator archive, the loaded
// engine root (`epic/index.ts` `loadEpic`, `body/index.ts` `loadBody` via `app/models.ts`
// `getEngine`), its solve options, controls and ranges, the preset library and identity files,
// and the runtime bundle `app/runtime.ts` `engineFor` returns (`ctx.runtime`).
//
// Bridge types (`ReturnType<typeof import(...)>`) follow a producer another batch owns and tighten
// when that batch types it. A producer is never annotated with a bridge to itself (that is
// circular): the owning batch declares the structural shape in `types/<batch>.ts` instead.
import type {SparseSkin, Topology} from './geometry.ts'
import type {EpicFrame, MomentumFrame, RawCoefficients, RestShape} from './frame.ts'
import type {EditorState} from './state-link.ts'

/** The two solvers. `'epic'` is the MetaHuman body; `'momentum'` the parametric body. */
export type EngineKey = 'epic' | 'momentum'

/** Loading progress in [0, 1]. */
export type ProgressCallback = (fraction: number) => void

/** Built-in epic poses (`epic/index.ts` `poses`, `posing/poses.ts` `poseIds`) plus template ids from `posing/templates.ts`. */
export type PoseId =
  | 'study'
  | 'relaxed'
  | 'a'
  | 't'
  | 'contrapposto'
  | 'stride'
  | 'squat'
  | 'reach'
  | 'sitting'
  | (string & {})

// ---------------------------------------------------------------------------------------------
// The decoded Creator archive (`epic/archive.ts` `readEpic`)
// ---------------------------------------------------------------------------------------------

/** `[lower, upper]` of a contour's variable input range. */
export interface ContourBound {
  lower: number
  upper: number
}

/** One body measurement of the archive (`data.contours`, 30 entries). */
export interface EpicContour {
  name: string
  type: 'Axis' | 'Circumference' | 'IndexedLine' | 'SampledLine' | 'Semantic'
  /** Vertex ids the tape passes through. */
  vertex?: number[]
  normal?: number[]
  rays?: number
  /** Semantic scores: one weight per raw channel. */
  weights?: number[]
  minInputValue?: number
  maxInputValue?: number
  minVariableInputRange?: ContourBound
  maxVariableInputRange?: ContourBound
}

/** Element kinds of the archive's packed arrays (`epic/archive.ts` `types`). */
export type ArchiveArrayKind = 'f4' | 'u4' | 'i2' | 'u2' | 'u1'

/**
 * The epic body data every engine module reads (`data`, `body`, `root` in upstream code). The JSON
 * header supplies the scalar and list fields, the packed arrays follow it (their element kinds are
 * those the installed `form-v1` archive declares), and `readEpic` derives the rest.
 */
export interface EpicArchive {
  version: 1
  upstream: string
  vertexCount: number
  boneCount: number
  rawNames: string[]
  shapeCount: number
  jointNames: string[]
  globalCount: number
  contours: EpicContour[]
  /** Control groups of the global basis: `[controls, scopes]`. */
  hierarchy: [string[], string[]][]
  keypoints: {name: string; index: number}[]
  /** `[vertex, joint]` pairs that pin collar attachments to the surface. */
  surface: [vertex: number, joint: number][]
  /** `[joint, [[driver, weight], …]]` for the helper joints `epic/bind.ts` solves. */
  dependent: [joint: number, drivers: [driver: number, weight: number][]][]
  regionNames: string[]
  arrays: Record<string, [kind: ArchiveArrayKind, offset: number, count: number]>

  /** Native rest surface, centimetres. */
  base: Float32Array
  diagonal: Uint8Array
  quads: Uint32Array
  /** Render vertex → welded vertex. */
  baseIndex: Uint32Array
  uv: Float32Array
  globalBasis: Float32Array
  parents: Int16Array
  jointBase: Float32Array
  jointRotation: Float32Array
  jointBasis: Float32Array
  jointIds: Uint16Array
  weights: Float32Array
  offsets: Uint32Array
  basisOffsets: Uint32Array
  basisIds: Uint16Array
  basis: Float32Array
  masks: Uint8Array

  /** Render triangles (UV-split vertices). */
  indices: Uint32Array
  /** Welded triangles. */
  triangles: Uint32Array
  /** `base` in metres. */
  anchor: Float32Array
  /** Region weight masks by name, one weight per welded vertex. */
  regions: Record<string, Float32Array>
  topology: Topology
  skinIndices: Uint16Array
  skinWeights: Float32Array
  /** Shape-dependent skin table (`posing/skin.ts` `loadPoseSkin`); `null` when the archive came from bytes. */
  poseSkin: PoseSkinTable | null
}

/** `posing/skin.ts` `loadPoseSkin`: 16 coefficients per sparse influence. */
export interface PoseSkinTable {
  offsets: Uint32Array
  jointIds: Uint16Array
  coefficients: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Solving
// ---------------------------------------------------------------------------------------------

/** Measurement targets by contour id (epic) or control id (momentum), as `EditorState.targets` holds them. */
export type BodyTargets = EditorState['targets']

/**
 * Options of the epic `evaluate(values, poseId, options)`: what `app/models.ts` passes from the
 * project state, plus the drag previews and poser switches other callers add.
 */
export interface EpicSolveOptions {
  reference?: boolean
  /** The preset or design the identity starts from. */
  source?: string
  prior?: ArrayLike<number> | null
  sourceRaw?: ArrayLike<number> | null
  blend?: EditorState['blend']
  /** A saved raw solution that replaces the fit. */
  solved?: ArrayLike<number> | null
  creatorFit?: boolean
  bodyDelta?: number
  detail?: unknown
  clean?: boolean
  head?: EditorState['head']
  inspectTeeth?: boolean
  digits?: EditorState['digits'] | null
  /** Pose amount in [0, 1]. */
  amount?: number
  angles?: EditorState['angles']
  translations?: EditorState['translations']
  poseOffsets?: EditorState['poseOffsets']
  correctives?: boolean
  ground?: boolean
  surfaceRelief?: boolean
  /** Native solve state carried across a measurement drag (`app/measurement-preview.ts`). */
  measurementPreview?: unknown
  /** Pose drag state (`app/editor.ts` `bodyPreview.pose`). */
  posePreview?: unknown
  // Poser switches (`posing/index.ts`, `epic/stance.ts`, `motion/frame.ts`).
  captureLocal?: boolean
  channels?: Float64Array
  clearance?: boolean
  lockFeet?: boolean
  dynamicSkin?: boolean
  previewSkin?: SparseSkin
  manualAngles?: EditorState['angles']
}

/** Options of the momentum `evaluate(values, pose, options)` (`body/index.ts`). */
export interface MomentumSolveOptions {
  correctives?: boolean
  expressions?: ArrayLike<number>
  /** Radians per model parameter, up to 130. */
  poseDeltas?: ArrayLike<number>
  angles?: EditorState['angles']
  translations?: EditorState['translations']
  posePreview?: {roll?: number}
  identityDelta?: ArrayLike<number>
  computeNormals?: boolean
}

/** One epic body control (`epic/ranges.ts` `createRanges` → `controls`). */
export interface EpicControl {
  /** Contour id. */
  id: number
  group: string
  label: string
  min: number
  max: number
  metric: boolean
  origin: 'DNA' | 'global sweep'
  step: number
  diagnostic: boolean
}

/** One momentum control (`body/parameters.ts` `controls`, remapped by `app/models.ts` `getEngine`). */
export interface MomentumControl {
  id: string
  label: string
  group: string
  min: number
  max: number
  step: number
  default: number
  metric: boolean
}

export type BodyControl = EpicControl | MomentumControl

/** The limits of one body control (`NativeBody.ranges`, `ctx.rangeTable()`, `ctx.bounds`). */
export type RangeBounds = Pick<RangeEndpoints, 'min' | 'max'>

/** A row of `rangeTable` (`epic/ranges.ts` `endpoints`): fixed limits and the height-scaled endpoints. */
export interface RangeEndpoints {
  min: number
  max: number
  low: [number, number]
  high: [number, number]
  metric: boolean
  origin: 'DNA' | 'global sweep'
}

/** What `ranges(values, targets, settings)` returns per contour. */
export interface RangeLimits {
  min: number
  max: number
}

/** `ranges` settings: `EditorState.ranges` plus an optional unit `scale`. */
export type RangeSettings = Partial<EditorState['ranges']> & {scale?: number}

// ---------------------------------------------------------------------------------------------
// Engine roots
// ---------------------------------------------------------------------------------------------

/** The analytic shape fitter (`epic/shape.ts` `createShape`). */
export type ShapeFitter = ReturnType<typeof import('../epic/shape.ts').createShape>
/** The head runtime (`head/index.ts` `loadHead`), `root.head` once `enableHead` resolved. */
export type HeadRuntime = Awaited<ReturnType<typeof import('../head/index.ts').loadHead>>
/** The native Creator solver (`epic/native.ts` `createNativeBody`), `root.native` once `enableReference` resolved. */
export type NativeBody = Awaited<ReturnType<typeof import('../epic/native.ts').createNativeBody>>
/** `extremities/nails.ts` `createNailMask`. */
export type NailMask = ReturnType<typeof import('../extremities/nails.ts').createNailMask>

/** The loaded epic engine (`epic/index.ts` `loadEpic`): the archive plus its solvers. */
export interface EpicEngine extends EpicArchive {
  engine: 'epic'
  presets: Readonly<Record<string, unknown>>
  /** Pose id → label. */
  poses: Record<string, string>
  controls: EpicControl[]
  evaluate(values: BodyTargets, poseId?: PoseId, options?: EpicSolveOptions): EpicFrame
  /** Neutral rest fields of a Studio design, for blending. */
  designRest(source: string, sourceRaw?: ArrayLike<number> | null): RestShape
  fitter: ShapeFitter
  ranges(values?: ArrayLike<number>, targets?: BodyTargets, settings?: RangeSettings): RangeLimits[]
  rangeTable: RangeEndpoints[]
  enableHead(config?: {onProgress?: ProgressCallback}): Promise<HeadRuntime>
  enableReference(): Promise<NativeBody>
  readonly native: NativeBody | undefined
  readonly nailMask: NailMask
  readonly head: HeadRuntime | undefined
}

/** `body/index.ts` `createBody`. */
export interface MomentumBody {
  vertexCount: number
  baseIndex: Uint32Array
  anchor: Float32Array
  indices: Uint32Array
  uv: Float32Array
  skinIndices: Uint16Array
  skinWeights: Float32Array
  jointNames: string[]
  parents: ArrayLike<number>
  parameterNames: string[]
  limits: unknown
  rigControls: unknown
  regions: Record<string, Float32Array>
  landmarks: unknown
  evaluate(values: Record<string, number>, pose?: string, options?: MomentumSolveOptions): MomentumFrameBuffers
  evaluateRaw(
    identity?: ArrayLike<number>,
    parameters?: ArrayLike<number>,
    expressions?: ArrayLike<number>,
    correctives?: boolean,
  ): MomentumFrameBuffers
}

/** The reused result buffers of the momentum solve, before `app/models.ts` adds `values` and `stature`. */
export type MomentumFrameBuffers = Omit<MomentumFrame, 'values' | 'stature'>

/** The loaded momentum engine (`app/models.ts` `getEngine('momentum')`). */
export interface MomentumEngine extends MomentumBody {
  engine: 'momentum'
  controls: MomentumControl[]
  defaults: Readonly<Record<string, number>>
  presets: Readonly<Record<string, unknown>>
  poses: Readonly<Record<string, string>>
  /** The welded triangles (`indices` of the momentum archive). */
  triangles: Uint32Array
}

/** `ctx.runtime.root`: the engine of the open project. Narrow on `engine`. */
export type EngineRoot = EpicEngine | MomentumEngine

/** `ctx.body`: the root with an imported identity's `evaluate` swapped in (`app/runtime.ts` `adapt`). */
export type BodyView = EngineRoot

// ---------------------------------------------------------------------------------------------
// Presets and identity files
// ---------------------------------------------------------------------------------------------

/** How an identity file came to be. */
export type IdentityKind = 'preset' | 'archive' | 'blend' | 'design' | 'fixed' | (string & {})

/**
 * An identity the solver evaluates instead of the root's fit: a Studio design
 * (`app/runtime.ts` `baseFile`), a captured or blended frame (`presets/epic.ts` `capture`,
 * `fromFrame`, `blendFile`), or an imported DNA or Creator file (`epic/identity-files.ts`
 * `readIdentity`). Producers set different subsets; only `evaluate` and the rest fields are common.
 */
export interface IdentityFile {
  id: string
  name: string
  kind?: IdentityKind
  raw: RawCoefficients
  prior?: number[]
  scale?: number
  floor?: boolean
  faceId?: string | null
  restPositions: Float32Array
  restJoints: Float32Array
  restRotations: Float32Array
  values?: number[]
  stature?: number
  skin?: SparseSkin
  head?: EditorState['head']
  baselineHead?: EditorState['head']
  savedTargets?: BodyTargets
  fixed?: unknown
  creatorState?: unknown
  info?: IdentityInfo
  evaluate: EpicEngine['evaluate']
}

/** `info` of a combined Creator identity (`presets/epic.ts`). */
export interface IdentityInfo {
  variant: string
  joints: number
  vertices: number
  lods: number
  mesh: string
  fixed: unknown
}

/** Options of `library.fromFrame(frame, options)` (`presets/epic.ts` `fromFrame`). */
export interface FromFrameOptions {
  id?: string
  name?: string
  faceId?: string | null
  head?: EditorState['head']
  scale?: number
  floor?: boolean
}

/**
 * `ctx.library` / `runtime.library` (`presets/epic.ts` `loadEpicPresets`). Retired presets are
 * gone: `get` returns `undefined` and `load`/`evaluate` throw.
 */
export interface PresetLibrary {
  entries: unknown[]
  presets: unknown[]
  fixed: unknown[]
  get(id: string): IdentityFile | undefined
  load(id: string): Promise<IdentityFile>
  evaluate: (...args: unknown[]) => never
  /** Blend region names. */
  regions: string[]
  /** Region → landmark vertex (`-1` when none). */
  landmarks: Record<string, number>
  /** `'Whole'` plus the group names. */
  groups: string[]
  fromFrame(frame: EpicFrame, options?: FromFrameOptions): IdentityFile
  blend: (...args: never[]) => unknown
  previewBlend: (...args: never[]) => unknown
}

/** `app/runtime.ts` `engineFor(key)`: `ctx.runtime`. `library` and `athletic` exist for epic only. */
export interface EngineRuntime {
  root: EngineRoot
  library: PresetLibrary | null
  /** The local Athletic body source (`epic/definition.ts` `loadAthleticBody`), or `null` when unavailable. */
  athletic: Uint8Array | null
}

// ---------------------------------------------------------------------------------------------
// Data tables and Node-only paths
// ---------------------------------------------------------------------------------------------

/** The verified character tables (`epic/tables.ts` `epicTables`): parsed JSON by table path. Narrow each table where it is read. */
export type EpicTables = Readonly<Record<string, unknown>>

/**
 * `globalThis` as the Node feature probe reads it (`epic/tables.ts`, `epic/package-reader.ts`,
 * `presets/epic.ts`: `globalThis.process?.versions?.node`). The engine program does not load
 * `@types/node` (it would retype browser globals such as `setTimeout`); cast to this instead.
 */
export type NodeProbeGlobal = typeof globalThis & {
  readonly process?: {readonly versions?: {readonly node?: string}}
}

/** The slice of `node:fs/promises` that `presets/epic.ts` loads through a variable specifier. */
export interface NodeFsSlice {
  readFile(path: string, options?: {signal?: AbortSignal}): Promise<Uint8Array>
}

/** The slice of `node:path` that `presets/epic.ts` loads through a variable specifier. */
export interface NodePathSlice {
  join(...parts: string[]): string
}
