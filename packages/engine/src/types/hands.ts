// Hand shapes: the digit controls and presets, the hand chart and its skin detail, the fingernail
// plates and films, the shared nail-bed fit and the digit measurements. Nothing here names a
// DOM-only type or imports `context.ts` or `stage.ts`, because worker programs reach this file.
import type {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InterleavedBufferAttribute,
  Material,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Vector3,
  Vector4,
  WebGLProgramParametersWithUniforms,
} from 'three'
import type {PatchBody, UvLayout} from './posing.ts'
import type {EpicArchive} from './engine.ts'
import type {EpicFrame, RefinementPatch} from './frame.ts'
import type {DetailSides, DetailValues, DigitRestProfile, Digits, Look} from './state.ts'

// ---------------------------------------------------------------------------------------------
// Controls (`extremities/controls.ts`, `nail-controls.ts`)

/** The two editor tabs a digit control lives in. */
export type DigitArea = 'Hands' | 'Feet'

/** Whether a control poses the digits or shapes them (`digitControls[].kind`). */
export type DigitControlKind = 'pose' | 'shape' | 'paint'

/** What `controlsFor` collects: a control kind, or the raised toe or finger plates. */
export type DigitControlSet = DigitControlKind | 'plates' | 'fingerPlates'

/** One entry of `digitControls`. */
export interface DigitControlSpec {
  id: string
  label: string
  area: DigitArea
  group: string
  min: number
  max: number
  step: number
  unit: string
  kind: DigitControlKind
  /** Raised toe plate settings (`addNailControls`). */
  plate?: boolean
  /** Raised fingernail settings (`addNailControls`). */
  fingerPlate?: boolean
}

/** `shape(area, group, id, label, min, max, unit, step)` in `controls.ts`. */
export type ShapeControl = (
  area: DigitArea,
  group: string,
  id: string,
  label: string,
  min: number,
  max: number,
  unit?: string,
  step?: number,
) => void

/** The helpers `controls.ts` passes to `addNailControls`. */
export interface NailControlKit {
  control: (
    area: DigitArea,
    group: string,
    kind: DigitControlKind,
    id: string,
    label: string,
    min: number,
    max: number,
    unit?: string,
    step?: number,
  ) => void
  shape: ShapeControl
  angle: (area: DigitArea, group: string, id: string, label: string, min: number, max: number) => void
  action: (area: DigitArea, group: string, id: string, label: string, min?: number, max?: number) => void
  hands: DigitArea
  feet: DigitArea
  fingers: string[]
  toes: string[]
  labels: string[]
  digitControls: DigitControlSpec[]
}

/**
 * Digit settings as the readers take them: `s.digits`, a preset's `values` (no sides) or `{}`.
 * Shared values by control id, per-side overrides under `left` and `right`.
 */
export type DigitValues = Partial<Digits>

/** Control id → clamped value (`controlsFor`). */
export type DigitControlValues = Record<string, number>

// ---------------------------------------------------------------------------------------------
// Detail fields and portable identities (`hand-detail.ts`, `foot-detail.ts`, `digit-presets.ts`)

/** A row of a detail table before it is expanded: id, label, default, min, max. */
export type DetailRow = [id: string, label: string, value: number, min?: number, max?: number]

/** One hand or foot detail slider (`handFields`, `footFields`). */
export interface DetailField {
  id: string
  label: string
  value: number
  min: number
  max: number
  unit: string
  step: number
}

export type {DetailValues, DetailSides}

/** The defaults of both sides (`sourceHandDetail`, `sourceFootDetail`). */
export type DetailDefaults = Record<'left' | 'right', DetailValues>

/** One side of a portable hand or foot identity (`digitIdentities(...).capture`). */
export interface DigitIdentitySide {
  digits: Record<string, number>
  relax?: DigitRestProfile
  detail: DetailValues | null
}

/** A portable hand or foot identity, version 1. */
export interface DigitIdentity {
  version: 1
  left: DigitIdentitySide
  right: DigitIdentitySide
}

