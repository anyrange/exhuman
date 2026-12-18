// Batch B02 (body, survey, skirt): shapes local to the momentum body rig, the anthropometric
// survey and the pleated skirt. Phase 1c merges them into the shared files.
import type {Color, Vector3} from 'three'
import type {EngineKey, EpicArchive, ProgressCallback} from './engine.ts'
import type {TapeSamples} from './frame.ts'
import type {NumericArray, Vec2, Vec3} from './geometry.ts'
import type {BodySections, JointAngles, ShadeMode} from './state.ts'

// ---------------------------------------------------------------------------------------------
// body/archive.ts, body/rig.ts

/** A list of numbers with the array methods (`some`, `map`): what upstream passes where it calls them. */
export type NumberList = number[] | Float32Array | Float64Array

/** The element classes `body/archive.ts` decodes (`u8`, `i16`, `u16`, `u32`, `f32`). */
export type MomentumArray = Uint8Array | Int16Array | Uint16Array | Uint32Array | Float32Array

/**
 * The decoded momentum archive (`body/archive.ts` `readArchive`). The JSON header gives the names;
 * every other field is a packed array whose element kind the header declares. `body/rig.ts`
 * `packed` also reads the `<key>Ranges`, `<key>Offsets`, `<key>Scales` and `<key>Data` tables of
 * `shapes` and `pose` by computed name.
 */
export interface MomentumArchive {
  source: unknown
  jointNames: string[]
  parameterNames: string[]
  /** Welded rest surface, centimetres. */
  base: MomentumArray
  /** Eight influences per welded vertex. */
  weights: MomentumArray
  jointIds: MomentumArray
  /** Render triangles. */
  indices: MomentumArray
  /** Render vertex → welded vertex. */
  baseIndex: MomentumArray
  uv: MomentumArray
  parents: MomentumArray
  /** `[min, max]` per model parameter. */
  limits: MomentumArray
  /** Sparse rig transform: row (joint × 7 + channel), column (parameter), factor. */
  paramRow: MomentumArray
  paramCol: MomentumArray
  paramData: MomentumArray
  preRot: MomentumArray
  offset: MomentumArray
  /** Eight floats per joint: translation, rotation, scale of the inverse bind. */
  inverse: MomentumArray
  /** Sparse corrective network layer. */
  nnRow: MomentumArray
  nnCol: MomentumArray
  nnData: MomentumArray
  poseScales: MomentumArray
  shapesScales: MomentumArray
  [table: string]: unknown
}

/** `readArchive` options. */
export interface ReadArchiveOptions {
  url?: string | URL
  onProgress?: ProgressCallback
  signal?: AbortSignal
  /** The gzip archive itself instead of a download. */
  bytes?: BodyInit
}

/** Joint transforms of one rig evaluation (`body/rig.ts` `states`), centimetres. */
export interface RigState {
  joints: Float64Array
  rotations: Float64Array
  scales: Float64Array
}

/** `body/rig.ts` `createRig`: the identity blend, the joint solve and the skinning of the momentum rig. */
export interface MomentumRig {
  rest: RigState
  posed: RigState
  /** Identity (45) and optional expression (72) coefficients onto the welded base. */
  blend(identity: NumericArray, expression: NumericArray | undefined, output: Float32Array): void
  /** Solves `rig` for the model parameters; `angles` are manual joint rotations in degrees. */
  state(
    params: NumericArray,
    rig: RigState,
    correctives?: boolean,
    headScale?: number,
    angles?: JointAngles | null,
    poseEuler?: Float64Array,
  ): void
  /** Skins `input` with up to eight influences per vertex into `out`. */
  skin(
    state: RigState,
    input: Float32Array,
    out: Float32Array,
    correctives?: boolean,
    override?: NumericArray | null,
  ): void
}

/** One joint channel a rig parameter drives (`body/rig-controls.ts`). */
export interface RigTarget {
  joint: number
  name: string
  axis: string
  factor: number
}

/** One model parameter of the momentum rig (`body/rig-controls.ts` `describeRig`). */
export interface RigControl {
  index: number
  name: string
  group: string
  unit: 'dm' | 'rad' | 'log2' | 'coefficient'
  min: number
  max: number
  locked: boolean
  targets: RigTarget[]
}

