// Batch B22 (clothing: patterns, couture, tailored): sewing patterns and their meshes, the
// pattern arrangement on the body, pressed pleats and the seated lap, the wrap inertia field,
// the tailored lattice binding, the pull contour overlay, the couture cut and runtime, and
// the tailored runtime.
// Types only. Nothing here names a DOM-only type or imports types/context.ts or types/stage.ts.
import type {
  BufferAttribute,
  BufferGeometry,
  Camera,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
  Vector4,
} from 'three'
import type {Tape} from './B01.ts'
import type {GarmentUniforms} from './B20.ts'
import type {GarmentItem, GarmentRegion} from './state.ts'
import type {PoseBody} from './B04.ts'
import type {RestShape} from './frame.ts'
import type {SparseSkin, TypedArray} from './geometry.ts'

// ---------------------------------------------------------------------------------------------
// Sewing pattern (`pattern.ts`, `pleated-skirt.ts`). Millimetres, +y down. Type aliases (not
// interfaces) so a pattern stays assignable to `GarmentItem['pattern']`.

/** Elastic setting owned by a pattern point's outgoing edge. */
export type PatternElastic = {enabled: boolean; ratio: number; strength: number}

/** A pattern point; `cx`/`cy` is the quadratic control of its outgoing edge. */
export type PatternPoint = {
  x: number
  y: number
  cx?: number
  cy?: number
  pin?: boolean
  elastic?: PatternElastic
}

/** A planar coordinate in the drafting plane. */
export type PlanePoint = {x: number; y: number}

export type PatternPanel = {
  id: string
  name: string
  placement: string
  grain: number
  points: PatternPoint[]
  offsetX?: number
  offsetY?: number
  offsetZ?: number
  rotation?: number
  layout?: PlanePoint
}

/** A parametric span of one panel edge. */
export type SeamSpan = {panel: string; edge: number; start?: number; end?: number}

export type PatternSeam = {a: SeamSpan; b: SeamSpan; strength?: number; tear?: number}

export type PatternPin = {panel: string; x: number; y: number}

export type PatternPleats = {count: number; depth: number; press: number; stitch: number; hem: number}

export type Pattern = {
  kind: string
  panels: PatternPanel[]
  seams: PatternSeam[]
  pins: PatternPin[]
  spacing: number
  block?: string
  pleats?: PatternPleats
}

/** A cut request for `cutPanel`: a point on an edge. */
export interface EdgeCut {
  edge: number
  t: number
}

// ---------------------------------------------------------------------------------------------
// Pattern meshes (`pattern-mesh.ts`, `pattern-pleats.ts`, `pattern-fit.ts`, `seated-pleats.ts`)

/** Body slice read while arranging and anchoring a pattern. */
export interface PatternBody {
  anchor?: Float32Array
  regions?: Record<string, ArrayLike<number> | undefined>
  jointNames?: string[]
  triangles?: Uint32Array
}

/** Frame slice read while arranging and anchoring a pattern. */
export interface PatternFrame {
  positions?: Float32Array
  joints?: Float32Array
  rotations?: Float32Array
  restPositions?: Float32Array
  stature?: number
  samples?: {readonly [index: number]: Tape | undefined}
  values?: {readonly [index: number]: number}
  seated?: boolean
}

/** Item slice read by `arrangement` and `pleatedMesh`. */
export interface PatternItem {
  regions?: {whole?: {fit?: Record<string, number | boolean | undefined>}}
}

/** Options of `meshPattern`, `arrangement` and `pleatedMesh`. */
export interface PatternMeshOptions {
  body?: PatternBody
  frame?: PatternFrame
  item?: PatternItem
  layer?: number
}

/** One placed point: scene position and rest (u, v) in metres. */
export interface PlacedPoint {
  x: number
  y: number
  z: number
  u: number
  v: number
}

/** A point of a horizontal body section. */
export interface SectionPoint {
  x: number
  z: number
}

