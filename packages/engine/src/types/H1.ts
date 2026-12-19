// Batch H1 (app host): project storage and validation, the runtime binding, preview bakes,
// exports, photos, resets and the foot lift. Types only.
import type {EngineRuntime, EpicEngine, EpicSolveOptions, IdentityFile, PoseId, PresetLibrary} from './engine.ts'
import type {FocusAngle, Side, Stage} from './stage.ts'
import type {BodyFrame, EpicFrame, HeadFrame} from './frame.ts'
import type {
  BlendPlan,
  DocumentSlice,
  FitIdentityOptions,
  MotionSlice,
  RuntimeSlice,
  StageSlice,
  WardrobeSlice,
} from './context.ts'
import type {GameClip, PlayableClip} from './B12.ts'
import type {RigUi} from './B03.ts'
import type {CreatorFilesHost} from '../state/index.ts'
import type {BlendSourceRow, DonorWeight, MixOptions} from './B01.ts'
import type {AttachmentRef, EditorState, Groom, HeadSettings, Look, Wardrobe} from './state.ts'

/** A point on a reference photo or its target: image heights or metres. */
export interface ImagePoint {
  x: number
  y: number
}

/** `getEngine`'s extra solve options (`app/models.ts` `calculate`). */
export type CalculateExtra = EpicSolveOptions & {coupledFace?: unknown; continueFit?: boolean; bodyStateOnly?: boolean}

// any: unvalidated project JSON (`normalizeProject` checks each field before it becomes `EditorState`), or a
// project copied field by field under dynamic keys (`applyParts`)
export type ProjectJson = any

/** A saved project row of the browser library (`forma.library` `projects`). */
export interface SavedProject {
  id: string
  /** `Date.now()` of the save. */
  updated: number
  thumb: string
  state: EditorState
  cloth: ClothPreviewFit[]
}

/** A reference photo's alignment (`attachments.reference*`, `app/reference-data.ts`). */
export interface ReferenceImage {
  name: string
  /** Image height in metres. */
  height: number
  x: number
  y: number
  rotation?: number
  flip: boolean
  camera?: ReferenceCamera
}

/** A reference photo's camera (`cameraDefaults`); `frame` and `pivot` are optional. */
export interface ReferenceCamera {
  ortho: boolean
  focal: number
  size: number
  yaw: number
  pitch: number
  roll: number
  x: number
  y: number
  frame?: number
  pivot?: number
}

/** A reference camera as `validateReference` reads it: every limit by name. */
export type ReferenceCameraInput = {ortho: unknown} & Record<string, number>

/** A garment fit saved beside a project (`saveProject` `cloth`), with its cached preview. */
export interface ClothPreviewFit {
  id: string
  key: string
  /** The rest rotations the fit was solved for. */
  pose: number[]
  preview?: ClothPreviewDrape
}

/** A completed cloth preview (`cacheClothPreview`). */
export interface ClothPreviewDrape {
  key: string
  rotations: number[]
  [key: string]: unknown
}

/** `readProject` options. */
export interface ProjectReadOptions {
  /** Restore only the reference photo attachments. */
  referencesOnly?: boolean
  /** Read `project.json` only, for the face library. */
  faceOnly?: boolean
}

/** A hairstyle of the browser library (`hair:<id>`). */
export interface SavedHairstyle {
  id: string
  updated: number
  name: string
  thumb: string
  groom: Groom
  /** `#rrggbb`. */
  color: string
  /** The immutable wig asset, when the groom wears one. */
  item?: AttachmentRef
}

/** A recently applied hairstyle of one project (`recent:<project>:<recentId>`). */
export interface RecentHairstyleRow {
  recentId: string
  name: string
  groom: Groom
  item: AttachmentRef
  color: string
  thumb: string
  updated: number
}

/** A saved outfit (`outfit:library:<id>` or a project's recent `outfit:project:<scope>:<key>`). */
export interface OutfitRow {
  id: string
  name: string
  thumb: string
  updated: number
  /** The packed wardrobe (`packWardrobe`). */
  data: Wardrobe
  /** Recent looks: the content key of `data`. */
  lookKey?: string
  /** Older recent copies of the same look, removed with it (`listOutfits`). */
  previous?: string[]
}

/** A face recipe (`captureFace`): the head and the face-owned look and light fields. */
export interface FaceRecipe {
  head: HeadSettings
  look: Record<string, unknown>
  lighting: Record<string, unknown>
}

/** A face of the private face library (`checkedFace`). */
export interface SavedFace extends FaceRecipe {
  id: string
  name: string
  /** A JPEG data URL. */
  thumb: string
}

/** A face preset row: a built-in, a library or a project copy. */
export interface FaceRow extends FaceRecipe {
  id?: string
  name?: string
  /** Built-ins: the package the preset came from. */
  packageId?: string
}

/** One face preset card (`presetCards`): a row, with its personal and project copies. */
export interface FaceCard {
  row: FaceRow
  personal?: FaceRow
  project?: FaceRow
}

