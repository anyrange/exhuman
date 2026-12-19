// Batch B15 (hair-studio/locks A: build, cache, codec, support, view-bins, optics, cards,
// worker, prepare, session, portrait bake/pose/programs/strands, game export & package).
// Types only. Worker entry points (`worker.ts`, `package-worker.ts`) import this file, so
// nothing here names a DOM-only type or imports types/context.ts or types/stage.ts.
import type {Color, Group, Mesh, MeshPhysicalMaterial, Vector3} from 'three'
import type {ContactField, HairBase, ScalpField, StrandFibers, StudioGroom, StyledGroom} from './B14.ts'

// ---------------------------------------------------------------------------------------------
// Lock bake input & core structures (`build.ts`, `session.ts`, `prepare.ts`, `worker.ts`)

/** Dense lock bake input produced by `lockInput` and consumed by `buildLocks` / `prepareLocks`. */
export interface LockInput {
  out: Float32Array
  ids: Uint16Array
  keys?: Uint32Array
  holds?: Float32Array
  zones?: Uint8Array | number[]
  sourceLocks?: Int32Array
  inner?: Uint8Array | null
  wisps?: Uint8Array
  cut: string
}

/** Cluster hierarchy produced by `cluster.ts` `clusterLocks`. */
export interface LockClusters {
  groups: number[][]
  parent: Uint16Array
  parentCount: number
  parentRepresentatives: Uint16Array
  seams?: Uint16Array | Int32Array | number[]
  [key: string]: unknown
}

/** Rest frames of all locks produced by `frames.ts` `buildFrames`. */
export interface LockFrames {
  centers: Float32Array
  tangents: Float32Array
  normals: Float32Array
  binormals: Float32Array
  twist: Float32Array
  radii: Float32Array
  coreRadii?: Float32Array
  arcLengths: Float32Array
  kinds: string[]
  axes?: Float32Array
  [key: string]: unknown
}

/** Lock rig passed to motion solvers and export builders. */
export interface LockRig {
  frames: LockFrames
  parent: Uint16Array
  parentCount: number
  parentRepresentatives: Uint16Array
}

/** Precomputed directional visibility & sheen maps (`optics.ts` `bakeOptics`). */
export interface LockOptics {
  visibility: Uint8Array
  sheen: Uint8Array
}

/** Octahedral exposure bitsets (`exposure.ts` `bakeExposure`, validated by `view-bins.ts`). */
export interface LockExposure {
  resolution: number
  blockSize: number
  blocksPerFiber: number
  directions: Float32Array
  masks: Uint32Array
}

/** Section bindings for fine detail strands (`section-bindings.ts`, validated by `view-bins.ts`). */
export interface LockBindings {
  path: Float32Array
  tipLengths: Float32Array
  layout: {
    risks: Uint8Array
    error: Uint8Array
    body: Uint8Array
    round: Uint8Array
    capacity: number
    [key: string]: unknown
  }
}

/** Complete lock bake returned by `buildLocks` (`build.ts`). */
export interface LockBake {
  rig: LockRig
  clusters: LockClusters
  cards: BuiltCards
  optics: LockOptics
  fiberLocks: Uint16Array
  exposure: LockExposure
  bindings: LockBindings
}

/** Lock bake enriched with cache/worker metadata (`worker.ts` / `prepare.ts`). */
export interface PreparedLockBake extends LockBake {
  key: string
  cached: boolean
  bytes: number
  storageError: string | undefined
}

// ---------------------------------------------------------------------------------------------
// Cache (`cache.ts`)

/** Row stored in the IndexedDB `usage` object store. */
export interface LockCacheUsageRow {
  key: string
  bytes: number
  time: number
}

/** Row stored in the IndexedDB `geometry` object store. */
export interface LockCacheGeometryRow {
  bake: LockBake
  bytes: number
}

// ---------------------------------------------------------------------------------------------
// Support (`support.ts`)

/** Optional tuning overrides for `spanProjection` and `projectSpan`. */
export interface SpanProfile {
  length?: number
  margin?: number
  limit?: number
  slope?: number
}

// ---------------------------------------------------------------------------------------------
// Optics (`optics.ts`)

/** Reusable density grid target passed to `densityGrid`. */
export interface DensityGridTarget {
  cell: number
  size: [number, number, number]
  origin: [number, number, number]
  data: Float32Array
}

