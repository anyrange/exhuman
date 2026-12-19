// One solved frame of the character: what `models.calculate` returns, what `ctx.model` holds, and
// what the stage, clothing, hair, dynamics, motion and export code receive. The solver reuses its
// typed arrays on the next solve (`studio/stage.ts` `keepFrame` copies them when a frame must
// outlive the next edit).
//
// Producers:
//   epic       `epic/index.ts` `evaluate` (pose result of `posing/index.ts` `createPoser`,
//              finished by `extremities/index.ts`, plus the identity fields below)
//   momentum   `body/index.ts` `evaluate` (`resultBuffers`) spread by `app/models.ts` `evaluate`
//   overlays   motion (`motion/frame.ts`, `motion/preview-cache.ts`, `motion/sitting.ts`),
//              dynamics (`dynamics/engine.ts`, `dynamics/refine.ts`, `dynamics/air-toes.ts`),
//              the editor drag preview (`app/editor.ts` `draw`) and `epic/projection.ts`.
import type {Group} from 'three'
import type {Mat4Elements, QuatBuffer, SparseSkin, TypedArray, Vec3Buffer} from './geometry.ts'
import type {EditorState} from './state-link.ts'

/** Identity coefficients over the archive's `rawNames` (429 for epic). The analytic fitter makes `Float64Array`, the native solver `Float32Array`. */
export type RawCoefficients = Float32Array | Float64Array

/** Tape samples of one fitted surface (`epic/tapes.ts` `tapeSamples`); read back by `readMeasures` and the garment fitters. */
export type TapeSamples = ReturnType<typeof import('../epic/tapes.ts').tapeSamples>

/**
 * The fitted head of a frame (`head/index.ts` `presentation` → `cached`; `head/weld.ts` adds
 * `coupled` and `bodyScale` when the face is welded to a Creator body). Geometry fields are
 * subarray views of one packed buffer, in head-local metres.
 */
export interface HeadFrame {
  /** `settings.anatomy`. */
  brows: unknown
  scale: number
  /** Head surface vertices. */
  anchor: Vec3Buffer
  teeth: Vec3Buffer
  eyeLeft: Vec3Buffer
  eyeRight: Vec3Buffer
  lashes: Vec3Buffer
  lashStyle: string
  inspectTeeth: boolean
  /** Raw face rig controls of the current expression. */
  raw: unknown
  layout: unknown
  coupled?: true
  bodyScale?: number
}

/**
 * The fitted rest shape of an epic identity before posing (`epic/shape.ts` `evaluate`, then
 * `epic/sculpt.ts`, `survey/correct.ts`, `epic/torso.ts`, `head/index.ts` `apply` or
 * `head/weld.ts`). `frame.rest` and the identity files' `rest` hold it.
 */
export interface RestShape {
  positions: Vec3Buffer
  joints: Vec3Buffer
  rotations: QuatBuffer
  /** Global identity weights for the shape-dependent skin (`posing/skin.ts`). */
  globals: Float32Array
  /** Solver-space coordinates (`epic/solve.ts`); absent on native and imported rests. */
  x?: Float64Array
  raw: RawCoefficients
  normals?: Vec3Buffer
  samples?: TapeSamples
  /** One value per archive contour (`epic/tapes.ts` `readMeasures`). */
  values: number[]
  stature: number
  head?: HeadFrame | null
  headProjection?: Mat4Elements
  attachmentTransform?: Mat4Elements
  surveyCorrection?: unknown
  breastCages?: unknown
  gluteCages?: unknown
  /** Native measurement solve anchors (`epic/blend.ts`), read by `app/measurement-preview.ts`. */
  measurementPrior?: RawCoefficients
  measurementAnchor?: RawCoefficients
}

/** What `posing/index.ts` `createPoser(...)(rest, poseId, options)` returns. The object and its arrays are reused by the next call. */
export interface PoseResult {
  positions: Vec3Buffer
  joints: Vec3Buffer
  rotations: QuatBuffer
  /** Euler channels per joint, radians. */
  poseEuler: Float64Array
  skin: SparseSkin
  /** 12 floats per joint (3×4 rows) while posed; `null` in the bind pose. */
  skinMatrices: Float64Array | null
  /** 10 floats per joint (T, R, S) when `captureLocal` was requested, else `null`. */
  localTRS: Float64Array | null
  balancedShoulders: boolean
}

/** The fields every solved frame has, whichever engine made it. */
export interface FrameCore {
  positions: Vec3Buffer
  normals: Vec3Buffer
  joints: Vec3Buffer
  rotations: QuatBuffer
  restPositions: Vec3Buffer
  restJoints: Vec3Buffer
  restRotations: QuatBuffer
  poseEuler: Float64Array
  stature: number
}

