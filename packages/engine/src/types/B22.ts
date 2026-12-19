// Batch B22 (clothing: patterns, couture, tailored): sewing patterns and their meshes, the
// pattern arrangement on the body, pressed pleats and the seated lap, the wrap inertia field,
// the tailored lattice binding, the pull contour overlay, the couture cut and runtime, and
// the tailored runtime.
// Types only. Nothing here names a DOM-only type or imports types/context.ts or types/stage.ts.
import type {Matrix4, Quaternion, Vector3} from 'three'
import type {Tape} from './B01.ts'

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