export interface Section {
  x: number
  z: number
  arc: SectionPoint[][]
}

export interface SectionSample extends SectionPoint {
  cx: number
  cz: number
}

export interface BodySections {
  at(y: number, u: number, side: number): SectionSample
  high: number
}

/** The nearest-triangle query of `clothing/cloth-contact.ts` `bodyColliders(...)[0].tree`. */
export interface ColliderTree {
  closest(x: number, y: number, z: number, max: number, filter: null): boolean
  nx: number
  ny: number
  nz: number
  dx: number
  dy: number
  dz: number
  face: number
  u: number
  v: number
}

/** A pin bound to a skin triangle with its offset in triangle axes. */
export interface PatternAnchor {
  id: number
  a: number
  b: number
  c: number
  w: number[]
  d: number[]
}

/** Seam particle pair with its seam settings. */
export type PatternJoin = [number, number, {strength: number; tear: number | undefined}]

export type ElasticLink = [number, number, PatternElastic]

export interface PatternGroup {
  id: string
  start: number
  count: number
  grain?: number
}

/** The seated lap state `seatPleats` stores on a pleated mesh. */
export interface PleatLap {
  bones: number[][]
  hip: Vector3
  lean: number
  neutral: Float32Array
  reference: number[]
  size: number
  span: number
}

/** The simulated surface of a pattern (`meshPattern`). Pleated skirts add the pleat fields. */
export interface PatternMesh {
  positions: Float32Array
  rest2d: Float32Array
  rest: Float32Array
  uv: Float32Array
  indices: Uint32Array
  seams: PatternJoin[]
  pins: number[]
  pinnedElastic: Set<PatternElastic>
  elastic: ElasticLink[]
  panelIds: Uint16Array
  groups: PatternGroup[]
  anchors?: PatternAnchor[]
  pleats?: PatternPleats
  rowWidth?: number
  grain?: Float32Array
  creases?: number[][]
  lap?: PleatLap
  bindPelvis?: Matrix4 | undefined
}

/** Arguments of `seatPleats`. */
export interface SeatPleatsOptions {
  width: number
  rows: number
  waist: number
  at: BodySections['at']
  size: number
  depth: number
  heights: number[]
  panels: PatternPanel[]
}

/** The skin binding read by `seatPleats` and `pelvisBasis`. */
export interface LapBody {
  jointNames: string[]
}

// ---------------------------------------------------------------------------------------------
// Pleat physics (`pleat-physics.ts`), contact panels (`pullover-contact.ts`)

/** The pleat fields of a pattern surface read by the NeDO pleat setup. */
export interface PleatSource {
  pleats: PatternPleats
  creases: number[][]
  rest2d: Float32Array
  positions: Float32Array
  lap?: {neutral: Float32Array}
}

export interface PleatCoverageSource {
  pleats?: PatternPleats
  uv: Float32Array
  rowWidth?: number
}

/** A group of an index buffer, as `BufferGeometry.groups` plus the region name. */
export interface NamedGroup {
  name: string
  start: number
  count: number
}

export interface ContactPanels {
  indices: number[]
  sample(source: ArrayLike<number>): Float32Array
}

// ---------------------------------------------------------------------------------------------
// Wrap inertia (`wrap-inertia.ts`)

export interface WrapSettings {
  mobility(y: number, facing: number): number
}

export interface WrapSheet {
  start: number
  end: number
  wrap: WrapSettings
}

export interface WrapPhysical {
  warp: number
  weft: number
  shear: number
  damping: number
  bend: number
  weight: number
}

export interface WrapDrag {
  i: number
  t: ArrayLike<number>
}

export interface WrapStepOptions {
  pins?: Map<number, ArrayLike<number>>
  drag?: WrapDrag | null
}

export interface WrapInertia {
  step(out: Float32Array, physical: WrapPhysical, dt: number, scale: number, options?: WrapStepOptions): void
  owns(i: number): boolean
  reset(): void
  active(): boolean
}

