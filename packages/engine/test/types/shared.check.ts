// Type-level checks of packages/engine/src/types against the modules that make and read the
// values. Checked by `tsc -p packages/engine/tsconfig.json` (`vp run typecheck`), never run: the
// engine test runner only loads `*.test.mjs`.
//
// The sources are still `@ts-nocheck`, so TypeScript infers their exports loosely: untyped
// parameters are `any`, and a value derived from one is `any` too. A check against `any` proves
// nothing, so every check below first asserts `NotAny` on the source side. Shapes whose source
// side is `any` today are not checked here (see src/types/README.md, "Checked by reading").
import type * as Mesh from '../../src/math/mesh.ts'
import type * as Posing from '../../src/posing/index.ts'
import type * as PoseSkin from '../../src/posing/skin.ts'
import type * as Body from '../../src/body/index.ts'
import type * as Epic from '../../src/epic/index.ts'
import type * as Ranges from '../../src/epic/ranges.ts'
import type * as View from '../../src/studio/view.ts'
import type * as RigLight from '../../src/studio/rig-light.ts'
import type * as Optics from '../../src/studio/optics.ts'
import type * as StageModule from '../../src/studio/stage.ts'
import type * as FigureModule from '../../src/studio/figure.ts'
import type * as Refine from '../../src/dynamics/refine.ts'
import type * as Reduction from '../../src/hair-studio/strand-reduction.ts'
import type * as StretchFit from '../../src/clothing/stretch-fit.ts'
import type * as Definition from '../../src/epic/definition.ts'
import type {
  CameraTools,
  CropId,
  Figure,
  FocusAngle,
  LightMood,
  LightMoodId,
  Stage,
  ViewId,
} from '../../src/types/stage.ts'
import type {
  EngineRuntime,
  EpicControl,
  MomentumFrameBuffers,
  PoseId,
  PoseSkinTable,
  RangeSettings,
} from '../../src/types/engine.ts'
import type {EpicFrame, MomentumFrame, PoseResult, RefinementPatch} from '../../src/types/frame.ts'
import type {Extent, Skin4, Topology} from '../../src/types/geometry.ts'
import type {StrandPreviewPlan, StrandPreviewResponse, StretchWorkerResponse} from '../../src/types/workers.ts'
import type {CameraUserData, ObjectUserData, Uniforms} from '../../src/types/three-ext.ts'
import type {EditorState} from '../../src/types/state-link.ts'
import type {PerspectiveCamera, Scene, WebGLRenderer} from 'three'
import type * as RawPlayer from '../../src/hair-studio/locks/portrait-player.js?raw'
import type * as Versions from 'virtual:dynamic-version'

// --- assertion helpers --------------------------------------------------------------------------
type IsAny<T> = 0 extends 1 & T ? true : false
type NotAny<T> = IsAny<T> extends true ? false : true
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Extends<A, B> = [A] extends [B] ? true : false
type Expect<T extends true> = T
/** Some property of `T` is `any` (as in `Pick<any, K>`, which is not `any` itself). */
type HasAnyProp<T> = true extends {[K in keyof T]-?: IsAny<T[K]>}[keyof T] ? true : false
/** `A` is assignable to `B`, and neither `A` nor any property of it is `any`. */
type Fits<A, B> = NotAny<A> extends true ? (HasAnyProp<A> extends true ? false : Extends<A, B>) : false
/** As `Fits`, for a source whose other members may still be `any`: only `A` itself must be real. */
type FitsShallow<A, B> = NotAny<A> extends true ? Extends<A, B> : false

// --- geometry.ts: math/mesh.ts, posing/skin.ts ---------------------------------------------------
type MeshTopology = ReturnType<typeof Mesh.topology>
type MeshSkin4 = ReturnType<typeof Mesh.applySkin4>
type MeshNormals = ReturnType<typeof Mesh.normals>
type MeshExtent = ReturnType<typeof Mesh.extent>
type PoseSkinFile = Awaited<ReturnType<typeof PoseSkin.loadPoseSkin>>
export type GeometryChecks = [
  // Source → declaration only: the producers allocate `…Array<ArrayBuffer>`, the declarations
  // accept any `ArrayBufferLike` (views of shared or transferred buffers), so the reverse fails.
  Expect<Fits<MeshTopology, Topology>>,
  Expect<Fits<MeshSkin4, Skin4>>,
  // `new Float32Array(positions.length)` of an untyped argument: Float32Array<any>.
  Expect<FitsShallow<MeshNormals, Float32Array>>,
  // `extent` returns a two-element array literal, inferred as number[]; Extent names its two slots.
  Expect<Fits<MeshExtent, number[]>>,
  Expect<Extends<Extent, MeshExtent>>,
  Expect<Fits<PoseSkinFile, PoseSkinTable>>,
]

