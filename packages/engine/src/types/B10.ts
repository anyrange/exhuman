// Batch B10 (extremities: feet, toes, sculpt): the foot rig and its toe contacts, the foot skin
// detail, toe plates and their refinement, the digit sculpt and the lift and relax tools.
// Types only. Nothing here names a DOM-only type or imports types/context.ts.
import type {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  Group,
  InterleavedBufferAttribute,
  Material,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  Vector3,
} from 'three'
import type {EpicPoseOut} from './B01.ts'
import type {EpicArchive} from './engine.ts'
import type {EpicFrame} from './frame.ts'
import type {Topology} from './geometry.ts'
import type {Look} from './state.ts'
import type {
  BedSupport,
  DetailSides,
  DetailValues,
  DigitControlValues,
  DigitPlateFrame,
  DigitValues,
  NailedBody,
  NailLook,
  PlateSync,
  SeatBody,
  VeinKnot,
  WristPose,
} from './B09.ts'

// ---------------------------------------------------------------------------------------------
// Toe enamel (`toe-enamel.ts`) and veins (`foot-veins.ts`)

/** The shared plate textures (`enamelMaps()`); metalness reuses the roughness texture. */
export interface EnamelMaps {
  normalMap: DataTexture
  roughnessMap: DataTexture
  metalnessMap: DataTexture
}

/** One dorsal foot vein path: visibility at the four arch layouts, its knots, and the fine layer flag. */
export interface FootVeinPath {
  visibility: number[]
  points: VeinKnot[]
  fine: boolean
}

/** `createFootContact(...).apply` loads: per-foot amount 0..1 and the floor height. */
export interface FootLoad {
  floor?: number
  load?: number
  left?: number
  right?: number
}

/** `createToeOcclusion(...)`: writes the contact shade (0..1) of each active vertex into `target`. */
export type ToeOcclusion = (positions: ArrayLike<number>, normals: ArrayLike<number>, target: Float32Array) => void

// ---------------------------------------------------------------------------------------------
// Foot skin detail (`foot-detail.ts`)

/** A row of the foot detail table: id, label, default, min, max and unit. */
export type FootDetailRow = [id: string, label: string, value: number, min?: number, max?: number, unit?: string]

/** One weighted vertex of a tendon end patch. */
export interface TendonSample {
  i: number
  weight: number
}

/** A long extensor tendon of one foot: its two end patches, rest span and current drive. */
export interface FootTendon {
  near: TendonSample[]
  far: TendonSample[]
  drive: number
  samples?: TendonSample[]
  rest?: number
}

/** The skin terms of one foot vertex (`profile`). Only `warmth` is set for a nail bed. */
export interface FootProfile {
  relief: number
  outer: number
  tendon: number
  warmth: number
  mask: number
  dorsal: number
  routes: {tendon: FootTendon; weight: number}[]
  toneMask?: number
  lightness?: number
}

/** Per-toe tone of one vertex (`digitTones`). */
export interface ToeTone {
  lift: number
  flush: number
  pad: number
}

/** A displaced foot vertex. */
export interface FootPoint extends FootProfile {
  d: DetailValues
  i: number
  j: number
  vessel: number
  load: number
  links: {j: number; length: number}[]
  shift: number
  toneMask: number
  lightness: number
  rim?: number
}

/** A toe nail bed vertex the detail tints when raised plates hide the painted nail. */
export interface FootBed {
  k: number
  side: 'left' | 'right'
  d: DetailValues
  mask: number
  tone: ToeTone | undefined
  skin: number
}

/** `createFootDetail` options (`studio/figure.ts`). */
export interface FootDetailOptions {
  body: NailedBody
  mesh: {geometry: BufferGeometry}
  rest?: ArrayLike<number>
  settings?: unknown
}

/** `createFootDetail(...).update` input. */
export interface FootDetailUpdate {
  positions: Float32Array
  pressure?: ArrayLike<number> | null
  time?: number
  covered?: boolean
  digits?: DigitValues | null
}

// ---------------------------------------------------------------------------------------------
// Foot rig (`foot-rig.ts`), toe surface contact (`toe-contact.ts`) and folds (`folds.ts`)

/** A point or direction with x, y and z. */
export interface XYZ {
  x: number
  y: number
  z: number
}

/** The body the fold finisher and the foot rig read; `topology` and `nailMask` are built when absent. */
export type FoldBody = NailedBody & {topology?: Topology}

/** The posed frame the finisher edits; the foot rig adds the plantar pressure of a loaded pose. */
export type FootPoseOut = EpicPoseOut & {footPressure?: Float32Array}

/** `finish(out, values, options)` and the foot rig options: the sculpted rest and the floor clamp. */
export interface FoldOptions {
  rest?: WristPose
  ground?: boolean
}

/** A plantar flexor sample of one toe ray. */
export interface RayFold {
  k: number
  flexor: number
}

/** A surface sample of one toe ray; `webLimit` reads only `k` and `rayWeight`. */
export interface RayWeight {
  k: number
  rayWeight: number
}

