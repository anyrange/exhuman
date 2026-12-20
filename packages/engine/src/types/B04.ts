// Batch B04 (posing, dynamics): shapes local to the epic poser and the soft-tissue dynamics.
// Phase 1c merges them into the shared files. Worker programs reach `posing/*` through the DNA
// codecs, so this file imports neither `context.ts` nor a DOM-only name.
import type {Quaternion, Vector3} from 'three'
import type {Topology} from './geometry.ts'
import type {EpicArchive, PoseSkinTable} from './engine.ts'
import type {BodyFrame, EpicFrame, RefinementPatch} from './frame.ts'
import type {EditorState} from './state-link.ts'
import type {DynamicsProfile} from './state.ts'
import type {PoserOptions, SoftBodySnapshot} from './B01.ts'
import type {PlayableClip} from './B12.ts'

// ---------------------------------------------------------------------------------------------
// posing/*

/** The skeleton a pose helper walks: joint names and parent ids (`-1` for a root). */
export interface PoseRig {
  jointNames: string[]
  parents: ArrayLike<number>
}

/** The sparse skin `posing/skin.ts` `skinForShape` reweights: the archive's own influences and its shape-dependent table. */
export type PoseSkinSource = Pick<EpicArchive, 'offsets' | 'jointIds' | 'weights'> & {poseSkin: PoseSkinTable | null}

/**
 * What `posing/index.ts` `createPoser` reads: the epic archive, or a DNA identity spread over it
 * with its own skin (`dna/identity.ts`, `rig/body-fit.ts`). `topology` is rebuilt when absent.
 */
export interface PoseBody extends PoseRig, PoseSkinSource {
  /** Neutral welded surface, metres. */
  anchor: Float32Array
  triangles: Uint32Array
  topology?: Topology
}