/** Momentum control amounts by id (`body/parameters.ts` `normalized`): `height` in cm, the rest in [-1, 1]. */
export type BodyAmounts = Record<string, number>

/** Render vertex ids of the momentum landmarks on one side (`body/regions.ts` `makeLandmarks`). */
export interface SideLandmarks {
  eyeInner: number
  eyeOuter: number
  eyeUpper: number
  eyeLower: number
  brow: number
  mouth: number
  shoulder: number
  elbow: number
  wrist: number
  knee: number
  ankleInner: number
  ankleOuter: number
  heel: number
  toeBig: number
  toeSecond: number
  toeThird: number
  toeFourth: number
  toeLittle: number
  arch: number
  thumb: number
  index: number
  middle: number
  ring: number
  pinky: number
}

/** `body/regions.ts` `makeLandmarks`. */
export interface BodyLandmarks {
  crown: number
  chin: number
  nose: number
  upperLip: number
  lowerLip: number
  sternum: number
  navel: number
  left: SideLandmarks
  right: SideLandmarks
}

// ---------------------------------------------------------------------------------------------
// survey/slices.ts, survey/foot.ts, survey/index.ts

/** The archive fields the survey reads. */
export type SurveyBody = Pick<EpicArchive, 'anchor' | 'triangles' | 'jointIds' | 'offsets' | 'jointNames'>

/** An engine root as `measureSurvey` checks it: only an epic root can be measured. */
export type SurveyEngine = SurveyBody & {engine: EngineKey}

/** The body parts `survey/slices.ts` `sections` cuts. */
export type SurveyGroupId = 'torso' | 'leg' | 'foot' | 'arm' | 'hand' | 'head'

/** A body part: its vertex ids and its edges as local index pairs. */
export interface SurveyGroup {
  vertices: Uint32Array
  edges: Uint32Array
}

/** `sections` while it collects: plain arrays, replaced by typed arrays at the end. */
export interface SurveyGroupDraft {
  vertices: number[] | Uint32Array
  edges: number[] | Uint32Array
}

export type SurveyGroups = Record<SurveyGroupId, SurveyGroup>

/** One horizontal cut of a body part (`survey/slices.ts` `profile`), millimetres in the cut plane. */
export interface SurveySection {
  level: number
  left: number
  right: number
  lo: number
  hi: number
  width: number
  depth: number
  girth: number
  /** The convex hull of the cut, closed. */
  hull: Vec2[]
}

/** The numeric fields of a section, for `extremum`. */
export type SurveySectionField = Exclude<keyof SurveySection, 'hull'>

/** `survey/slices.ts` `frame`: a body part in a local frame, with cuts normal to it. */
export interface SurveyFrame {
  u: Float64Array
  v: Float64Array
  s: Float64Array
  x: Vec3
  y: Vec3
  normal: Vec3
  sweep(levels: number[]): SurveySection[]
  cut(level: number): SurveySection
  run(a: number, b: number, N?: number): SurveySection[]
}

/** The mesh the survey measures, in metres. */
export interface SurveyMesh {
  positions: NumericArray
  joints: NumericArray
  restPositions?: NumericArray
  restJoints?: NumericArray
}

/** A joint position by name, millimetres. */
export type JointPoint = (name: string) => Vec3

/** `measureSurvey` options. */
export interface SurveyOptions {
  space?: 'posed' | 'bind'
  /** Filled with the landmarks and sections the measurements came from. */
  diagnostics?: Record<string, unknown>
}

/** `surveyTargets` options. */
export interface SurveyTargetOptions {
  /** Stature in mm, within the cohort's 5th to 95th percentile. */
  height?: number
  percentile?: number
  angles?: 'median' | (string & {})
}

/** Survey values by AIST id; `null` where the mesh cannot measure it. */
export type SurveyValues = Record<number, number | null>

/** How a survey item is measured. */
export type SurveyStatus = 'direct' | 'proxy' | 'unsupported'

/** `[key, label, status, method, unit]` of a survey item (`survey/targets.ts`). */
export type SurveyItemRow = [key: string, label: string, status: SurveyStatus, method: string, unit?: string]

// ---------------------------------------------------------------------------------------------
// survey/neck.ts, survey/profile.ts, survey/contours.ts, survey/surface.ts, survey/fair.ts

/** `[key, label, limit, …, min]` of a neck profile section; `min` defaults to `-limit`. */
export type NeckSectionRow = [key: string, label: string, limit: number, size: number, min?: number]