/** UI members of `ctx` the preset actions (`app/preset-parts.ts`) set or call; phase 2 replaces them. */
export interface PresetUi {
  marker: unknown
  gauge: unknown
  panel(open: boolean): void
  drawer(id: string | null): void
}

/** A library identity as `nativeProject` reads it, with its optional starting look. */
export type NativeEntry = IdentityFile & {look?: Partial<Look>}

/** One preset's creator evaluation settings (`head/creator-evaluation.json`). */
export type FaceEvaluation = Record<string, number>

/** A look field and the check that normalizes it (`normalizeProject`). */
export type LookFieldCheck = [string, (settings?: Record<string, unknown>) => unknown]

/**
 * `library.blend` and `library.previewBlend` as `presets/epic.ts` defines them; `PresetLibrary`
 * declares both as bridges with `never[]` parameters.
 */
export interface BlendingLibrary extends PresetLibrary {
  blend(base: IdentityFile, sources?: BlendSourceRow[], options?: MixOptions): IdentityFile
  previewBlend(
    base: IdentityFile,
    file: IdentityFile,
    frame: EpicFrame,
    donors: IdentityFile[],
    op: MixOptions,
    strength?: number,
  ): BlendRender
}

/** A live regional blend preview's solver (`previewBlend`): donor weights to a frame. */
export type BlendRender = (sources: DonorWeight[], poseId?: PoseId, options?: EpicSolveOptions) => EpicFrame

/** A layer's anchored base identity, cached per layer (`anchored`). */
export interface BlendAnchor {
  base: IdentityFile
  /** The layer's anchor as JSON. */
  anchor: string
  file: IdentityFile
}

/** `ctx.layers` as the runtime builds it (`planBlend`, `blended`). */
export interface RuntimeBlendPlan extends BlendPlan {
  anchors: BlendAnchor[]
  /** The anchored base of the moving (last) layer. */
  lastBase?: IdentityFile
}

/** The live blend preview of a region gesture (`fitIdentity` `blendPreview`, `startBlendPreview`). */
export interface BlendPreview {
  /** The displayed frame when the gesture started. */
  initial?: EpicFrame
  plan?: BlendPlan
  render: BlendRender
}

/** `ctx.fitIdentity` options as the runtime reads them. */
export interface RuntimeFitOptions extends Omit<FitIdentityOptions, 'blendPreview'> {
  blendPreview?: BlendPreview | null
}

/** The `ctx` members the blend helpers read once the library and plan exist. */
export interface BlendingHost {
  s: EditorState
  file: IdentityFile | null | undefined
  library: BlendingLibrary
  layers: RuntimeBlendPlan
}

/** A Creator or DNA import (`ctx.importCreatorState`, `ctx.importDNA`): the next state and the tab to open. */
export interface ImportedIdentity {
  state: EditorState
  tab: string
  message: string
}

/** `ctx.compareFrame(id)`: a preset's frame and look for the side-by-side comparison. */
export interface ComparedFrame {
  model: ReturnType<typeof import('../studio/stage.ts').keepFrame>
  look: Look
  label: string
}

/** The `ctx` `bindRuntime` (`app/runtime.ts`) reads and extends. */
export interface RuntimeHost
  extends DocumentSlice, Omit<RuntimeSlice, 'layers' | 'fitIdentity'>, Pick<StageSlice, 'stage'> {
  layers: RuntimeBlendPlan | null | undefined
  fitIdentity(follow?: boolean, s?: EditorState, options?: RuntimeFitOptions): BodyFrame
  /** The open editor tab and sub-tab (UI; phase 2 replaces them). */
  tab: string
  sub: string
  blendChoices(): [key: string, label: string][]
  compareFrame(id: string): Promise<ComparedFrame>
  importCreatorState(file: {name: string}, bytes: Uint8Array<ArrayBuffer>, kind: string): Promise<ImportedIdentity>
  importDNA(file: {name: string}, bytes: Uint8Array<ArrayBuffer>, metadata: AttachmentRef): Promise<ImportedIdentity>
}

/** `engineFor('epic')`: the runtime with the epic root. */
export type EpicRuntime = EngineRuntime & {root: EpicEngine}

/** The hair studio with the id of the wig asset it holds (`ctx.restoreAssets`). */
export type StudioWithAsset = NonNullable<Stage['figure']['studio']> & {assetId?: string | null}

/** The stage with the imported garment files by slot (`ctx.restoreAssets`). */
export type StageWithImports = Stage & {imports?: Record<string, AttachmentRef | null>}

/** The display-only garment surface of a lifted foot (`app/foot-lift.ts`): rest positions and the lift delta. */
export interface LiftSurface {
  base: Float32Array
  delta: Float32Array
  scale: number
  pose: Record<string, unknown>
}