// ---------------------------------------------------------------------------------------------
// Tailored lattice binding (`tailored-bind.ts`)

export interface BindBody {
  triangles: Uint32Array
}

export interface BindReference {
  positions: ArrayLike<number>
  rotations: ArrayLike<number>
  skin: {offsets: ArrayLike<number>; jointIds: ArrayLike<number>; weights: ArrayLike<number>}
}

export interface BindFrame {
  positions: ArrayLike<number>
  rotations: ArrayLike<number>
}

export interface LatticeCell {
  a: number
  b: number
  c: number
  u: number
  v: number
  w: number
  joint: number
  offset: Vector3
}

export interface SurfaceDelta {
  delta: ArrayLike<number>
  scale: number
}

/** `bind`'s follower: poses the cut, plus the surface and drape variants. */
export interface LatticeFollow {
  (frame: BindFrame, out: Float32Array): void
  surface(input: SurfaceDelta, out: Float32Array): void
  drape(frame: BindFrame, out: Float32Array, delta: ArrayLike<number>, rotations: ArrayLike<number>): void
}

/** Quaternion slots of the lattice joints (sparse). */
export type JointRotations = Quaternion[]

/** The stitch marks of one panel edge while `meshPattern` samples the seams (`t` in 1e-7 steps → particle id, -1 until placed). */
export interface EdgeMarks {
  panel: PatternPanel
  edge: number
  marks: Map<number, number>
  spans: number[][]
}

/** One seam stitch on an edge. */
export interface SpanMark {
  edge: EdgeMarks
  t: number
}

// ---------------------------------------------------------------------------------------------
// Pull contour (`pull-contour.ts`)

/** Shell slice read by the pull contour (`FittedShell` in types/B21.ts satisfies it). */
export interface PullShell {
  restFaces: ArrayLike<number>
  baseVertex: ArrayLike<number>
  count: number
  attrs: {position: Float32Array; lift: Float32Array}
  geometry: {index: {array: ArrayLike<number>} | null}
}

/** A pull or pin handle as the contour reads it. */
export interface PullHandle {
  lift: number
  grip?: {ids?: number[]; weights: ArrayLike<number>} | null
}

export interface PullVertex {
  k: number
  x: number
  y: number
  z: number
  degree: number
  first: PullSegment | null
  second: PullSegment | null
}

