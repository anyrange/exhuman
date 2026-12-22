// Fitted and knit garment shapes: stocking and ribbon shells, connected stitch patches, ribbon
// bows, staged grip dynamics, knit damage projection and growth, knit surface session state, atlas
// unwrapping, portable texture baking and the fitted garment runtime. Nothing here names a DOM-only
// type or imports `context.ts` or `stage.ts`, because worker programs reach this file.
import type {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Face,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
} from 'three'
import type {IndexArray, NumericArray, Topology, TypedArray, Vec3Buffer} from './geometry.ts'
import type {BodyFrame, RefinementPatch} from './frame.ts'
import type {FabricPhysics, GarmentDamage, GarmentItem, GarmentMaterial, GarmentRegion, ViewSide} from './state.ts'
import type {
  DamageBakeOwner,
  DamageKind,
  DamageMark,
  DamagePattern,
  DamageSide,
  DamageTest,
  GarmentMaterialOptions,
  ShaderId,
  StockingFoldSettings,
  WrinkleMapSample,
} from './damage.ts'

// ---------------------------------------------------------------------------------------------
// Fitted shell (`fitted-shell.ts`, `fitted-patch.ts`)

/** Body archive slice read by `fitted-shell.ts` and `fitted.ts`. */
export interface FittedBody {
  anchor: Float32Array
  triangles: Uint32Array
  engine?: string
  jointNames?: string[]
}

/** Frame slice read by `fitted-shell.ts` and `fitted.ts`. */
export interface FittedFrame {
  positions: Vec3Buffer
  normals: Vec3Buffer
  joints?: Vec3Buffer
  restPositions?: Vec3Buffer
  refinement?: RefinementPatch | null
  seated?: boolean
  rightToe?: boolean
  airToes?: boolean
  airToeSide?: unknown
  airToeAmount?: number
}

/** Normalized shell cut settings returned by `shellSettings`. */
export interface FittedShellSettings {
  tilt: number
  edge: number
  width: number
  ribbon: boolean
  side: ViewSide
}

/** One toe-cap sample vertex tuple passed to `buildShell`'s `vertex(...)`. */
export type ToeCapSample = [a: number, d: number, e: number, v: number, w: number, generated: boolean, distance: number]

/** Cached forefoot convex hull cap per side (`fitted-shell.ts`). */
export interface ToeCapCache {
  center: Vector3
  size: Vector3
  rings: ToeCapSample[][]
  pole: ToeCapSample
}

/** Cached ribbon sweep cut surface (`fitted-shell.ts`). */
export interface CutSurfaceSweep {
  width?: number
  tilt?: number
  source?: Float32Array
  anchor: Float32Array
  indices: Uint32Array
  coord: Float32Array
}

/** Mutable Float32Array attribute views stored on a `FittedShell`. */
export interface FittedShellAttrs {
  position: Float32Array
  normal: Float32Array
  strain: Float32Array
  damage: Float32Array
  contact: Float32Array
  lift: Float32Array
  occlusion: Float32Array
  uv: Float32Array
  waleStrain?: Float32Array
  knitMagnitude?: Float32Array
}

/** Direct welded-body support weights of an unrefined shell (`rig/garments.ts`). */
export interface FittedShellSupport {
  primary: Uint32Array
  other: Uint32Array
  third: Uint32Array
  wB: Float32Array
  wC: Float32Array
  derived: Uint8Array
}

/** Cached welded edge list used by `strainField` (`fitted.ts`). */
export interface FittedEdgeTable {
  base: Float32Array
  a: Uint32Array
  b: Uint32Array
  reciprocal: Float64Array
  weight: Uint8Array
  length: number
}

/** Layer occlusion callback installed on non-ribbon fitted shells. */
export type FittedShadeFn = (
  bow: FittedBow,
  settings: FittedShellSettings,
  item: GarmentItem,
  apposition: (which: DamageSide, x: number, y: number, z: number) => number,
) => void

/** Collision & layering metadata published as `shell.collision` / `fitted.cloth`. */
export interface FittedCollision {
  positions: Float32Array
  indices: IndexArray
  thickness: number
  top?: number
  bottom?: number
  left?: number
  right?: number
  shade?: FittedShadeFn
}

/** Toe envelope updater function returned by `toeEnvelope`. */
export type ToeEnvelopeFn = (positions: NumericArray, offset: number, out?: Float32Array, amount?: number) => void