/** `[label, min, max]` of a profile offset. */
export type ProfileOffsetRow = [label: string, min: number, max: number]

/** `survey/profile.ts` `profileField`: forward offset in mm at a point of the unposed body. */
export type ProfileOffset = (y: number, z: number, arm: number, ax: number, ay: number, joint: boolean) => number

/** `[id, label, min, max, unit]` of a surface control (`survey/surface.ts`). */
export type SurfaceControlRow = [id: string, label: string, min: number, max: number, unit?: string]

/** The neutral-space masks of `survey/contours.ts` `contourWeights`. */
export type ContourWeights = Record<
  | 'scapula'
  | 'drop'
  | 'foldLift'
  | 'line'
  | 'blade'
  | 'collar'
  | 'fold'
  | 'arc'
  | 'lower'
  | 'sternum'
  | 'sidewall'
  | 'underside'
  | 'ribs'
  | 'cup'
  | 'cupBreadth'
  | 'side'
  | 'high'
  | 'pelvis'
  | 'round'
  | 'thigh'
  | 'flank'
  | 'lumbar',
  number
>

/** The archive fields the surface passes read. */
export type SurfaceBody = Pick<EpicArchive, 'anchor' | 'vertexCount' | 'triangles' | 'contours' | 'topology'>

/** One vertex of the torso surface patch (`survey/surface.ts` `patches`). */
export interface SurfacePatch {
  /** Offset of the vertex in the position buffer. */
  i: number
  /** Offsets of its neighbours. */
  ids: number[]
  backOnly: boolean
  contours: ContourWeights
  weights: number[]
  weight: number
  chest: number
  seat: number
  belly: number
  slope: number
  outward: number
  upper: number
  dy: number
}

/** One vertex of the torso fairing (`survey/fair.ts` `tangentWeights`). */
export interface TangentRow {
  i: number
  shoulder: number
  chest: number
  lower: number
  idx: number[]
  weights: number[]
}

// ---------------------------------------------------------------------------------------------
// survey/sections.ts

/** `[distance down from crown, width %, depth %, forward shift]`. */
export type SectionRow = [level: number, width: number, depth: number, shift: number]

/** `detail.sections` as `validateSections` checks it (the shared `BodySections` leaves it open). */
export interface SectionTable extends BodySections {
  units: number
  rows: SectionRow[]
  armOffset: number
}

// ---------------------------------------------------------------------------------------------
// skirt/fit.ts, skirt/index.ts

/** The frame the skirt hangs from: it must carry the tape samples (the waist is tape 4). */
export interface SkirtFrame {
  positions: NumericArray
  joints: NumericArray
  stature: number
  samples: TapeSamples
}

/** A ring plane of the skirt: normal, in-plane axes and origin. */
export interface SkirtBasis {
  n: Vector3
  x: Vector3
  z: Vector3
  o: Vector3
}

/** The hang of the skirt for one frame (`skirt/fit.ts` `guide`), metres. */
export interface SkirtGuide {
  /** Fills `out` with the ring plane at `t` (0 at the waist, 1 at the hem). */
  frame(t: number, out: SkirtBasis): SkirtBasis
  top: Vector3
  finish: Vector3
  span: number
  /** Stature relative to 174 cm, clamped. */
  scale: number
  up: Vector3
  bottomUp: Vector3
  /** Hip flexion, 0 standing. */
  flex: number
  seat: number
}

/** `skirt/fit.ts` `makeFit`: the support envelope of a body, refitted per frame. */
export interface SkirtFit {
  update(m: SkirtFrame, length: number, volume?: number): SkirtGuide
  /** Radius at height `t` and angle `a`; `gather` adds that much of the fold room. */
  radial(t: number, a: number, gather: number): number
}

/** `skirt/index.ts` `update` style. */
export interface SkirtStyle {
  mode?: ShadeMode
  color?: Color
  trim?: Color
  /** -1 (shortest) to 1 (longest). */
  length?: number
}

/** A pattern row: metres from the waist (`s`, negative from the hem) or a fraction of the body panel (`panel`). */
export interface SkirtRow {
  s?: number
  panel?: number
  /** Extra radius, metres. */
  h: number
  value: number
  /** 1 on the contrasting bands. */
  stripe: number
}