/** A surface vertex of one toe ray with its hinge weights. */
export interface RaySurface extends RayWeight {
  dip: number
  crease: number
  shaftWeight: number
}

/** A side wall vertex of one toe ray: web fill weight, contact mobility and free space. */
export interface RayWall {
  k: number
  weight: number
  mobility: number
  space: number
}

/** One toe ray of a foot (`prepare`): its joints, rest frame and the vertex bands it moves. */
export interface FootRay {
  id: string
  d: number
  tip: number
  base: number
  inv: Quaternion
  fold: RayFold[]
  origin: Vector3
  length: number
  surface: RaySurface[]
  walls: RayWall[][]
  edges: number[][]
  shaft: number[][]
}

/** A sole vertex and its arch, fan, ball fold and instep weights. */
export interface SoleSample {
  k: number
  arch: number
  fan: number
  ballFold: number
  instep: number
}

/** `webLimit(ray)`: the furthest a curled fifth toe may gather along `across`. */
export type WebLimit = (p: ArrayLike<number>, across: XYZ, travel: number) => number

/** `createToeSurfaceContact(...)`: resolves contact between adjacent toe surfaces in place. */
export type ToeSurfaceContact = (positions: Float32Array, amount: number, ground: boolean) => void

/** One foot of the rig; the contact fields are set once toe compliance is first used. */
export interface FootLeg {
  side: 'left' | 'right'
  sign: number
  foot: number
  ball: number
  rays: FootRay[]
  sole: SoleSample[]
  baseline: Quaternion
  compliance?: number
  convergence?: number
  contact?: ToeSurfaceContact
  guard?: WebLimit
  shaftGuard?: WebLimit
}