/** Pose-preview updater function returned by `shell.posePreview(...)`. */
export type FittedPosePreview = (frame: FittedFrame, out: Float32Array, shade: Float32Array) => void

/** Fitted stocking or ribbon mesh state built by `buildShell` and enriched by `createFitted` / `knitSurface`. */
export interface FittedShell {
  keys: string[]
  part: Uint8Array
  ref: Float32Array
  count: number
  geometry: BufferGeometry
  attrs: FittedShellAttrs
  baseVertex: Uint32Array
  restFaces: IndexArray
  normal: Float32Array
  origin: Float32Array
  project(frame: FittedFrame): void
  moved(frame: FittedFrame): boolean
  fitRest(rest?: NumericArray | null, base?: Float32Array, scratch?: Float32Array | null): Float32Array
  tip: Float32Array
  posePreview(clearance: {left: number; right: number}): FittedPosePreview
  support: FittedShellSupport | null
  h: Float32Array
  wrap: Map<number, number>
  settings: FittedShellSettings
  blendJunction(n: Float32Array): void
  samples?: Uint8Array
  edges?: FittedEdgeTable
  collision?: FittedCollision
  shaded?: boolean
  base?: Float32Array
  rest?: NumericArray
  caps?: (ToeEnvelopeFn | null | undefined)[]
  updateAnkle?: (stretch: number) => void
  lastFit?: string
  lifted?: boolean
  tearRuns?: DamageRun[]
  legacyDamage?: Float32Array | null
  cutDamage?: Float32Array | null
}