// --- frame.ts: body/index.ts (momentum), posing/index.ts (epic pose result) ---------------------
type MomentumBody = Awaited<ReturnType<typeof Body.loadBody>>
type MomentumEvaluate = ReturnType<MomentumBody['evaluate']>
type MomentumRaw = ReturnType<MomentumBody['evaluateRaw']>
type Pose = ReturnType<ReturnType<typeof Posing.createPoser>>
type PoseArrays = Pick<PoseResult, 'positions' | 'joints' | 'rotations' | 'poseEuler'>
export type FrameChecks = [
  // The momentum solve's reused buffers are exactly the momentum frame without values and stature.
  Expect<Fits<MomentumEvaluate, MomentumFrameBuffers>>,
  Expect<Fits<MomentumRaw, MomentumFrameBuffers>>,
  Expect<Fits<MomentumEvaluate & {values: Record<string, number>; stature: number}, MomentumFrame>>,
  // The poser's packed arrays. (`skin`, `skinMatrices` and `localTRS` are assigned after the
  // literal, so inference still sees `skin: null`: checked by reading.)
  Expect<Fits<Pick<Pose, 'joints' | 'rotations' | 'poseEuler'>, Pick<PoseArrays, 'joints' | 'rotations' | 'poseEuler'>>>,
  // `positions` is `new Float32Array(data.anchor.length)`, typed by an `any` argument.
  Expect<FitsShallow<Pose['positions'], PoseArrays['positions']>>,
  // An epic frame is a pose result and a frame core.
  Expect<Extends<EpicFrame, PoseResult>>,
]

// --- refinement patch: dynamics/refine.ts createPatch returns `last`, an untyped `let`, so its
// type is `any` until B04 types it. RefinementPatch is checked by reading; this fails once the
// source is typed, as a reminder to check the patch here.
type Patch = ReturnType<ReturnType<typeof Refine.createPatch>>
export type PatchChecks = [Expect<IsAny<Patch>>]

// --- engine.ts: epic/index.ts, epic/ranges.ts, epic/definition.ts, app/models.ts ----------------
type EpicPoses = typeof Epic.poses
type Groups = typeof Ranges.bodyGroups
type DefaultRanges = typeof Ranges.defaultRanges
type Athletic = Awaited<ReturnType<typeof Definition.loadAthleticBody>>
export type EngineChecks = [
  // Every built-in epic pose id the solver labels is a PoseId literal.
  Expect<Extends<'study' | 'relaxed' | 'a' | 't' | 'contrapposto' | 'stride' | 'squat' | 'reach', keyof EpicPoses>>,
  Expect<Extends<keyof EpicPoses, PoseId>>,
  // `controls` groups come from bodyGroups.
  Expect<Fits<keyof Groups, EpicControl['group']>>,
  // `ranges` settings accept the default range settings.
  Expect<Fits<DefaultRanges, RangeSettings>>,
  // `runtime.athletic` is what loadAthleticBody resolves (bytes, or null on failure).
  Expect<FitsShallow<Exclude<Athletic, null>, NonNullable<EngineRuntime['athletic']>>>,
  // The state bridge is a real object type with the solver inputs the types index.
  Expect<NotAny<EditorState>>,
  Expect<Extends<'targets' | 'blend' | 'head' | 'digits' | 'angles' | 'translations' | 'ranges' | 'look', keyof EditorState>>,
]