/** Result of `densityGrid`. */
export interface DensityGridResult {
  data: Float32Array
  w: number
  h: number
  l: number
  ox: number
  oy: number
  oz: number
  scale: number
}

// ---------------------------------------------------------------------------------------------
// Cards & atlas (`cards.ts`, `cards-atlas.ts`)

/** Options for `buildCards` and `bakeAtlas`. */
export interface CardBuildOptions {
  vertexBudget?: number
  size?: number
  minRows?: number
  widthScale?: number
  contourOnly?: boolean
  hybrid?: boolean
  children?: number
  diameter?: number
  alphaCutoff?: number
}

/** Atlas tile rectangle in texels. */
export interface AtlasTile {
  size: number
  x: number
  y: number
  w: number
  h: number
}

/** One mip level of a card atlas. */
export interface AtlasLayer {
  size: number
  coverage: Uint8Array
  flow: Uint8Array
}

/** Full card atlas with mip chain (`bakeAtlas`). */
export interface CardAtlas extends AtlasLayer {
  mips: AtlasLayer[]
}

/** One lock batch before strip fitting (`cards.ts`). */
export interface CardBatch {
  lock: number
  members: number[]
}

/** Projected lock batch (`cards.ts` `project`). */
export interface ProjectedCardItem extends CardBatch {
  index: number
  paths: Float32Array
  u: Float32Array
  mid: Float32Array
  radius: Float32Array
  along: Float32Array
  length: number
  extents: number[]
  hybrid: boolean
}

/** One fitted card strip prior to atlas rasterization and vertex emission (`cards.ts` `fit`). */
export interface CardStrip {
  item: ProjectedCardItem
  columns: number
  axis: number
  xyz: Float32Array
  splits: {at: number; error: number}[]
  crossed: boolean
  rows: number[]
  tile?: AtlasTile
}

/** Descriptor of one emitted card mesh strip. */
export interface CardDescriptor {
  lock: number
  first: number
  count: number
  indexStart: number
  indexCount: number
  columns: number
  tile: AtlasTile
  axis: number
  kind: 'crossed' | 'arched' | 'flat'
}

