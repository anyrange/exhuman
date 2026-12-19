// Batch B16 (hair-studio/locks B: cluster, contact-bends, exposure, field, frames, friction,
// live, motion-contact, motion, section-bindings, render-geometry, render-sections,
// render-shaders, render, runtime-worker, runtime).
// Types only. Worker entry points (`worker.ts`, `runtime-worker.ts`) reach B16 modules, so
// nothing here names a DOM-only type or imports types/context.ts or types/stage.ts.
import type {
  BufferGeometry,
  Camera,
  Color,
  Data3DTexture,
  DataTexture,
  Group,
  InstancedBufferGeometry,
  IUniform,
  Object3D,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type {IndexArray, Vec3Buffer} from './geometry.ts'
import type {ContactField, HairLook, ScalpField, StrandFibers, StudioGroom} from './B14.ts'
import type {
  BuiltCards,
  LockBake,
  LockBindings,
  LockClusters,
  LockExposure,
  LockFrames,
  LockOptics,
  LockRig,
} from './B15.ts'

// ---------------------------------------------------------------------------------------------
// Clustering (`cluster.ts`)

/** Dense fiber track input accepted by `groupTracks` and `clusterLocks`. */
export interface ClusterTrackInput {
  out: Float32Array
  ids: Uint16Array
  holds: ArrayLike<number>
  zones: ArrayLike<number>
  keys: ArrayLike<number>
  cut?: string
  sourceLocks?: Int32Array | null
  inner?: Uint8Array | null
}

/** Internal cluster node returned by `analyse` / `partition` / `groupTracks`. */
export interface ClusterNode {
  members: number[]
  seam: number
  rep: number
  pole: number
  mean: Float64Array
  score: number
}

/** Hierarchy returned by `clusterLocks`. */
export interface ClusterLocksResult extends LockClusters {
  groups: number[][]
  representatives: Uint16Array
  parent: Uint16Array
  parentCount: number
  parentRepresentatives: Uint16Array
  seams: Uint16Array
}

// ---------------------------------------------------------------------------------------------
// Frames (`frames.ts`)

/** Lock motion / shape classification assigned by `buildFrames`. */
export type LockKind = 'braid' | 'tail' | 'short' | 'curl' | 'wave' | 'straight'

/** Minimal orthonormal frame basis (centers, tangents, normals, binormals). */
export interface FrameBasis {
  centers: Float32Array
  tangents: Float32Array
  normals: Float32Array
  binormals: Float32Array
}

/** Rest frame basis with twist channel accepted by `transportFrames`. */
export interface TransportFrameRest extends FrameBasis {
  twist: Float32Array
}

/** Input slice required by `buildFrames`. */
export interface BuildFramesInput {
  out: Float32Array
  ids: Uint16Array
  holds?: ArrayLike<number>
  zones?: ArrayLike<number>
  cut?: string
}

/** Full rest frames built by `buildFrames`. */
export interface BuiltLockFrames extends LockFrames {
  centers: Float32Array
  tangents: Float32Array
  normals: Float32Array
  binormals: Float32Array
  radii: Float32Array
  coreRadii: Float32Array
  lengths: Float32Array
  holds: Float32Array
  zones: Uint8Array
  kinds: LockKind[]
  tie: Int8Array
  u: Float32Array
  arcLengths: Float32Array
  curvature: Float32Array
  twist: Float32Array
  axes: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Contact field & surface probes (`field.ts`, `contact-bends.ts`, `motion-contact.ts`, `friction.ts`)

/** Surface layer rasterized by `createLockField`. */
export interface LockFieldSurface {
  positions: Float32Array
  index: IndexArray
  anchor?: Vec3Buffer
  id?: unknown
}

/** Snapshot returned by `createLockField()(surfaces, inverse)`. */
export interface LockFieldSnapshot {
  gap: (x: number, y: number, z: number) => number
  project: (p: Float32Array, i: number, margin?: number, h?: number) => boolean
  support: (target?: Uint8Array<ArrayBuffer>, offset?: number) => Uint8Array
  motion: (x: number, y: number, z: number, out: Float32Array | number[], offset?: number) => false | 1 | 2
  moving: boolean
  unchanged: boolean
}

/** Reusable dressed-torso field updater returned by `createLockField`. */
export interface LockFieldUpdater {
  (surfaces: LockFieldSurface[], inverse?: {elements: ArrayLike<number>} | null): LockFieldSnapshot
  reset: () => void
}

/** Contact field interface accepted by lock motion, friction, and bend probes. */
export interface LockContactSurface {
  gap?: (x: number, y: number, z: number) => number
  project: (p: Float32Array, i: number, margin?: number, h?: number) => unknown
  motion?: (x: number, y: number, z: number, out: Float32Array, offset?: number) => false | number
  moving?: boolean
  unchanged?: boolean
}

/** Optional contact probe that may expose `.gap(...)` (covers both `LockContactSurface` and `ContactField`). */
export type LockContactProbe = LockContactSurface | ContactField

/** Scalp collider slice used by `lockContacts`. */
export interface LockScalpCollider {
  project: (p: Float32Array, k: number, margin: number) => unknown
}

// ---------------------------------------------------------------------------------------------
// Exposure & section bindings (`exposure.ts`, `section-bindings.ts`)

/** Fiber input slice read by `exposureClassifier` and `bakeExposure`. */
export interface ExposureInput {
  ids: Uint16Array
  out: Float32Array
  inner?: Uint8Array | null
}

/** Per-section error, bend-risk and curvature layout returned by `sectionLayout`. */
export type LockSectionLayout = {
  risks: Uint8Array
  error: Uint8Array
  body: Uint8Array
  round: Uint8Array
  capacity: number
}

// ---------------------------------------------------------------------------------------------
// Motion, friction & live playback (`motion.ts`, `motion-contact.ts`, `friction.ts`, `live.ts`)

/** Mutable solver diagnostics counters shared by `motion.ts`, `motion-contact.ts` and `friction.ts`. */
export interface LockMotionStats {
  steps: number
  parents: number
  active: number
  sleeping: number
  split: number
  pinned: number
  rails: number
  chords: number
  nodes: number
  gripping: number
  sliding: number
}

/** Contact resolver handle returned by `lockContacts`. */
export interface LockContactsHandle {
  awake: (field: LockContactSurface | null | undefined, start: number, end: number) => boolean
  resolve: (
    field: LockContactSurface | null | undefined,
    start: number,
    end: number,
    twist: number,
    hit: Uint8Array,
    dirty: boolean,
  ) => number
  torque: Float32Array
  margin: Float32Array
  foot: Float32Array
  railGap: number
  state: {
    surfaceGap: Float32Array
    depth: Float32Array
    normal: Float32Array
    trial: Float32Array
    anchorTwist: Float32Array
    torque: Float32Array
    foot: Float32Array
  }
}

/** Friction solver handle returned by `lockFriction`. */
export interface LockFrictionHandle {
  fan: Float32Array
  awake: (field: LockContactSurface | null | undefined, a: number, b: number) => boolean
  correct: (
    field: LockContactSurface | null | undefined,
    a: number,
    b: number,
    scale: number,
    friction: number,
    dirty: boolean,
    gaps: Float32Array,
    hit: Uint8Array,
  ) => number
  active: Uint8Array
  normal: Float32Array
  state: {
    fan: Float32Array
    sliding: Uint8Array
    frictionNormal: Float32Array
    frictionActive: Uint8Array
  }
}

/** Groom physics sliders read by `createLockSolver`. */
export interface LockMotionSettings {
  wind?: number
  stiffness?: number
  damping?: number
  friction?: number
}

/** Collider and surface options passed to `createLockSolver` / `createLiveLocks`. */
export interface LockSolverOptions {
  scalp?: LockScalpCollider | ScalpField | null
  contact?: LockContactSurface | ContactField | null
  colliders?: ArrayLike<number>[]
}

/** Typed-array state fields captured in a `LockSolverSnapshot`. */
export interface LockSolverState {
  positions: Float32Array
  velocity: Float32Array
  twist: Float32Array
  spin: Float32Array
  quiet: Uint8Array
  separate: Uint8Array
  drive: Float32Array
  surfaceGap: Float32Array
  depth: Float32Array
  normal: Float32Array
  trial: Float32Array
  anchorTwist: Float32Array
  torque: Float32Array
  foot: Float32Array
  fan: Float32Array
  sliding: Uint8Array
  frictionNormal: Float32Array
  frictionActive: Uint8Array
}

/** Checkpoint returned by `LockSolver.snapshot()` and restored by `LockSolver.restore(...)`. */
export interface LockSolverSnapshot extends LockSolverState {
  steps: number
  dirty: boolean
  materialScale: number
  materialSteps: number
}

/** Lock dynamics solver returned by `createLockSolver`. */
export interface LockSolver {
  step: (
    time: number,
    shake?: number,
    inertia?: ArrayLike<number>,
    angular?: {x: number; y: number; z: number} | null,
  ) => Float32Array
  setContact: (next: LockContactSurface | ContactField | null | undefined, steps?: number) => void
  wake: (lock?: number) => void
  snapshot: () => LockSolverSnapshot
  restore: (saved: LockSolverSnapshot) => void
  delta: Float32Array
  fan: Float32Array
  positions: Float32Array
  stats: LockMotionStats
}

/** Sample shape accepted by `smoothLockSeam`. */
export interface LockSeamSample {
  motion?: Float32Array
  fan?: Uint8Array
}

// ---------------------------------------------------------------------------------------------
// Hybrid lock renderer (`render-geometry.ts`, `render-sections.ts`, `render.ts`)

/** Minimal bake slice accepted by `detailOrder`. */
export interface DetailOrderBake {
  fiberLocks: Uint16Array
  rig: Pick<LockRig, 'frames' | 'parent'>
}

/** Minimal fibers slice accepted by `detailOrder`. */
export interface DetailOrderFibers {
  ids: Uint16Array
  inner?: Uint8Array | null
  out: Float32Array
}

/** Section selector handle returned by `sectionSelection`. */
export interface SectionSelectionHandle {
  drawList: DataTexture
  represented: DataTexture
  influence: Float32Array
  select: (x: number, y: number, z: number, level?: number, support?: boolean) => number
  readonly fiberCount: number
  readonly blockCount: number
  readonly bendCount: number
}

/** Detail geometry result (non-section fallback) returned by `detailGeometry`. */
export interface DetailGeometryResult {
  geometry: InstancedBufferGeometry
  texture: DataTexture
  order: Uint16Array
  hasSpans: boolean
  step?: undefined
  selection?: undefined
  maps?: undefined
  updateDye?: undefined
}

/** Section-based detail layer returned by `detailSections`. */
export interface DetailSectionsResult {
  geometry: InstancedBufferGeometry
  texture: DataTexture
  updateDye: (weights: Float32Array) => void
  selection: SectionSelectionHandle
  step: number
  maps: {
    fiberInfo: DataTexture
    drawList: DataTexture
    represented: DataTexture
  }
  order?: undefined
  hasSpans?: undefined
}

/** Union of section-based and legacy detail layers consumed by `dyeBindings` and `hybridHair`. */
export type DetailLayer = DetailGeometryResult | DetailSectionsResult

/** Uniform bag shared by the core, fringe, shadow and detail shader materials in `hybridHair`. */
export type HybridHairUniforms = Record<string, IUniform<unknown>> & {
  framesMap: IUniform<DataTexture>
  visibilityMap: IUniform<DataTexture>
  arcMap: IUniform<DataTexture>
  sheenMap: IUniform<DataTexture>
  supportA: IUniform<DataTexture>
  supportB: IUniform<DataTexture>
  coverageMap: IUniform<DataTexture>
  flowMap: IUniform<DataTexture>
  skinRadius: IUniform<DataTexture>
  bodyField: IUniform<Data3DTexture>
  detailPath: IUniform<DataTexture>
  checkScalp: IUniform<boolean>
  checkBody: IUniform<boolean>
  checkSupport: IUniform<boolean>
  supportMix: IUniform<number>
  hairCover: IUniform<Vector4>
  rootDye: IUniform<Color>
  rootSpan: IUniform<Vector2>
  skinOrigin: IUniform<Vector3>
  fieldOrigin: IUniform<Vector3>
  fieldSize: IUniform<Vector3>
  power: IUniform<number>
  density: IUniform<number>
  opticalScale: IUniform<number>
  viewportHeight: IUniform<number>
  detailCount: IUniform<number>
  detailStride: IUniform<number>
  curveDetail: IUniform<number>
  influence: IUniform<Float32Array | undefined>
  showLocks: IUniform<boolean>
  tint: IUniform<Color>
  accent: IUniform<Color>
  sun: IUniform<Vector3>
  finish: IUniform<Vector4>
}

/** Renderer diagnostics exposed on `hybridHair(...).stats`. */
export interface HybridHairStats {
  locks: number
  cards: number
  cardTriangles: number
  detailLimit: number
  detailCount: number
  detailSections: number
  triangles: number
  frameBytes: number
  detailStride?: number
  contactSections?: number
}

/** Hybrid hair renderer handle returned by `hybridHair` (`render.ts`). */
export interface HybridHairHandle {
  mesh: Group
  update: (look: HairLook, dynamic?: boolean) => void
  applyMotion: (delta?: Float32Array | null, fan?: Float32Array | Uint8Array | null) => void
  dispose: () => void
  setDebug: (mode: string) => void
  useSurface: (field?: ContactField | null) => void
  useSupport: (a?: Uint8Array | null, b?: Uint8Array | null, t?: number) => void
  stats: HybridHairStats
  readonly frames: FrameBasis
}

/** Depth sorter callback returned by `depthOrder`. */
export type CardDepthSorter = (mesh: Object3D, view: Camera, centers: Float32Array) => void

// ---------------------------------------------------------------------------------------------
// Runtime export (`runtime.ts`, `runtime-worker.ts`)

/** Bake slice cloned into `buildRuntimeZip`. */
export interface RuntimeZipBake {
  rig: LockRig
  fiberLocks: Uint16Array
  optics: LockOptics
  cards: BuiltCards
  exposure?: LockExposure | null
  seams: Uint16Array | Int32Array | number[] | undefined
  representatives: Uint16Array
}

/** Fiber slice cloned into `buildRuntimeZip` and accepted by `runtimeZip`. */
export interface RuntimeZipFibers {
  ids: Uint16Array
  keys?: Uint32Array
  out: Float32Array
  inner?: Uint8Array | null
  shade?: Float32Array | null
  sourceLocks?: Int32Array | null
}

/** Scalp slice cloned into `buildRuntimeZip`. */
export interface RuntimeZipScalp {
  data: Uint8Array
  w: number
  h: number
}

/** Payload passed to `buildRuntimeZip` and posted to `runtime-worker.ts`. */
export interface RuntimeZipInput {
  files: Record<string, Uint8Array>
  bake: RuntimeZipBake
  fibers: RuntimeZipFibers
  scalp?: RuntimeZipScalp | null
}

/** Options passed to `runtimeZip`. */
export interface RuntimeZipOptions {
  signal?: AbortSignal
  scalp?: RuntimeZipScalp | ScalpField | null
}

/** Array descriptor written into `locks/manifest.json`. */
export interface RuntimeArrayMeta {
  file: string
  type: 'f32' | 'u32' | 'i32' | 'u16' | 'u8' | 'i8'
  shape: number[]
  byteLength: number
}

/** Exposure block written into `locks/manifest.json`. */
export interface RuntimeExposureMeta {
  version: number
  resolution: number
  blockSize: number
  blocksPerFiber: number
  viewCount: number
  wordsPerView: number
  directions: string
  masks: string
  viewSpace: string
  bitOrder: string
  bit: string
  keep: number
  stations: string
}

/** Re-export for convenience inside B16 modules. */
export type {LockBindings, LockExposure}