// --- stage.ts: studio/view.ts, studio/rig-light.ts, studio/optics.ts, studio/stage.ts ----------
type Moods = typeof RigLight.moods
type Tools = ReturnType<typeof View.cameraTools>
type SourceStage = Awaited<ReturnType<typeof StageModule.createStage>>
type SourceFigure = Awaited<ReturnType<typeof FigureModule.createFigure>>
export type StageChecks = [
  Expect<Equal<keyof typeof View.crops, CropId>>,
  Expect<Equal<keyof typeof View.views, ViewId>>,
  Expect<Extends<ViewId, Exclude<FocusAngle, null>>>,
  Expect<Equal<keyof Moods, LightMoodId>>,
  // Each mood fits the declared mood with its colour tuples widened as inferred (number[]).
  Expect<Fits<{[K in Exclude<keyof LightMood, 'hemi' | 'key' | 'fill' | 'edge' | 'back'>]: LightMood[K]}, Partial<Moods[LightMoodId]>>>,
  Expect<Extends<keyof Moods['sand'], keyof LightMood>>,
  Expect<Extends<keyof Moods['nocturne'], keyof LightMood>>,
  // Optics: setOptics takes what creatorCamera returns.
  Expect<Fits<ReturnType<typeof Optics.creatorCamera>, Parameters<Stage['setOptics']>[0]>>,
  // Stage members whose inferred types are real.
  Expect<Fits<SourceStage['renderer'], WebGLRenderer>>,
  Expect<Fits<SourceStage['scene'], Scene>>,
  Expect<Fits<SourceStage['camera'], PerspectiveCamera>>,
  // `new Set()` infers Set<unknown>; the element type is checked by reading.
  Expect<Fits<SourceStage['onRender'], Set<unknown>>>,
  // Every member the stage returns is declared on Stage, and Stage declares no member it lacks
  // (`onInteraction` is read by view.ts but set by nobody).
  Expect<Equal<keyof SourceStage, Exclude<keyof Stage, 'onInteraction'>>>,
  Expect<Equal<keyof SourceFigure, keyof Figure>>,
  Expect<Fits<SourceFigure['portrait'], Figure['portrait']>>,
  Expect<Fits<SourceFigure['studio'], Figure['studio']>>,
  // Camera tools: the same member set; the methods whose results are inferred.
  Expect<Equal<keyof Tools, keyof CameraTools>>,
  Expect<Fits<ReturnType<Tools['name']>, string>>,
  Expect<Fits<ReturnType<Tools['turntable']>, boolean>>,
  Expect<Fits<Tools['spin'], boolean>>,
]

// --- workers.ts --------------------------------------------------------------------------------
type MovingPlan = ReturnType<typeof Reduction.movingSpans>
type Stretch = ReturnType<typeof StretchFit.refitStretch>
export type WorkerChecks = [
  // `movingSpans` may return null; the response's `plan` is `StrandPreviewPlan | null`.
  Expect<Fits<NonNullable<MovingPlan>, StrandPreviewPlan>>,
  Expect<Extends<null, StrandPreviewResponse['plan']>>,
  Expect<Equal<keyof Stretch, keyof StretchWorkerResponse>>,
  Expect<Fits<Stretch['contacts'], StretchWorkerResponse['contacts']>>,
]

// --- ambient.d.ts --------------------------------------------------------------------------------
type BaseUrl = NonNullable<ImportMeta['env']>['BASE_URL']
export type AmbientChecks = [
  Expect<Equal<(typeof RawPlayer)['default'], string>>,
  Expect<Equal<(typeof Versions)['default'], string>>,
  Expect<Equal<(typeof Versions)['clothVersions'], Readonly<Record<string, string>> | undefined>>,
  Expect<Equal<BaseUrl, string>>,
  // `import.meta.env` is optional: the engine also runs under Node.
  Expect<Extends<undefined, ImportMeta['env']>>,
]

// --- three-ext.ts --------------------------------------------------------------------------------
declare const mesh: import('three').Mesh
declare const camera: import('three').PerspectiveCamera
const owner = (mesh.userData as ObjectUserData).exhumanGarment
const viewport = (camera.userData as CameraUserData).studioViewport
export type ThreeExtChecks = [
  Expect<Equal<typeof owner, ObjectUserData['exhumanGarment']>>,
  Expect<Equal<typeof viewport, boolean | undefined>>,
  Expect<Equal<Uniforms<{deep: number}>['deep']['value'], number>>,
]