/** Card geometry + atlas returned by `buildCards`. */
export interface BuiltCards {
  positions: Float32Array
  uv: Float32Array
  indices: Uint32Array
  lockIds: Uint16Array
  stations: Float32Array
  cards: CardDescriptor[]
  atlas: CardAtlas
  strength?: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Session & preparation (`prepare.ts`, `session.ts`)

/** Options passed to `prepareLocks`. */
export interface PrepareLocksOptions {
  signal?: AbortSignal
  onProgress?: (progress: number, generating?: boolean) => void
  rebuild?: boolean
}

/** Client callback registered on an in-flight `prepareLocks` job. */
export type PrepareClient = (error?: unknown, bake?: PreparedLockBake) => void

/** In-flight worker job tracked by `prepare.ts`. */
export interface PrepareJob {
  worker: Worker
  key: string
  rebuild: boolean
  clients: Set<PrepareClient>
  progress: number
  generating?: boolean
}

/** Live fit state bound into `lockSession`. */
export interface LockSessionFit {
  base: HairBase
  current: StyledGroom
  fibers: StrandFibers
  scalp: ScalpField | null | undefined
  contact: ContactField | null | undefined
}

/** Hybrid hair renderer handle returned by `locks/render.ts` `hybridHair`. */
export interface HybridHairView {
  mesh: Group | Mesh
  stats: unknown
  update(look: unknown, dynamic?: boolean): void
  setDebug(mode: string): void
  applyMotion(motion: Float32Array | null | undefined, fan?: unknown): void
  useSupport(a: Uint8Array | null | undefined, b?: Uint8Array | null, mix?: number): void
  useSurface(field: ContactField): void
  dispose(): void
}

/** Status union published by `lockSession`. */
export type LockSessionStatus =
  | {phase: 'idle'}
  | {phase: 'building'; progress: number; generating: boolean}
  | {phase: 'ready'; cached: boolean; elapsed: number; stats: unknown; parents: number}
  | {phase: 'error'; message: string}

/** In-flight `lockSession.ensure` task. */
export interface LockSessionTask {
  controller: AbortController
  rebuild: boolean
  promise?: Promise<PreparedLockBake>
}

// ---------------------------------------------------------------------------------------------
// Portrait pose, bake & strands (`portrait-pose.ts`, `portrait-bake.ts`, `portrait-strands.ts`)

/** Options passed to `bakePortraitPose`. */
export interface PortraitPoseOptions {
  motion?: Float32Array[]
  fan?: Uint8Array[]
  fps?: number
  loop?: boolean
  clipName?: string
}

/** Packed portrait pose returned by `bakePortraitPose`. */
export interface PackedPortraitPose {
  data: Uint16Array
  index: Uint32Array
  width: number
  height: number
  origin: number[]
  step: number[]
  locks: number
  stations: number
  keys: number
  fps: number
  loop: boolean
  clipName: string
  fixed: number
  stride: number
  samples: number
}

/** Options passed to `bakePortraitData` and `portraitArchive`. */
export interface PortraitBakeOptions extends PortraitPoseOptions {
  support?: Uint8Array[]
  scalp?: Uint8Array
  player?: string
}

/** Fibers slice passed to portrait and game exporters. */
export interface ExportFibers {
  out: Float32Array
  ids: Uint16Array
  inner?: Uint8Array | null
  wispStart?: number
}

/** Look slice passed to portrait and game exporters. */
export interface ExportHairLook {
  groom: StudioGroom
  hairColor: string
  assetId?: string
}

/** Options passed to `portraitStrands`. */
export interface PortraitStrandOptions {
  vertexBudget?: number
  radius?: number
  guideWidths?: number[]
}

/** Fine detail stroke candidate inside `portrait-strands.ts`. */
export interface StrandCandidate {
  i: number
  lock: number
  score: number
  a: number
  b: number
}

/** Built fine detail strands mesh returned by `portraitStrands`. */
export interface PortraitStrandMesh {
  positions: Float32Array
  normals: Float32Array
  tangents: Float32Array
  indices: Uint16Array
  uv: Float32Array
  lockIds: Uint16Array
  stations: Float32Array
  fiberIds: Uint16Array
  weights: Float32Array
  count: number
}

/** UHP1 binary header metadata written by `bakePortraitData`. */
export interface PortraitBakeMeta {
  version: number
  pose: Omit<PackedPortraitPose, 'data' | 'index'>
  scale: number[]
  fibers: number
  cards: number
  vertices: number
  triangles: number
  size: number
  levels: number
  support: boolean
  scalp: boolean
  drawCapacity: number
  tint: number[]
  accent: number[]
  coverage: number
  finish: number[]
  packedDye?: boolean
  packedWidths?: boolean
  rootSpan?: number[]
  [key: string]: unknown
}

// ---------------------------------------------------------------------------------------------
// Game export (`game-clip.ts`, `game-core.ts`, `game-rig.ts`, `game-glb.ts`, `game-portrait.ts`, `game.ts`, `package.ts`)

/** Serialized fields passed to `gameShake` and `package-worker.ts`. */
export interface GameHairFields {
  scalp?: Uint8Array
  contact?: Uint8Array
  colliders?: unknown
}

/** Clip descriptor produced by `gameShake` or `ctx.motion.gameHairClip()`. */
export interface GameClipInput {
  motion?: Float32Array[]
  fan?: Uint8Array[]
  support?: Uint8Array[]
  fps?: number
  clipName?: string
  sample?: boolean
  loop?: boolean
  player?: string
  playerLicense?: string
}

/** Normalized clip returned by `clipFor`. */
export interface NormalizedGameClip {
  name: string
  fps: number
  count: number
  motion?: Float32Array[]
  sample: boolean
  loop: boolean
}

/** One bone in a compressed game hair skeleton (`gameRig`). */
export interface GameRigBone {
  name: string
  parent: number
  rest: Vector3
  translations?: Float32Array
  rotations?: Float32Array
}

/** Geometry slice accepted by `GameHairRig.bind`. */
export interface BindableGameGeometry {
  lockIds: Uint16Array
  stations: Float32Array | Uint8Array | Uint16Array
  positions?: Float32Array
  streaks?: Uint8ClampedArray
}

/** Compressed skinning rig returned by `gameRig`. */
export interface GameHairRig {
  bones: GameRigBone[]
  clip: NormalizedGameClip
  bind(geometry: BindableGameGeometry): {joints: Uint8Array; weights: Uint8Array}
}

/** Surface-nets source volume (`game-core.ts`). */
export interface CoreSurfaceSource {
  xyz: Float32Array
  indices: Uint32Array
  ao: number[]
  streaks?: Uint8ClampedArray
}

/** Unwrapped opaque hair volume core (`game-core.ts`). */
export interface GameHairCore {
  positions: Float32Array
  uv: Float32Array
  indices: Uint16Array
  lockIds: Uint16Array
  stations: Uint8Array
  shade: Float32Array
  source: number[]
  streaks?: Uint8ClampedArray
}

/** Pigment sampler pair returned by `lockPigment`. */
export interface LockPigmentSampler {
  tint: Color
  pigment: (lock: number, t: number, arc: number, fiber?: number) => Color
}

/** Geometry input to `game-glb.ts` `attributes` (either a `GameHairCore` or `BuiltCards`). */
export interface GameGlbGeometry {
  positions: Float32Array
  uv: Float32Array
  indices: Uint16Array | Uint32Array
  lockIds: Uint16Array
  stations: Float32Array | Uint8Array
  shade?: Float32Array
  source?: number[]
  streaks?: Uint8ClampedArray
  strength?: Float32Array
}

/** Minimal glTF 2.0 JSON document assembled by `assembleGameGlb`. */
export interface GameGlbJson {
  asset: {version: string; generator: string}
  scene: number
  scenes: {name: string; nodes: number[]}[]
  nodes: {name?: string; mesh?: number; skin?: number; translation?: number[]; children?: number[]}[]
  meshes: {primitives: {attributes: Record<string, number>; indices: number; material: number}[]}[]
  materials: Record<string, unknown>[]
  buffers: {byteLength: number}[]
  bufferViews: {buffer: number; byteOffset: number; byteLength: number; target?: number}[]
  accessors: {
    bufferView: number
    type: string
    componentType: number
    count: number
    normalized?: boolean
    min?: number[]
    max?: number[]
  }[]
  extensionsUsed?: string[]
  images?: {name: string; mimeType: string; bufferView: number}[]
  samplers?: {wrapS: number; wrapT: number; minFilter: number; magFilter: number}[]
  textures?: {source: number; sampler: number}[]
  skins?: {joints: number[]; skeleton: number; inverseBindMatrices: number}[]
  animations?: {
    name: string
    channels: {sampler: number; target: {node: number; path: string}}[]
    samplers: {input: number; output: number; interpolation: string}[]
  }[]
}

/** Helper callbacks passed to `assembleGameGlb`'s writer callback. */
export interface GameGlbWriter {
  json: GameGlbJson
  view: (array: ArrayBufferView, target?: number) => number
  accessor: (array: Float32Array | Uint16Array | Uint8Array, width: number, target?: number, bounds?: boolean) => number
  attribute: (
    array: Float32Array | Uint16Array | Uint8Array,
    width: number,
    normalized?: boolean,
    bounds?: boolean,
  ) => number
}

/** Static card mesh returned by `staticMesh` (`game-glb.ts`). */
export type StaticHairMesh = Mesh<import('three').BufferGeometry, MeshPhysicalMaterial> & {dispose(): void}

/** One LOD level entry written to `manifest.json` (`game.ts` / `game-portrait.ts`). */
export interface GameManifestLevel {
  id: string
  file: string
  minHeadPixels: number
  budget: number
  vertices: number
  triangles: number
  coreVertices: number
  cards: number
  strokes?: number
  primitives: number
  animatedJoints: number
  animation: string | null
  textureSize: number
  coreTextureSize: number
  directionSize: number
  textures: number
  textureBytesRGBA8BaseLevel: number
  bytes: number
}

/** Manifest JSON written by `gamePackage`. */
export interface GameHairManifest {
  version: number
  target?: string
  name: string
  units: string
  up: string
  forward: string
  pivot: string
  originInPortrait: number[]
  attachment: string
  motion: {
    name: string
    sample: boolean
    frames: number
    fps: number
    duration: number
    space: string
    loop: boolean
  }
  source: {fibers: number; locks: number}
  levels: GameManifestLevel[]
  portrait?: Record<string, unknown>
}

/** Options passed to `gamePackage` (`game.ts`). */
export interface GamePackageOptions extends GameClipInput {
  target?: string
  progress?: (message: string) => void
  scalp?: Uint8Array
}

/** Options passed to `packageHair` (`package.ts`). */
export interface PackageHairOptions {
  target?: string
  animation?: string
}

/** Result returned by `packageHair` (`package.ts`). */
export interface PackagedHairResult {
  bytes: Uint8Array
  clipName: string
}