/** The project fields `digitIdentities` reads and writes (`apply`, `same`). */
export interface DigitIdentityState {
  digits: Digits
  look: {handDetail?: DetailSides; footDetail?: DetailSides}
}

/** What `capture` reads: a project, or a preset's digits and detail. */
export interface DigitIdentitySource {
  digits?: DigitValues | null
  look?: {
    handDetail?: Partial<Record<'left' | 'right', Record<string, number | undefined>>>
    footDetail?: Partial<Record<'left' | 'right', Record<string, number | undefined>>>
  }
}

// ---------------------------------------------------------------------------------------------
// The body the extremities read

/** The archive fields the hand chart, nail mask and nail beds read (an epic engine root). */
export type DigitBody = Pick<
  EpicArchive,
  'anchor' | 'jointNames' | 'jointBase' | 'jointRotation' | 'offsets' | 'jointIds' | 'weights' | 'triangles'
>

/** A body with its nail mask (`EpicEngine.nailMask`); tests and older callers may omit it. */
export type NailedBody = DigitBody & {nailMask?: Float32Array}

/** The posed buffers the toe contact reads and moves. */
export interface PosedBuffers {
  positions: Float32Array
  rotations: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Hand chart (`hand-landmarks.ts`)

/** `[x, y, z]` in the hand chart: across (−30 index … +30 little), along (0 wrist … 75 MCP row), height in mm. */
export type ChartPoint = [x: number, y: number, z: number]

/** One finger of `handFrame(...).ray`, in millimetres of the rest surface. */
export interface HandRay {
  base: Vector3
  middle: Vector3
  tip: Vector3
  thumb: boolean
  tangent: Vector3
  top: Vector3
  lateral: Vector3
  axis: Vector3
  pad: Vector3
  /** Chart position of the base joint. */
  x: number
  y: number
}

/** `handFrame(body, side)`. */
export interface HandFrame {
  ray: HandRay[]
  chart: (point: Vector3) => ChartPoint
  wrist: Vector3
  forward: Vector3
  across: Vector3
  up: Vector3
}

/** The finger terms of a hand sample (`fingerProfile`); the thumb adds the pad terms. */
export interface FingerProfile {
  pip: number
  dip: number
  tip: number
  crease: number
  line: number
  ridge: number
  distal: number
  pulp?: number
  thumbEnd?: number
  thumbSide?: number
  padLight?: number
  padColor?: number
  padDensity?: number
}

/** The back-of-hand terms of a hand sample (`backProfile`). */
export interface BackProfile {
  mcp: number
  cap: number
  blanch: number
  peak: number
  shoulder: number
  radial: number
  outerHead: number
  sheen: number
  cleft: number
  webTip: number
  tendon: number
  contour: number
  /** The finger ray (1–4) whose extensor dominates, 0 for none. */
  owner: number
  back: number
  sweep: number
  dorsal: number
}

/** One vertex of the hand chart. */
export interface HandSample extends BackProfile, Partial<FingerProfile> {
  /** Vertex index and its first coordinate index. */
  i: number
  k: number
  x: number
  y: number
  nail: number
  mask: number
  thumb: number
  fold: number
  /** First web wall and rim (`firstWeb(...).sample`). */
  wall?: number
  rim?: number
}

/** A probe of the first web: the nearest vertex to a chart point. */
export interface WebProbe {
  x: number
  y: number
  z: number
  distance: number
  k?: number
}

/** `firstWeb`: the thumb and index probes and the sampler that marks the web wall. */
export interface FirstWeb {
  thumb: WebProbe
  index: WebProbe
  sample(p: HandSample, z: number): void
}

/** `handChart(body, side)`. */
export interface HandChart {
  samples: HandSample[]
  web: FirstWeb | null
}

// ---------------------------------------------------------------------------------------------
// Hand skin detail (`hand-detail.ts`)

/** A shading function that recomputes normals near the lifted vertices (`localNormals`). */
export type LocalShade = (positions: ArrayLike<number>, source: Float32Array, out: Float32Array) => void

/** A displaced vertex of the hand detail. */
export interface HandEntry {
  k: number
  m: number
  light: number
  wall: number
  shift: number
  tendon: number
  owner: number
  driver?: HandDriver
}

/** A pale web fold of the hand detail. */
export interface HandFold {
  m: number
  light: number
  warmth: number
  wall: number
  rim: number
}

/** One extensor tendon span: its end samples, rest length and current drive. */
export interface HandDriver {
  a: HandSample
  b: HandSample
  drive: number
  rest?: number
}

/** `createHandDetail` options (`studio/figure.ts`). */
export interface HandDetailOptions {
  body: NailedBody
  mesh: {geometry: BufferGeometry}
  rest?: ArrayLike<number>
  settings?: unknown
  digits?: DigitValues | null
}

// ---------------------------------------------------------------------------------------------
// Nail beds (`nail-bed.ts`, `nails.ts`)

/** One nail bed row of `beds`: axial start/end, transverse center/radius, crest height at both ends (mm). */
export type BedRow = [start: number, end: number, center: number, radius: number, z0: number, z1: number]

/** The vertex triangle a bed height was read from, as coordinate offsets (`bedHeight(...)(s, t, hit)`). */
export interface BedHit {
  i: number
  j: number
  k: number
}

/** `bedHeight(...)`: the fitted surface height under a bed-local point, −∞ off the surface. */
export type BedHeight = (s: number, t: number, hit?: BedHit) => number

/** A triangle binned by `bedHeight`. */
export interface BedFace {
  a: Vector3
  u: Vector3
  v: Vector3
  det: number
  offset: number
}

/** A digit whose supporting triangles `bedTriangles` collects. */
export interface BedSupport {
  mask: Iterable<number>
  pad?: Iterable<number>
  faces?: number[]
  padFaces?: number[]
}

/** A living-fold anchor (`fitLivingFold`): a bed-local point and the triangle under it. */
export interface FoldAnchor extends BedHit {
  x: number
  y: number
  z: number
  column: number
  last: number
}

/** A rim point of `fitBedRim`: bed-local position, plate height and free-edge fraction. */
export interface RimPoint {
  x: number
  y: number
  h: number
  free: number
}

// ---------------------------------------------------------------------------------------------
// Fingernails (`finger-nail-fit.ts`, `finger-nail-plate.ts`, `finger-nail-film.ts`, `finger-nails.ts`)

/** An orthonormal nail frame (`fingerFrame`). */
export interface NailFrame {
  origin: Vector3
  x: Vector3
  y: Vector3
  z: Vector3
  basis: Matrix4
  radius?: number
  alignment?: Matrix4
}

/** A frame sample: a bed vertex and its affine weights. */
export interface FrameSample {
  k: number
  weights: Vector3
}

/** One fingertip of `fingerBeds(body)`. */
export interface FingerBed extends BedSupport {
  side: 'left' | 'right'
  id: string
  sign: number
  joint: number
  jointName: string
  jointRotation: Float32Array
  bed: BedRow
  indices: number[]
  mask: number[]
  samples: FrameSample[]
}

/** `fingerBedSurface(map, rest)`. */
export interface FingerSurface {
  frame: NailFrame
  /** Bed height (mm) at a point along the fitted growth axis (mm). */
  surface: (a: number, b: number) => number
  local: (a: number, b: number) => [number, number]
  radius: number
  tip: number
}

/** The film uniforms of one hand (`nailFilm`). */
export interface FilmUniforms {
  skinDisc: {value: Vector4}
  palmColor: {value: Color}
  edgeDelta: {value: Vector3}
  nailClarity: {value: number}
  nailBacking: {value: number}
}

// ---------------------------------------------------------------------------------------------
// Seated toe plates (`nail-seat.ts`)

/** One rim segment of a seated plate, in its nail frame (metres). */
export interface RimSegment {
  x: number
  y: number
  z: number
  dx: number
  dy: number
  dz: number
  inv: number
  j: number
}

/** `seatPlate`'s record for a plate geometry. */
export interface SeatProfile {
  amount: number
  size: number
  rim: RimSegment[]
  face: BedHeight | null
  key: symbol
}

/** A vertex of the seated fan and its nearest-rim cache (`offset`). */
export interface SeatVertex {
  i: number
  neighbors: number[]
  normal: Vector3
  strength: number
  key?: symbol
  x?: number
  y?: number
  radius2?: number
  edge?: RimSegment
}

/** The body the nail seats refine: the patch body, its skin and the nail mask. */
export type SeatBody = PatchBody & Pick<EpicArchive, 'jointNames' | 'jointIds' | 'offsets'> & {nailMask: Float32Array}

/** A refinement patch whose UV layout is known (`layer`), with the seated body buffers. */
export type SeatPatch = Omit<RefinementPatch, 'uvLayout'> & {
  uvLayout(): UvLayout
  seated?: {positions: Float32Array; normals: Float32Array}
}

// ---------------------------------------------------------------------------------------------
// Fingernail and toe plate materials (`finger-nails.ts`, `enamel-light.ts`)

/** The look fields the nail plates and their reflections read. */
export type NailLook = Partial<Look>

/** The Creator skin parameters the fingernails read (`look.creatorSkin.Skin`). */
export interface CreatorNailSkin {
  FingernailTintColor: number[]
  FingernailTintIntensity: number
  FingernailRoughness: number
  FingernailMetallic: number
}

/** `nailFilm(...)`: the transmission film of one hand's plates. */
export type NailFilm = ReturnType<typeof import('../extremities/finger-nail-film.ts').nailFilm>

/** A shader hook as the enamel programs call it (`Material.onBeforeCompile` without the renderer). */
export type EnamelProgram = (shader: WebGLProgramParametersWithUniforms) => void

/** A plate whose enamel `enamelLight` drives; a fingernail also has its film program. */
export interface LitPlate {
  enamel: Material
  film?: {compile(shader: WebGLProgramParametersWithUniforms): void} | null
}

/** One built fingernail (`createFingerNails`). */
export interface FingerPlateEntry {
  geo: BufferGeometry
  channels: number[]
  thick: number
  map: FingerBed
  plate: Mesh
  enamel: MeshPhysicalMaterial
  film: NailFilm | null
  frame: NailFrame
}

/** Plate controls by side (`controls(digits)`). */
export type SideControls = Record<string, DigitControlValues>

/** `createFingerNails(...)`, kept per body mesh. */
export interface FingerNails {
  update(positions: ArrayLike<number>, joints?: ArrayLike<number>): void
  recolor(look: NailLook, next?: SideControls): void
  dispose(): void
  changed(next: ArrayLike<number>, rotations?: ArrayLike<number>): boolean
  group: Group
  key: string
}

/** `createFingerNails` options (`syncFingerNails`). */
export interface FingerNailOptions {
  body: NailedBody
  mesh: Mesh<BufferGeometry, Material>
  rest: ArrayLike<number>
  restRotations?: ArrayLike<number>
  look?: NailLook
  digits?: DigitValues
  geometry?: BufferGeometry
}

/** The frame fields the digit plates follow. */
export type DigitPlateFrame = Pick<EpicFrame, 'digits' | 'restPositions' | 'restRotations' | 'positions' | 'joints'>

/** `syncFingerNails` / `syncToePlates` arguments (`studio/figure.ts`). */
export interface PlateSync {
  body: NailedBody & {engine: string}
  mesh: Mesh<BufferGeometry, Material>
  m: DigitPlateFrame
  look: NailLook
  geometry?: BufferGeometry
}

// ---------------------------------------------------------------------------------------------
// Digit sculpt fields (`finger-shape.ts`, used by `sculpt.ts`)

/** One bone line of a digit chain in the rest pose (`sculpt.ts` `lines`). */
export interface DigitLine {
  origin: Vector3
  /** Unit direction of the bone. */
  v: Vector3
  n: Vector3
  length: number
  /** Distance of the bone's origin along the chain. */
  start: number
}

/** A displacement field that adds to `delta` at a rest point, scaled by a skin weight. */
export type DigitField = (point: Vector3, delta: Vector3, weight: number) => void

/** One cross-section of `fingerSections`, measured on the fitted mesh. */
export interface FingerSection {
  z: number
  width: number
  skew: number
  lo: number
  hi: number
  bottom: number
  top: number
  center: number
  radius: number
  mid: number
  height: number
}

// ---------------------------------------------------------------------------------------------
// Wrist relief (`wrist-relief.ts`)

/** A pose the wrist relief reads: the rest shape, or the posed frame it moves. */
export interface WristPose {
  positions: Float32Array
  joints?: ArrayLike<number>
  rotations?: ArrayLike<number>
}

/** One wrist of `createWristRelief`: its joints and the support patches cached per rest. */
export interface WristSite {
  side: 'left' | 'right'
  sign: number
  hand: number
  cmc: number
  mcp: number
  forearm: number
  cache: WeakMap<WristPose, {outer: number[]; thenar: number[]}>
}

// ---------------------------------------------------------------------------------------------
// Toe nail contact (`nail-contact.ts`, used by `toe-plates.ts`)

/** `nailContact` options: a toe's bed, its fitted frame and the plate's rim samples. */
export interface NailContactOptions {
  map: {side: string; mask: number[]; pad: number[]}
  rest: ArrayLike<number>
  origin: Vector3
  x: Vector3
  y: Vector3
  z: Vector3
  /** Plate vertices in the nail frame (metres). */
  vertex: ArrayLike<number>
  /** Rim profile, `[u, t]` per rim vertex. */
  profile: number[][]
  /** First rim vertex. */
  shoulder: number
  visibility: BufferAttribute | InterleavedBufferAttribute | undefined
  definition?: number
  span?: number
}

// ---------------------------------------------------------------------------------------------
// Veins (`hand-veins.ts`; `foot-veins.ts` `veinPath`)

/** A vein knot: chart position, radius and superficial visibility. */
export type VeinKnot = [point: number[], radius: number, visibility: number]

/** One vein route and the layout group that weights it. */
export interface VeinRoute {
  weight: string
  points: VeinKnot[]
}

// ---------------------------------------------------------------------------------------------
// Measurements (`measure.ts`)

/** The rig fields the digit measurements read. */
export type MeasureBody = Pick<EpicArchive, 'jointNames' | 'anchor' | 'offsets' | 'weights' | 'jointIds' | 'topology'>

/** The frame fields the digit measurements read (the neutral rest, or the posed markers). */
export type MeasureFrame = Pick<EpicFrame, 'restJoints' | 'restRotations' | 'restPositions' | 'joints' | 'positions'>

/** A digit of one hand or foot: its joint chain, owned vertices and their edges. */
export interface DigitPart {
  id: string
  chain: number[]
  vertices: number[]
  /** Vertex pairs. */
  edges: number[]
  label: string
}

/** One hand or foot of `rigParts`. */
export interface ExtremityPart {
  hand: boolean
  side: string
  area: DigitArea
  sign: number
  digits: DigitPart[]
  /** Sole vertices of a foot. */
  foot: number[]
  footEdges: number[]
  root: number
  ball: number | null
}

/** A point on a mesh edge: `a + t (b − a)`. */
export interface EdgePoint {
  a: number
  b: number
  t: number
}

/** Where a measurement marker sits: a joint, a vertex or a point on an edge. */
export interface MarkerSample {
  joint?: number
  a?: number
  b?: number
  t?: number
}

/** The extent of a section along one direction, with the edge points that reach it. */
export interface SweepRange {
  min: number
  max: number
  lo?: EdgePoint
  hi?: EdgePoint
}

/** One measurement: millimetres (null when the section is incomplete) and the marker path. */
export interface DigitMetric {
  id: string
  label?: string
  control?: DigitControlSpec | undefined
  mm: number | null
  path: MarkerSample[]
}

/** The measurements of one digit (`readDigit`). */
export interface DigitRow {
  id: string
  label: string
  chain: number[]
  tip: number
  segments: number[]
  metrics: Record<string, DigitMetric>
  pipToShaft?: number | null
}

/** `measureExtremity(...)`. */
export interface ExtremityReport {
  area: string
  side: string
  rows: DigitRow[]
  overall: DigitMetric[]
}