/** The refittable triangle tree of `clothing/cloth-contact.ts` `layerTree`, as the toe contact reads it. */
export interface ContactTree {
  refit(): void
  closest(x: number, y: number, z: number, max: number): boolean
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

/** A welded wall vertex of the toe contact; `links` is a set while binding, then an array. */
export interface ContactPoint {
  k: number
  d: number
  mobility: number
  links: Set<number> | number[]
  w: number
  area: number
  depth: number
  pressure: number
  share: number
}

/** The wall triangles of one toe ray in the toe contact. */
export interface ContactPatch {
  sides: number[][]
  indices: number[]
  positions?: Float32Array
  tree?: ContactTree | null
}

/** A fold patch of one hinge (`createFolds`): vertex offset, weight and outer edge weight. */
export interface FoldPatch {
  id: string
  level: number
  hand: boolean
  patch: [k: number, weight: number, edge: number][]
}

// ---------------------------------------------------------------------------------------------
// Leg lift (`lift.ts`) and toe relax (`relax.ts`)

/** The archive fields the leg lift reads. */
export type LiftBody = Pick<EpicArchive, 'jointNames' | 'parents' | 'anchor' | 'triangles'>

/** The editor frame a leg lift copies its scratch buffers from. */
export type LiftModel = Pick<EpicFrame, 'positions' | 'joints' | 'rotations' | 'normals' | 'skin'>

/** The posed buffers a lift or relax reads from its source frame. */
export type LiftSource = Pick<EpicFrame, 'positions' | 'joints' | 'rotations'>

/** One leg of the lift: its joints, the segment of each joint and the weighted vertex samples. */
export interface LiftLeg {
  thigh: number
  calf: number
  foot: number
  ball: number
  part: Uint8Array
  /** Four floats per vertex: offset, then the thigh, calf and foot weights. */
  samples: Float32Array
}

/** A rigid segment transform of the lift. */
export interface LiftTransform {
  matrix: Matrix4
  turn: Quaternion
}

/** The archive fields the toe relax reads. */
export type RelaxBody = Pick<EpicArchive, 'jointNames' | 'triangles'>

/** The fitted frame the toe relax binds to. */
export type RelaxModel = Pick<
  EpicFrame,
  'skin' | 'restPositions' | 'restJoints' | 'restRotations' | 'positions' | 'rotations' | 'joints'
>

/** The frame a toe relax bends: its posed buffers and the digit settings. */
export type RelaxSource = LiftSource & Pick<EpicFrame, 'digits'>

/** A vertex moved by one toe ray; `pad` is set once the ray is measured. */
export interface RelaxVertex {
  k: number
  sum: number
  weight: number
  ip: number
  dip: number
  pad: number
}

/** One toe ray of the relax: its joints, bind rotations, vertices and distal pivot. */
export interface RelaxRay {
  name: string
  d: number
  base: number
  tip: number
  ball: number
  sign: number
  vertices: RelaxVertex[]
  baseBind: Quaternion
  tipBind: Quaternion
  pivot?: Vector3
}

/** The scratch buffers of one relaxed foot. */
export interface RelaxOut {
  positions: Float32Array
  rotations: Float32Array
  joints: Float32Array
  normals: Float32Array
  skinMatrices: null
  localTRS: null
}

// ---------------------------------------------------------------------------------------------
// Digit sculpt (`sculpt.ts`, `toe-sections.ts`)

/** A measured cross-section of a toe: centre and half-widths across and up. */
export interface ToeSlice {
  x: number
  y: number
  rx: number
  ry: number
}

/** A sample of a digit domain: its offset and per-digit weights. */
export interface DomainPoint {
  k: number
  parts: [d: number, weight: number][]
}

/** A surface sample of a digit domain; `crease` is the ball-to-toe fold weight (feet only). */
export interface DomainVertex extends DomainPoint {
  crease: number
}

/** A vertex at the base of the little toe that follows its neighbours across the plantar fold. */
export interface DomainWeb {
  i: number
  weight: number
  ridge: number
  ids: Uint32Array
  weights: Float32Array
}

/** The hand or foot of one side, as the digit sculpt moves it. */
export interface DigitDomain {
  hand: boolean
  sign: number
  names: string[]
  bone: (key: string) => number
  root: number
  vertices: DomainVertex[]
  joints: DomainPoint[]
  pieces: number[][]
  web: DomainWeb[]
  controls: string[]
}

/** The rest buffers the digit sculpt reads and replaces. */
export interface SculptRest {
  positions: Float32Array
  joints: Float32Array
  rotations: Float32Array
}

/** The palm or foot warp of the digit sculpt; only the hand has a long `axis`. */
export interface DigitWarp {
  across: Vector3
  axis?: Vector3
  apply(p: Vector3, delta: Vector3, mesh: boolean): void
}

// ---------------------------------------------------------------------------------------------
// Toe tip refinement (`toe-refinement.ts`)

/** The archive fields the toe tip refinement reads; `engine` gates it to the epic body. */
export type ToeRefineBody = SeatBody & {engine: string}

/** The look fields that switch the toe tip refinement off (wireframe, stockings, closed shoes). */
export type ToeLook = Pick<Look, 'shade' | 'clothing' | 'stockings'> & {
  footDetail?: DetailSides | null
  fittedStockings?: unknown
  closedFootwear?: unknown
}

/** The posed frame the toe tip refinement smooths; a dynamics `refinement` wins. */
export type ToeRefineFrame = Pick<EpicFrame, 'positions' | 'normals' | 'refinement'>

/** A toe or ball collider of the refinement; `tree` is built on the first update. */
export interface ToeCollider {
  region: number
  positions: Float32Array
  indices: Uint32Array
  tree: ContactTree
}

// ---------------------------------------------------------------------------------------------
// Raised toe nail plates (`toe-plates.ts`)

/** A body the toe plates register on; the epic engine always carries its nail mask. */
export type ToePlateBody = NailedBody & {nailMask: Float32Array}

/** One toe nail bed (`registration`): its bed and pad vertices and the bed's quadric projection weights. */
export interface ToeBedMap extends BedSupport {
  id: string
  side: 'left' | 'right'
  sign: number
  mask: number[]
  pad: number[]
  /** Coordinate offsets (3 × vertex) of the bed samples. */
  indices: number[]
  /** One row of sample weights per quadric term (6). */
  weights: number[][]
}

/** The Creator skin parameters the toe plates read (`look.creatorSkin.Skin`). */
export interface CreatorToeSkin {
  ToenailTintColor: number[]
  ToenailTintIntensity: number
  ToenailRoughness: number
  ToenailMetallic: number
}

/** `plateShape(...)`: the plate geometry and its painters. */
export interface ToePlateShape {
  geo: BufferGeometry
  paint(look: NailLook, enamel: MeshPhysicalMaterial, load: number): void
  shadow: (amount: number) => void
  conform: ((p: ArrayLike<number>, m: ArrayLike<number>) => void) | undefined
}

/** One built toe plate; `load` is the last pad pressure it was painted with. */
export interface ToePlateEntry extends Omit<ToePlateShape, 'geo'> {
  plate: Mesh
  map: ToeBedMap
  enamel: MeshPhysicalMaterial
  axes: [Vector3, Vector3, Vector3]
  load?: number
}

/** `createToePlates` options. */
export interface ToePlateOptions {
  body: NailedBody
  mesh: Mesh<BufferGeometry, Material>
  rest: ArrayLike<number>
  look?: NailLook
  digits?: DigitValues
  geometry?: BufferGeometry
  enabled?: boolean
}

/** `createToePlates(...)`, kept per body mesh; `key` is set by `syncToePlates`. */
export interface ToePlates {
  update(positions: ArrayLike<number>): {minYBySide: {left: number; right: number}; minY: number}
  recolor(look: NailLook, pressure?: ArrayLike<number> | null): void
  dispose(): void
  group: Group
  rest: ArrayLike<number>
  key?: string
}

/** `syncToePlates` arguments: the plate frame plus the plantar pressure that tints the beds. */
export type ToePlateSync = Omit<PlateSync, 'm'> & {
  m: DigitPlateFrame & Pick<EpicFrame, 'footPressure' | 'dynamics'>
}

/** A plate vertex attribute read as a bed visibility (`nailContact`). */
export type ToeVisibility = BufferAttribute | InterleavedBufferAttribute | undefined