/** The `ctx` the foot lift (`app/foot-lift.ts` `footLift`) reads. UI members are declared here; phase 2 replaces them. */
export interface FootLiftHost
  extends
    Pick<DocumentSlice, 's' | 'loading' | 'pending'>,
    Pick<RuntimeSlice, 'body'>,
    Pick<StageSlice, 'stage' | 'view' | 'crop' | 'focus'> {
  clothing: {previewSurface(surface: LiftSurface, frame: EpicFrame): void}
  motion: {readonly suspended: boolean; readonly active: boolean; stop(): void}
  dom: {references: {active: unknown}}
  footCloseUp?: {angle: FocusAngle; side: Side} | null
  refresh(): void
  error(error: unknown): void
  updateView(): void
}

/** The `ctx` stills read (`app/photo.ts`): the stage, the look and the references panel (UI). */
export interface PhotoHost extends Pick<DocumentSlice, 's'>, Pick<StageSlice, 'stage' | 'isolatedHands'> {
  dom?: {references?: {active: unknown}}
}

/** `capture` options: the longer edge in pixels, and a transparent background. */
export interface CaptureOptions {
  size?: number
  transparent?: boolean
}

/** The head control tables `restoreTab` reads (`head/catalog.ts`). */
export type HeadCatalog = Pick<typeof import('../head/catalog.ts'), 'controls' | 'expressions'>

/** The `ctx` an export reads (`app/export.ts`): the rig, Creator record and still hosts, and its own UI flags. */
export type ExportHost = RigUi &
  CreatorFilesHost &
  PhotoHost &
  Pick<DocumentSlice, 's' | 'snapshot' | 'replace' | 'saveId' | 'notify' | 'resolution'> &
  Pick<RuntimeSlice, 'runtime' | 'fitIdentity' | 'library' | 'body' | 'model' | 'activeFile'> &
  Pick<StageSlice, 'stage' | 'draw' | 'isolatedHands'> &
  Pick<MotionSlice, 'motion' | 'eyes'> & {
    /** Target bounds by control id (`ctx.bounds`). */
    bounds: Record<string, {min: number; max: number} | undefined>
    /** The dental pose the last draw showed (UI). */
    drawnDentalPose?: unknown
    /** Suspend the teeth inspection pose while exporting. */
    suspendDental?: boolean
  }

/** A wardrobe report of a GLB export (`onGarments`): the garments it kept and left out. */
export interface WardrobeReport {
  mode?: string
  included: WardrobeReportItem[]
  omitted: WardrobeReportItem[]
}

export interface WardrobeReportItem {
  name?: string
  type: string
  /** Damage marks the export could not carry. */
  inactiveMarks?: number
}

/** `measurements(ctx)`: the root, the solved frame (values keyed by control id) and the target bounds. */
export interface MeasureHost extends Pick<ExportHost, 's' | 'bounds'> {
  body: EpicEngine
  model: Omit<EpicFrame, 'values' | 'creatorValues'> & {
    values: Record<string, number>
    creatorValues?: Record<string, number>
  }
}

/** A leg or foot side (`app/foot-lift.ts`). */
export type LegSide = 'left' | 'right'

/** A reference alignment as `validateReference` reads it: the camera's limits by name. */
export type ReferenceInput = Omit<ReferenceImage, 'camera'> & {camera?: ReferenceCameraInput}

/** The `ctx` the dynamic preview bake (`app/preview-bake.ts`) reads. `dom.host` is UI; phase 2 replaces it. */
export interface PreviewBakeHost
  extends
    Pick<DocumentSlice, 's' | 'pending' | 'loading' | 'notify'>,
    Pick<RuntimeSlice, 'runtime' | 'model'>,
    Pick<StageSlice, 'stage'>,
    Pick<MotionSlice, 'motion' | 'dynamics'> {
  clothing: WardrobeSlice['clothing']
  dom: {host: HTMLElement}
}

/** The solved frame a preview bake reads: an epic frame with its head. */
export interface BakedModelHost {
  s: EditorState
  model: EpicFrame & {head: HeadFrame}
}

/** A recorded take to stream (`request(template, {take})`). */
export interface PreviewTake {
  id: string
  label?: string
  clip: PlayableClip
  body?: boolean
  face?: boolean
  voice?: boolean
}

/** `request(template, options)` of the preview bake. */
export interface PreviewRequestOptions {
  immediate?: boolean
  rebuild?: boolean
  direction?: number
  bodyOnly?: boolean
  fullTake?: boolean
  take?: PreviewTake
  automatic?: boolean
}

/** A player the bake hands to the editor: a live routine or an exact decoded preview. */
export type PreviewPlayer =
  | Awaited<ReturnType<typeof import('../motion/preview-live.ts').liveRoutine>>
  | ReturnType<typeof import('../motion/preview-cache.ts').openPreview>

/** The publication receipt of a hair lock clip (`gameHairClip`). */
export interface GameClipReceipt {
  template: string
  key: string
  scope: string | undefined
  clip: GameClip
}