/** Shortest-path stitch patch returned by `connectedPatch`. */
export interface StitchPatch {
  ids: number[]
  distance: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Ribbon bow (`fitted-bow.ts`)

/** One contact-occlusion sample along a ribbon bow loop or tail. */
export interface BowSample {
  k: number
  radius: number
  tail: boolean
  range2?: number
  opacity?: number
}

/** Built ribbon bow attachment returned by `makeBow`. */
export interface FittedBow {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial[]>
  sign: number
  fan: boolean
  update(shell: FittedShell, item: GarmentItem, frame: FittedFrame, dt: number, diagnostic: string, axis: Vector3): void
  samples: BowSample[]
  readonly id: number
  readonly active: boolean
  reset(): void
  dispose(): void
}

// ---------------------------------------------------------------------------------------------
// Staged grip and pick (`fitted-grip.ts`, `fitted.ts`)

/** Picked point on a fitted surface (enriched with barycentric coords for knit grips). */
export interface FittedPick {
  region: string
  side: DamageSide
  index: number
  corners?: number[]
  barycentric?: number[]
  start?: Vector3
  center?: Vector3
  dragNormal?: Vector3
  face?: Face | null
}

/** Raycast intersection hit accepted by `fitted.pick`. */
export interface FittedRaycastHit {
  object?: Object3D
  face?: Face | null
  point?: Vector3
  index?: number
  region?: string
  side?: DamageSide
  center?: Vector3
  start?: Vector3
  corners?: number[]
  barycentric?: number[]
  dragNormal?: Vector3
}

/** Staged grip patch and spring parameters attached to a `FittedHandle`. */
export interface StagedGrip {
  corners: number[]
  barycentric: number[]
  normal: Vector3
  anchor: Vector3
  weights: Float32Array
  leg?: number
  limit?: number
  ids?: number[]
  gradient?: number
  lateral?: number
  influence?: number
  shading?: Float32Array
}

/** Active pull handle or pin on a fitted garment. */
export interface FittedHandle {
  id: number
  index: number
  center: Vector3
  ankle: number
  transverse: number
  goal: Vector3
  delta: Vector3
  velocity: Vector3
  radius: number
  sign: number
  stress: number
  lift: number
  region: string
  start?: Vector3
  progress?: number
  elapsed?: number
  dragNormal?: Vector3
  startAnchor?: Vector3
  grip?: StagedGrip
  shake?: Vector3
  vector?: number[]
}

/** Input point accepted by `fitted.pull`, `fitted.slide`, `fitted.contact`, etc. */
export type PointLike = Vector3 | NumericArray

// ---------------------------------------------------------------------------------------------
// Knit damage and surface (`knit-damage.ts`, `knit-surface.ts`)

/** Projected rest-space damage mark evaluated by `tearValue`, `knitSurface`, `knitExport`, and `tearRender`. */
export interface DamageRun {
  id: number
  kind: DamageKind
  side: DamageSide
  region: string
  width: number
  length: number
  progress: number
  seed: number
  center: Vector3
  normal: Vector3
  tangent: Vector3
  cross: Vector3
  size: number
  pattern?: DamagePattern
  uAxis?: Vector3
  vAxis?: Vector3
  u?: number
  v?: number
  depth?: number
  runScale?: number
  vertices?: Set<number>
  preview?: boolean
}

/** Damage mark with generator-2 pattern guaranteed. */
export type PatternedDamageMark = DamageMark & {pattern: DamagePattern}

/** Projected damage run with generator-2 pattern fields guaranteed. */
export type PatternedDamageRun = DamageRun & {
  pattern: DamagePattern
  uAxis: Vector3
  vAxis: Vector3
  u: number
  v: number
  depth: number
  runScale: number
}

/** Surface hit returned by `locate` in `knit-damage.ts`. */
export interface DamageSurfaceHit {
  corners: [number, number, number]
  normal: Vector3
}

/** Per-shell spatial index and projected run cache (`knit-damage.ts`). */
export interface DamageChartCache {
  regions: Map<string, Map<number, number[]>>
  runs: WeakMap<DamageMark, DamageRun | null>
}

/** Handle or pick fields read by `pickDamage`, `growDamage`, and `growPattern`. */
export interface DamageHandleInput {
  region: string
  center?: Vector3
  side?: DamageSide
  sign?: number
  index?: number
}

/** Result of `projectDamage`. */
export interface ProjectedDamage {
  runs: DamageRun[]
  inactive: number[]
}

/** Session damage test extended with an optional rupture notification (`fitted.ts`). */
export type KnitDamageTest = DamageTest & {
  onRupture?: (opened: boolean) => void
}

/** Live damage surface manager returned by `knitSurface`. */
export interface KnitSurface {
  sync(surface: FittedShell, next: GarmentItem, session?: KnitDamageTest | null): boolean
  dispose(): void
  repairMesh(mesh: Mesh<BufferGeometry, Material[]>): Mesh<BufferGeometry, Material[]> | undefined
  showProgress(h: FittedHandle | null, progress: number): boolean
  tear(h: DamageHandleInput, progress?: number): boolean
  repair(pick: DamageHandleInput | null | undefined): boolean
  canRepair(pick: DamageHandleInput | null | undefined): boolean
  reset(): void
  matches(next: DamageBakeOwner | null | undefined): boolean
  readonly suspended: boolean
  readonly inactive: number[]
  readonly runs: DamageRun[]
  readonly test: KnitDamageTest | null | undefined
}

// ---------------------------------------------------------------------------------------------
// Knit atlas and portable export (`knit-atlas.ts`, `knit-export.ts`)

/** One projected triangle in `knitAtlas` / `rasterKnit`. */
export interface KnitAtlasFace {
  i: number
  ids: [number, number, number]
  base: [number, number, number]
  side: boolean
  slot: number
  area: number
  normal: number[]
  neighbors: KnitAtlasFace[]
  chart?: KnitAtlasChart
  tried?: KnitAtlasChart
  x?: number[]
  y?: number[]
}

/** One packed UV chart in `knitAtlas`. */
export interface KnitAtlasChart {
  faces: KnitAtlasFace[]
  left: number
  bottom: number
  right: number
  top: number
  width?: number
  height?: number
  x?: number
  y?: number
}

/** Atlas layout returned by `knitAtlas`. */
export interface KnitAtlasResult {
  triangles: KnitAtlasFace[]
  pad: number
}

/** Decoded texture sampler supplied to `bakeKnit`. */
export type ExportTexture = WrinkleMapSample

/** Flattened material parameters for one region in `knit-export.ts`. */
export interface KnitExportRegion extends StockingFoldSettings {
  shader: ShaderId
  kind: number
  color: Color
  opacity: number
  roughness: number
  metalness: number
  stocking: boolean
  stockingFolds: boolean
  builtinWeave: boolean
  weaveNormalMapSet: boolean
  wrinkleMapSet: boolean
  tensionMode: boolean
  wrinkleStrength: number
  tensionNormalBoost: number
  rotation: number
  cos: number
  sin: number
  mapScale: number
  weaveTiling: number
  weaveNormalStrength: number
  weaveContrast: number
  normalStrength: number
  knitVersion: number
  regionBand: boolean
  regionFoot: number
  legOpacity: number
  laceScale: number
  laceDensity: number
  frostBodyCoverage: number
  frostFootCoverage: number
  frostClearAtStretch: number
  frostMatteSmoothness: number
  thinningStretch: number
  detailTiling: number
  detailNormalPower: number
  detailOcclusionPower: number
  emissionTiling: number
  emissionColor: Color
  emissionPower: number
  colorMap: ExportTexture | null
  opacityMap: ExportTexture | null
  normalMap: ExportTexture | null
  roughnessMap: ExportTexture | null
  weaveNormalMap: ExportTexture | null
  footMask: ExportTexture | null
  baseWrinkleMap: ExportTexture | null
  wrinkleMap: ExportTexture | null
  emissionMap: ExportTexture | null
  detailNormal: ExportTexture | null
  detailOcclusion: ExportTexture | null
  [key: string]: unknown
}

/** Bake options passed to `bakeKnit`. */
export interface BakeKnitOptions {
  name: string
  shell: FittedShell
  item?: GarmentItem | null
  resolution?: number
}

// ---------------------------------------------------------------------------------------------
// Fitted garment runtime (`fitted.ts`)

/** Layer entry passed in `fitted.update(..., layers)`. */
export interface FittedLayer {
  top?: number
  bottom?: number
  left?: number
  right?: number
  thickness: number
  shade?: FittedShadeFn
}

/** Options passed to `createFitted`. */
export interface CreateFittedOptions extends GarmentMaterialOptions {
  movingToeCap?: boolean
}

/** Grip contact report returned by `fitted.gripContacts()`. */
export interface FittedGripContact {
  id: number
  center: Vector3
  side: DamageSide
  radius: number
  vector: number[]
  grip: number
}

/** Band slider state tracked during ribbon height dragging. */
export interface FittedSlider {
  origin: Vector3
  axis: Vector3
  height: number
  scale: number
}

/** Runtime controller returned by `createFitted`. */
export interface FittedRuntime {
  group: Group
  update(
    source: FittedFrame,
    next?: GarmentItem,
    seconds?: number,
    diagnostic?: string,
    layers?: readonly FittedLayer[],
  ): void
  pick(hit: FittedRaycastHit | null | undefined): FittedPick | null | undefined
  pull(input: FittedRaycastHit | FittedPick | number, xyz: PointLike): void
  release(cancelled?: boolean): void
  slide(xyz: PointLike, pose?: FittedFrame): number
  pin(input: FittedRaycastHit | FittedPick | number, enabled?: boolean): boolean
  contact(which: DamageSide, anchor: PointLike): number
  tear(input: FittedRaycastHit | FittedPick | number): boolean
  repair(pick: DamageHandleInput | null | undefined): boolean
  reset(): void
  dispose(): void
  pinIndices(): number[]
  tearFields(): DamageRun[]
  contactAtHole(tear: DamageRun, anchor: PointLike): number
  gripContacts(): FittedGripContact[]
  useTest(next: KnitDamageTest | null | undefined): void
  stopInteraction(): void
  isOpen(pick: FittedPick | FittedHandle | null | undefined): boolean
  canRepair(pick: DamageHandleInput | null | undefined): boolean | undefined
  readonly shell: FittedShell | undefined
  readonly repairMesh: Mesh<BufferGeometry, Material[]> | undefined
  readonly test: KnitDamageTest | null | undefined
  contactCurrent(next: DamageBakeOwner | null | undefined): boolean
  readonly suspended: boolean | undefined
  readonly inactiveMarks: number[] | undefined
  readonly cloth: FittedCollision | undefined
  readonly pulling: boolean
  readonly active: boolean
  readonly strain: Float32Array | undefined
  readonly damage: Float32Array | undefined
  readonly positions: Float32Array | undefined
  readonly indices: IndexArray | undefined
  readonly pinCount: number
  readonly tears: number
}

export type {
  BodyFrame,
  BufferAttribute,
  DataTexture,
  FabricPhysics,
  GarmentDamage,
  GarmentMaterial,
  GarmentRegion,
  Texture,
  Topology,
  TypedArray,
}