/** `loadPoseSkin` options: packaged bytes, or none to read `posing/skin-v1.bin` from the runtime package. */
export interface PoseSkinLoadOptions {
  bytes?: Uint8Array<ArrayBuffer>
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/** One foot target of the seated solve (`motion/sitting.ts`): millimetre offsets by slot, plus the measured floor correction. */
export type SeatedFoot = ArrayLike<number> & {correction?: number}

/** `options.feet` of the seated pose. */
export interface SeatedFeet {
  left?: SeatedFoot
  right?: SeatedFoot
}

/** Options of the poser: the stance options plus the seated feet `motion/sitting.ts` passes to `configure`. */
export interface PoseOptions extends PoserOptions {
  feet?: SeatedFeet
}

/** A built-in pose template (`posing/*.pose.json`, `sitting`): local XYZ degrees by joint. */
export interface PoseTemplate {
  label: string
  shortLabel?: string
  /** The built-in pose the template starts from. */
  base: string
  posture?: Record<string, number[]>
  /** Applied to both `_l` and `_r` joints. */
  bilateral?: Record<string, number[]>
  joints?: Record<string, number[]>
}

/** A template compiled against the rig: channel offset (`9 * joint + 3`) and radians. */
export interface CompiledTemplate {
  base: string
  rotations: [offset: number, xyz: number[]][]
}

/** `[joints, fractions]` of the twist or swing helpers a corrective root drives. */
export type TwistChain = [joints: number[], fractions: number[]]

/** `solver-data.twists` entry of one root joint. */
export interface TwistRule {
  twist?: TwistChain
  swing?: TwistChain
}

/** One RBF solver as the installed table stores it: plain JSON arrays. */
export type SolverTableDriver = [
  joint: number,
  radius: number,
  cut: number,
  normalize: unknown,
  axis: number,
  poses: number[],
  quaternions: number[],
]

/** The installed `posing/solver-data.js` table (`epic/tables.ts`). */
export interface SolverData {
  drivers: SolverTableDriver[]
  twists: Record<string, TwistRule>
  /** Sparse regression entries. */
  count: number
  /** Base64 of the gzipped rows, columns and 16 coefficients per entry. */
  packed: string
}

/** A rotation regression column: joint, control and the X/Y/Z entry ids (`-1` when absent). */
export type RotationColumn = [joint: number, control: number, x: number, y: number, z: number]

/** A driver projected for the kernel: an unwrapped Z angle (axis 2) or a swing quaternion. */
export type DriverProjection = number | Quaternion

/** One compiled RBF driver: writes the control weights of the current joint rotations. */
export type DriverSolver = (q: Quaternion[], weights: Float64Array) => void

/** `[left entry, right entry, sign]` of a mirrored shoulder regression pair. */
export type ShoulderPair = [left: number, right: number, sign: number]

/** The pose arrays the foot lock reads (`createPoser` `result`). */
export interface PosedArrays {
  positions: Float32Array
  joints: Float32Array
  rotations: Float32Array
}

/** Skin weights `translatePose` spreads a joint move with: sparse (epic) or eight per vertex (momentum, no `offsets`). */
export interface TranslationSkin {
  offsets?: ArrayLike<number>
  jointIds: ArrayLike<number>
  weights: ArrayLike<number>
}

/** A posed result `translatePose` moves in place. */
export interface TranslatablePose {
  positions: Float32Array
  /** Epic poses hold `Float32Array`, the momentum solve `Float64Array`. */
  joints: Float32Array | Float64Array
  rotations: ArrayLike<number>
  skin: TranslationSkin
  skinMatrices?: Float64Array | null
}

/** `createBindCleanup(...)(rest, options)`. */
export interface CleanupOptions {
  sectionFolds?: boolean
}

/** `createClearance`: arm abduction against the torso, and the soft-tissue folds of a pose. */
export interface Clearance {
  /** Raises the abduction channels in `angles` until the arms clear the torso; `true` when changed. */
  placeArms(p: Float32Array, joints: Float32Array, angles: Float64Array): boolean
  relief(p: Float32Array, palette: Float64Array, angles: Float64Array): void
}

/** `groupColumns`: the linear rows and the rotation columns of a regression. */
export interface ColumnGroups {
  linearRows: number[]
  rotationColumns: RotationColumn[]
}

/** `createCorrectives`: the pose regression. `d` holds nine channels per joint (T, R, S). */
export interface Correctives {
  /** Euler channels → local quaternions, plus correctives and twist helpers. */
  evaluate(d: Float64Array, q: Quaternion[], globals?: ArrayLike<number>, enabled?: boolean, rig?: PoseRig | null): void
  apply(d: Float64Array, q: Quaternion[], globals?: ArrayLike<number>, enabled?: boolean, rig?: PoseRig | null): void
  /** Control weights of the last solve. */
  weights: Float64Array
}

/** A fold sample of `posing/clearance.ts` (armpit crease). */
export interface ClearanceFold {
  i: number
  crest: number
  side: number
  gap: number
  height: number
  pressure: number
  weight: number
}

/** A weighted vertex of one side (`h`: 0 left, 1 right). */
export interface ClearanceSample {
  i: number
  w: number
  h: number
}

/** A sample of the inner thigh gap. */
export interface ClearanceGap extends ClearanceSample {
  gap: number
}

/** A sample of the hip flexion crease. */
export interface ClearanceFlex extends ClearanceSample {
  crease: number
}

/** The editor members `posing/ik.ts` reads. `model` is the solved frame (the gizmo only exists after the first solve). */
export interface IkContext {
  body: PoseRig
  model: BodyFrame
  s: EditorState
  /** Mirror pose edits to the paired joint (`app/editor.ts`). */
  poseMirror?: boolean
}

/** A joint channel of `posing/ik.ts`: its posed world rotation and a writer of new local angles. */
export interface IkChannel {
  world: Quaternion
  write(angles: EditorState['angles'], motion: Quaternion, parent?: Quaternion): void
}

/** The pose gizmo's view of a drag (`app/pose-gizmo.ts`). */
export interface IkView {
  /** A reference cell keeps its calibrated plane. */
  fixed?: boolean
  mirror?: boolean
  /** Camera position relative to the dragged joint. */
  eye?: Vector3
}

/** Writes new angles for a drag `delta` (metres) on top of `parent`. */
export type IkSolve = (angles: EditorState['angles'], delta: Vector3, parent?: Quaternion) => void

/** A hip drag: writes the angles and root translation of the whole state. */
export type IkStateSolve = (state: EditorState, delta: Vector3) => void

/** One vertebra of a torso drag. */
export interface IkLink {
  joint: IkChannel
  bone: Vector3
  limit: number
}

/** One leg of a hip drag. */
export interface IkLeg {
  solve: IkSolve
  span: Vector3
  length: number
}

// ---------------------------------------------------------------------------------------------
// dynamics/*

/** Contact regions of the dynamics lab and their softness sliders. */
export type DynamicsZone = 'legs' | 'arms' | 'torso' | 'feet' | 'hands'

/** Vertex ids by zone (`createDynamics` `regions`). */
export type DynamicsRegions = Record<DynamicsZone, number[]>

/**
 * `createDynamics` `ids`: joint name → index, plus per-vertex labels: the side (`'l'`/`'r'`), the
 * digit (first part of the dominant joint name) and the zone.
 */
export interface DynamicsIds {
  /** Joints every epic rig has and the step reads by name. */
  pelvis: number
  spine_01: number
  side: string[]
  digit: string[]
  zone: DynamicsZone[]
  [joint: string]: number | string[]
}

/** The profile a step reads (`s.dynamics`); missing or invalid fields fall back to `defaults`. */
export type DynamicsInput = Partial<DynamicsProfile> | null | undefined

/** Softness of a zone: `softness * zone * 1e-4`. */
export type ZoneSoftness = (zone: DynamicsZone) => number

/** The archive fields the dynamics read. */
export type DynamicsBody = Pick<
  EpicArchive,
  'jointNames' | 'parents' | 'anchor' | 'triangles' | 'regions' | 'topology' | 'baseIndex' | 'indices'
>

/** A frame entering the dynamics: a solved or motion frame; `baked` frames are already final. */
export type DynamicsSource = EpicFrame & {baked?: boolean}

/** `segmentFrame`: a segment's start joint, unit axis and length. */
export interface SegmentFrame {
  start: Vector3
  axis: Vector3
  length: number
}

/** `nearestSegment`: the closest segment key and the parameter along it. */
export interface SegmentHit {
  key: string
  t: number
}

/** The joint and surface arrays a contact reads and displaces. */
export interface ContactFrame {
  joints: ArrayLike<number>
  positions: Float32Array
}

/** `handContact` result. */
export interface HandContact {
  count: number
  maxOverlap?: number
}

/** One leg of `createDynamics`, with its sole and toe-pad samples. */
export interface DynamicsLeg {
  s: string
  sign: number
  points: number[]
  /** Five toe pads, big toe first. */
  pads: number[][]
  a: number
  b: number
  c: number
  ball: number
  /** Heel witnesses, chosen once in material coordinates. */
  heel?: number[]
  /** Floor offset of a brushing toe. */
  brushY?: number
  state?: DynamicsLegState
}

/** `frame.dynamics.feet[i]`: the support state of one leg after a step. */
export interface DynamicsLegState {
  padLoad: number[]
  compression: number
  load: number
  axis: Vector3
  lateral: Vector3
  heel: number
  center: Vector3
  slip: number
  contactSamples?: number
}

/** Planted foot of the previous step. */
export interface FootHistory {
  at: Vector3
  load: number
  tissue: number
}

/** The motion history of a dynamics instance (`snapshot` / `restore`). */
export interface DynamicsHistory {
  t: number
  hip: Vector3
  vel: Vector3
  offset: Vector3
  speed: Vector3
  feet: FootHistory[]
  moving?: boolean
}

/** A keyed support correction of the lab (`app/dynamics.ts` `keys`). */
export interface DynamicsKey {
  time: number
  loads: (number | null | undefined)[]
}

/** A pin of an elastic garment edge (`clothing/contact.ts` `createWaistContact`). */
export interface EdgePin {
  x: number
  y: number
  z: number
  /** Body vertex ids of the triangle the pin is bound to. */
  triangle: number[]
  /** 0..1 attachment of the cloth at the pin. */
  touch: number
}

/** An elastic edge between two pins. */
export interface ElasticEdge {
  a: EdgePin
  b: EdgePin
  load: number
}

/** The closest edge sample of a vertex (`bindEdges`). */
export interface EdgeSample {
  x: number
  y: number
  z: number
  distance: number
  edge: ElasticEdge
  t: number
}

/** `bindEdges`: the vertices near a set of elastic edges. */
export interface EdgeBinding {
  points: number[]
  radius: number
  prepare(region: RefinementPatch | null | undefined): void
  touch(i: number): number
  distance(i: number): number
}

/** A pressing garment band (`clothing/contact.ts` `garmentContacts`). Widths in metres. */
export interface GarmentLoad {
  id: string
  side?: string
  /** `null` for elastic edges, which bind to their own vertices. */
  region: 'legs' | 'torso' | null
  /** The cut plane; `null` for elastic edges. */
  plane: {x: number; z: number; level: number} | null
  load: number
  limit: number
  half: number
  bulge: number
  /** Milliseconds to 99% release. */
  recovery: number
  spread: number
  /** Height range a sliding band sweeps. */
  sweep: [low: number, high: number] | null
}

/** A torn opening or a grip of a garment (`clothing/contact.ts` `prepareContacts` `patches`). */
export interface LoadPatch {
  id: string
  /** Grips only: `item/grip`. */
  key?: string
  center: Vector3
  side?: string
  support?: DynamicsZone[]
  region: DynamicsZone
  width?: number
  length?: number
  radius?: number
  limit?: number
  /** Openings: the lift at a rest-space point, 0..1. */
  sample?: (p: Vector3) => number
  /** Grips: the drag direction in posed actor coordinates. */
  vector?: number[]
  grip?: number
  attached?: (p: Vector3) => number
}

/** The part of a grip a released state keeps. */
export type GripSource = Pick<LoadPatch, 'id' | 'region' | 'center' | 'side' | 'support' | 'radius'> &
  Partial<Pick<LoadPatch, 'width' | 'length' | 'sample' | 'attached'>>

/** A grip's spring state. */
export interface GripState {
  value: Vector3
  velocity: Vector3
  source?: GripSource
  held?: boolean
  released?: boolean
}

/** A grip state once its source is known (`states` values). */
export type HeldGrip = GripState & {source: GripSource}

/** `footprint(source)`: the vertices under a patch. */
export interface Footprint {
  points: number[]
  rim: number[]
  origin: Vector3
  width: number | undefined
  length: number | undefined
  side: string | undefined
  region: DynamicsZone
  support: DynamicsZone[] | undefined
}

/** The result a load field reports. */
export interface LoadResult {
  id: string
  side: string | undefined
  peak: number
  rise?: number
  travel?: number
}

/** The tools a load solve receives (`clothing/contact.ts` `prepareContacts` plus the lab controls). */
export interface LoadTools {
  garments?: GarmentLoad[]
  patches?: LoadPatch[]
  activeSources?: Set<string>
  contactAt?: (id: string, side: string, p: Vector3) => number
  /** Milliseconds. */
  contactTime?: number
  elasticEdges?: (id: string) => ElasticEdge[] | null | undefined
  damping?: number
  elasticity?: number
}

/** A lab ring band (`app/dynamics.ts`). Width and depth in millimetres, tilt in degrees. */
export interface BandTool {
  key: string
  t: number
  width: number
  depth: number
  tilt?: number
}

/** A lab probe sphere. Radius and depth in millimetres. */
export interface ProbeTool {
  vertex: number
  radius: number
  depth: number
}

/** The tools of a dynamics step (`app/dynamics.ts` `controls` + `prepareContacts`). */
export interface DynamicsTools extends LoadTools {
  override?: (number | null | undefined)[] | null
  keys?: DynamicsKey[] | null
  ring?: BandTool | null
  probe?: ProbeTool | null
  /** Legacy stocking cuff level, metres. */
  cuff?: number | null
  impulse?: {x: number; y: number; z: number} | null
  pressureMap?: boolean
}

/** What `indentation` reads of a band: the travel cap (metres) and the dimensionless load. */
export interface BandLoad {
  limit: number
  load: number
}

/** The per-band recovery state of `createLoadFields`. */
export interface LoadHistory {
  path: EdgeBinding | undefined
  response: Float32Array
}

/** `createLoadFields`: garment bands, elastic edges and grips as contact fields. */
export interface LoadFields {
  build(tools: LoadTools, softness: ZoneSoftness): ContactField[]
  reset(): void
  retained(): boolean
  recovering(): boolean
}

/** `createLocalLoads`: torn openings and grips. */
export interface LocalLoads {
  build(fields: ContactField[], tools: LoadTools, softness: ZoneSoftness, ms: number): void
  reset(): void
  recovering(): boolean
  retained(): boolean
}

/** A field that displaces the surface and reports pressure (`createPressure` `fields`). */
export interface ContactField {
  points: number[]
  /** Extra vertices that only join the refinement mask. */
  support?: number[]
  /** `false`: broad loads that never subdivide. */
  refine?: boolean
  limit: number
  prepare?: ((region: RefinementPatch | null | undefined) => void) | null
  coordinate?: ((i: number) => number) | null
  response?: Float32Array
  apply(p: Float32Array, k: number, y: number, weight: number, normals: Float32Array): number
  falloff(p: Float32Array, k: number): number
  finish?(): void
  result?: unknown
}

/** A ring band's result: its centre, the displayed loop and the deepest travel. */
export interface BandResult {
  center: Vector3
  loop: Float32Array
  peak: number
}

/** A probe's result. */
export interface ProbeResult {
  center: Vector3
  radius: number
  peak: number
}

/** What a pressure solve reports for the lab overlay. */
export interface PressureReport {
  bands: BandResult[]
  probe?: ProbeResult | undefined
}

/** `createPressure`: the solve, with the load fields' state. */
export interface PressureSolver {
  (frame: EpicFrame, tools: DynamicsTools, softness: ZoneSoftness, pressure: Float32Array): PressureReport
  reset(): void
  recovering(): boolean
  retained(): boolean
}

/** `createPressurePreview`: relative load over the contact patch. */
export interface PressurePreview {
  begin(surface: Float32Array, triangles?: ArrayLike<number>): Float32Array
  display(surface: Float32Array, t: ArrayLike<number>, pressure: Float32Array): void
}

/** `frame.dynamics` after a full step (`createDynamics` `step`). */
export interface DynamicsState {
  loads: number[]
  pressure: Float32Array
  bands: BandResult[]
  probe: ProbeResult | undefined
  touch: HandContact
  feet: DynamicsLegState[]
  shift: Vector3
}

/** The archive fields a refinement patch reads. */
export type PatchBody = Pick<EpicArchive, 'anchor' | 'triangles' | 'baseIndex' | 'indices'>

/** The topology `refreshContactNormals` walks (welded triangles when it is absent). */
export interface NormalsBody {
  topology?: Topology
  triangles: Uint32Array
}

/** The surface a refinement finishes. */
export interface PatchFrame {
  positions: Float32Array
  normals: Float32Array
  refinement?: RefinementPatch | null
}

/** `subdivide`: the refined triangles and the parent pair of each added vertex. */
export interface Subdivision {
  index: Uint32Array
  parents: Uint32Array
}

/** `uvLayout()`: the patch topology over the UV-split render vertices. */
export interface UvLayout {
  index: Uint32Array
  parents: Uint32Array
  weld: Uint32Array
  base: number
}

/** A compressed frame block of a motion cache (`captureFrame`). */
export type FrameBlock = Uint8Array & {rawSize: number; refined: boolean}

/** `openBake(...)`: the decoded cache and its sampler. */
export interface OpenedBake {
  fps: number
  frames: number
  /** Seconds. */
  length: number
  sample(time: number): EpicFrame
}

/** The clip a bake plays (`motion/routines.ts` clips), with its source frame count. */
export type BakeClip = PlayableClip & {frames: number}

/** `bakeMotion` options. Times in seconds. */
export interface BakeOptions {
  start?: number
  end?: number
  fps?: number
  settings?: DynamicsInput
  tools?: DynamicsTools
  progress?: (done: number, total: number) => unknown
}

/** `solveContacts`: the contact history of a clip, one entry per source frame. */
export interface ContactTrack {
  fps: number
  before: ContactCheckpoint[]
  samples: ContactSample[]
}

/** `solveContacts` `before[i]`. */
export interface ContactCheckpoint {
  contact: DynamicsHistory | null
  cages: SoftBodySnapshot | undefined
}

/** `solveContacts` `samples[i]`. */
export interface ContactSample {
  loads: number[]
  pads: number[][]
  touch: number
}

/** One side of `motionToeInputs` / `airToePose`: rest profile and toe angles. */
export type AirToePose = Record<string, Record<string, number>>