/** A frame of the epic (MetaHuman) engine: `epic/index.ts` `evaluate`. */
export interface EpicFrame extends FrameCore, PoseResult, FrameOverlays {
  seated?: boolean
  digits: EditorState['digits'] | null | undefined
  head: HeadFrame | null | undefined
  rest: RestShape
  shinDefinition?: number
  creatorValues?: number[]
  creatorSamples?: TapeSamples | undefined
  values: number[]
  samples: TapeSamples | undefined
  raw: RawCoefficients
  globals: Float32Array
  /** `epic/projection.ts`: the head scale applied to an imported identity. */
  headMultiplier?: number
}

/** A frame of the parametric momentum body: `body/index.ts` `evaluate` + `app/models.ts`. */
export interface MomentumFrame extends FrameCore, FrameOverlays {
  scales: Float32Array
  restScales: Float32Array
  identity: Float32Array
  parameters: Float32Array
  /** Control values by id (`defaults` merged with the project's targets); `values.height` is the stature in cm. */
  values: Record<string, number>
}

/** `ctx.model`, `stage.model` and the frame every presenter receives. */
export type BodyFrame = EpicFrame | MomentumFrame

/** Narrow a frame to the epic engine (the frame itself carries no engine tag: test `'rest' in frame`, or the body's `engine`). */
export type FrameOf<E extends 'epic' | 'momentum'> = E extends 'epic' ? EpicFrame : MomentumFrame

/**
 * Fields added to a solved frame after the solve. All optional: a plain edit has none of them.
 */
export interface FrameOverlays {
  /** Decoded dynamic preview of a baked routine (`motion/preview-cache.ts`). */
  preview?: MotionPreviewOverlay
  /** Live routine frame before its bake arrives (`motion/preview-live.ts`). */
  routinePreview?: boolean
  /** Blend-layer drag preview (`app/editor.ts` `draw`). */
  blendPreview?: unknown
  /** Hair follows motion playback instead of shaking (`app/motion.ts`, `motion/preview-live.ts`). */
  hairPlayback?: boolean
  /** Refined contact patch over the coarse surface (`dynamics/refine.ts` `finishPatch`). */
  refinement?: RefinementPatch | null
  /** Per-garment pressure fields (`dynamics/pressure.ts`). */
  garmentPressure?: unknown[]
  /** Foot contact pressure (`extremities/foot-rig.ts`, `motion/sitting.ts`). */
  footPressure?: ArrayLike<number>
  /** Soft-body state (`dynamics/engine.ts`; motion caches store only `loads`). */
  dynamics?: DynamicsFrameState
  /** Routine travel and gaze (`motion/frame.ts`, `motion/routines.ts`). */
  stance?: number
  pupil?: number
  planted?: boolean
  rightToe?: boolean
  /** Raised toes (`dynamics/air-toes.ts`, `app/foot-lift.ts`). */
  airToes?: boolean
  airToePose?: unknown
  airToeSide?: unknown
  /** Load preview flags (`app/dynamics.ts`). */
  loadPreview?: boolean
  weightOnly?: boolean
}

/** `frame.preview` (`motion/preview-cache.ts`). */
export interface MotionPreviewOverlay {
  group: Group
  items: unknown[]
  scalp: HeadFrame | undefined
  hairKey: string | undefined
  contactSlots: TypedArray | undefined
  pupil?: number
}

/** `frame.dynamics` (`dynamics/engine.ts`). Motion caches write `{loads: [0, 0]}` only. */
export interface DynamicsFrameState {
  loads: ArrayLike<number>
  pressure?: unknown
  bands?: unknown
  probe?: unknown
  touch?: unknown
  feet?: unknown[]
  shift?: unknown
}

/** `frame.refinement`: a subdivided contact patch (`dynamics/refine.ts` `createPatch`, filled by `finishPatch`). */
export interface RefinementPatch {
  /** Vertex mask the topology was built for. */
  mask: ArrayLike<number>
  triangles: Uint32Array
  /** The subdivided triangles (same array as `triangles`). */
  index: Uint32Array
  /** Parent vertex pairs of the added points. */
  parents: Uint32Array
  /** Body vertex count: the first added point. */
  base: number
  count: number
  positions: Vec3Buffer
  normals: Vec3Buffer
  weights: Float32Array
  /** The body's welded triangles. */
  original: Uint32Array
  uvLayout: () => unknown
  /** Cached by `normalFaces`. */
  normalFaces?: Uint32Array
  used?: unknown
}