export interface PullFace {
  k: number
  a: PullVertex
  b: PullVertex
  c: PullVertex
  inv: number
  front: boolean
  removed: boolean
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface PullEdge {
  a: PullVertex
  b: PullVertex
  face: PullFace
  other: PullFace | null
}

/** A silhouette segment; `a` is cleared when `simplify` merges it into its neighbour. */
export interface PullSegment {
  a: PullVertex | null
  b: PullVertex
}

export interface PullPatch {
  vertices: PullVertex[]
  edges: PullEdge[]
  faces: PullFace[]
}

/** The render camera as the contour reads it (perspective or orthographic). */
export type PullCamera = Camera & {near: number; isOrthographicCamera?: boolean}

/** Per-mesh contour state kept while a pull is active. */
export interface PullState {
  shell: PullShell
  before: Object3D['onBeforeRender']
  slots: (GarmentUniforms | undefined)[]
  grid: PullFace[][]
  segments: PullSegment[]
  packed: Float32Array
  current: Vector4
  viewport: Vector4
  rect: Vector4
  view: Matrix4
  modelView: Matrix4
  projection: Matrix4
  clip: Matrix4
  active: Uint8Array
  next: Uint8Array
  patch?: PullPatch
  fade?: number
  dirty?: boolean
  camera?: Camera
  minX?: number
  minY?: number
  sx?: number
  sy?: number
}

// ---------------------------------------------------------------------------------------------
// Couture (`couture-cut.ts`, `couture.ts`)

/** A point of the couture cut, in millimetres in the upright fitting frame. */
export type CouturePoint = [number, number, number]

/**
 * How a cut vertex follows the body: a named rigid frame (`'torso'`, `'head'`, `'arm_l'`, …) or,
 * for skin-bound tunic vertices, `[i, j, t, allowance]` (an edge of the skin and a normal offset).
 */
export type CoutureMode = string | [number, number, number, number]

/** A simulated sheet of the couture cut (one physical grid over a range of vertices). */
export interface CoutureSheet {
  region: string
  cols: number
  rows: number
  closed: boolean
  start: number
  end?: number
  w?: number
  h?: number
  outward?: number[]
  suspended?: boolean
  wrap?: {mobility(y: number, facing: number): number; slope: number; under: string[]}
  dye?: Float32Array
  brocade?: Float32Array
  underturn?: Float32Array
}

/** A round thread: `sides` vertices per ring from `first`. */
export interface CoutureCord {
  first: number
  sides: number
  radius: number
}

/** Body slice read by the couture cut and runtime. */
export interface CoutureBody {
  triangles: Uint32Array
  jointNames: string[]
}

/** The fitting reference the couture is cut on. */
export interface CoutureRef {
  restPositions: Float32Array
  restJoints: Float32Array
  restRotations: Float32Array
}

/** `clothing/shawl.ts` `drapeShawl`: the draped shawl in course coordinates (`t` along, `v` across). */
export interface ShawlDrape {
  sample(t: number, v: number): CouturePoint
  shade(t: number, v: number): number
  faceDye(t: number, v: number): number
  brocade(t: number, v: number): number
  end: number
}

/** `cutCouture`: the fine mesh, its rigid or skin bindings, the simulated sheets and the cords. */
export interface CoutureCut {
  positions: Float32Array
  uv: Float32Array
  indices: Uint32Array
  regions: string[]
  groups: NamedGroup[]
  bindings: CoutureMode[]
  sheets: CoutureSheet[]
  cords: CoutureCord[]
  occlusion: Float32Array
}

/** The posed frame the couture follows. */
export interface CoutureFrame {
  positions: Float32Array
  normals: Float32Array
  joints: Float32Array
  rotations: Float32Array
  garmentPressure?: {id: string; side: string; peak: number}[]
}

/** `poseCache`: reuses the bound targets while the pose and the waist load are unchanged. */
export interface PoseCache {
  restore(frame: CoutureFrame, load: number, half: number): boolean
  store(frame: CoutureFrame, load: number, half: number): void
}

/** A rigid follow frame: rest joint position and inverse rest rotation, current pose. */
export interface CoutureAnchor {
  j: number
  base: Vector3
  inv: Quaternion
  p: Vector3
  q: Quaternion
}

export interface CoutureArm {
  start: Vector3
  end: Vector3
  front: Vector3
  side: Vector3
}

/** The raised-arm lift of the wrapped mantle, in the chest frame. */
export interface CoutureLift {
  axis: Vector3
  pivot: Vector3
  radius: number
  load: number
  extent: number
  normal: Vector3
  acrossArm: Vector3
}

/** The collision surface the couture publishes to the layers below (`fitted.cloth`-like). */
export interface CoutureCloth {
  indices: Uint32Array
  outward: boolean
  positions?: Float32Array
  thickness?: number
}

export interface CoutureDrag {
  i: number
  t: ArrayLike<number>
}

/** `clothing/cloth-sheet.ts` `clothSheet`: one sheet's solver step plus optional controls. */
export interface ClothSheetSolve {
  (
    out: Float32Array,
    physical: GarmentRegion['physical'],
    dt: number,
    tree: ColliderTree,
    scale: number,
    chest: CoutureAnchor,
    options: {layers: unknown[]; drag: CoutureDrag | null | undefined; pins: Map<number, Float32Array>},
  ): void
  owns?(i: number): boolean
  active?(): boolean
  reset?(): void
}

/** `clothing/surface-clearance.ts` `surfaceClearance`. */
export interface SurfaceClearance {
  begin(tree: ColliderTree): void
  project(tree: ColliderTree, positions: Float32Array, i: number, gap: number): void
}

// ---------------------------------------------------------------------------------------------
// Tailored garments (`tailored.ts`)

/** The engine body as the tailored runtime reads it (the skin comes from the model). */
export type TailoredBody = Omit<PoseBody, 'offsets' | 'jointIds' | 'weights' | 'poseSkin'> & {
  dynamicPreview?: boolean
}

/** The posed model (identity or frame) a tailored garment is cut on and follows. */
export interface TailoredModel {
  positions: Float32Array
  joints: Float32Array
  rotations: Float32Array
  restPositions: Float32Array
  rest: RestShape
  skin: SparseSkin
  stature?: number
  samples?: {readonly [index: number]: Tape | undefined}
  refinement?: unknown
  pose?: unknown
}

/** The drag preview sample `garmentPreview` and `previewSurface` receive. */
export interface PreviewSurfaceInput {
  pose?: unknown
  delta: ArrayLike<number>
  scale: number
}

/** A fitted shell's pose preview, as `garmentPreview` reads it. */
export interface PreviewShell {
  collision: unknown
  posePreview(
    collision: unknown,
  ):
    | ((pose: {positions: ArrayLike<number>}, out: Float32Array, shade: Float32Array | null | undefined) => void)
    | undefined
}

/** `cutPanels` and the night designs' prepared cuts. */
export interface TailoredCut {
  positions: Float32Array
  uv: Float32Array
  indices: TypedArray
  groups: NamedGroup[]
  regions: ArrayLike<unknown>
  occlusion?: Float32Array
}

/** A prepared fit handed over by the wardrobe for the first build. */
export interface PreparedFit {
  ref?: TailoredModel
  cut?: TailoredCut
  contacts?: Float32Array | null
  base?: Float32Array
}

/** A contact surface published to the pullover layer above. */
export interface ContactSurface {
  positions: number[]
  indices: number[]
}

/** The collision surface a tailored garment publishes to the layers below. */
export interface TailoredCloth {
  positions: Float32Array
  indices: ArrayLike<number>
  thickness: number
  contactKey?: unknown[]
  contactSurface?: () => ContactSurface
}

/** A lower layer as `update` reads it. */
export interface TailoredLayer {
  contactKey?: unknown
  contactSurface?: () => ContactSurface
}

export interface TailoredOptions {
  refresh?: (force?: boolean) => void
  identity?: () => TailoredModel
  prepared?:
    | ((body: TailoredBody, model: TailoredModel, frame: TailoredModel, item: GarmentItem) => PreparedFit | undefined)
    | null
}

/** A saved drape bake (`item.drape`, clothing/drape.ts normalizeDrape). */
export interface DrapeRecord {
  key: string
  offsets: ArrayLike<number>
  rotations: ArrayLike<number>
}

export interface TailoredDrag {
  index: number
  target: ArrayLike<number>
}

/** The stretch worker reply (`stretch-worker.ts`). */
export interface StretchReply {
  positions: Float32Array
  uv: ArrayLike<number>
  occlusion: ArrayLike<number>
  base: Float32Array
  contacts: Float32Array
}

/** A tailored garment mesh: plain (non-interleaved) attributes, one garment material per group. */
export type TailoredMesh = Mesh<BufferGeometry<Record<string, BufferAttribute>>, MeshStandardMaterial[]>

/** The night design hooks a tailored garment calls (clothing/night.ts `nightDesigns`). */
export interface TailoredNightDesign {
  preparePreview?(mesh: TailoredMesh): void
  pose?(
    cut: TailoredCut,
    ref: TailoredModel,
    frame: TailoredModel,
    body: TailoredBody,
    base: Float32Array,
    item: GarmentItem,
  ): void
  clearance?: number
}
