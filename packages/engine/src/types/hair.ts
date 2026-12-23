// Hair studio shapes: epic grooms, export terms, headwear, surface fit, lock refinement, wig
// fitting, import and export, strand rendering, motion preview, outfit tracking, mannequin
// thumbnails and the hair studio controller. Nothing here names a DOM-only type or imports
// `context.ts` or `stage.ts`, because worker programs reach this file.
import type {
  BufferGeometry,
  Camera,
  Color,
  Data3DTexture,
  DataTexture,
  Group,
  IUniform,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type {EpicArchive, EngineRoot} from './engine.ts'
import type {EpicFrame, MotionPreviewOverlay} from './frame.ts'
import type {IndexArray, Vec3Buffer} from './geometry.ts'
import type {EditorState, FitRecord, Groom, Look} from './state.ts'
import type {Binder, Deform, ScalpRadius} from './portrait.ts'
import type {LockSessionStatus, PreparedLockBake} from './hair-locks.ts'
import type {LockSolverSnapshot} from './hair-lock-render.ts'
import type {ContactField, DetailUniforms, HairFibers, LockGroup, ScalpField} from './strands.ts'

// ---------------------------------------------------------------------------------------------
// Epic grooms (`epic-grooms.ts`)

/** Decoded binary MetaHuman groom (`decodeEpicGroom`). */
export interface EpicGroomData {
  src: Float32Array
  fibers: Float32Array
  links: Uint16Array
  widths: Uint8Array
  anchors: Uint16Array
}

/** Loaded MetaHuman groom returned by `epicGroom(cut)`. */
export interface EpicGroom extends EpicGroomData {
  cut: string
  closeCrop: boolean
}

/** Default groom settings for an Epic groom (`epicSettings`). */
export interface EpicGroomSettings {
  density: number
  renderMode: 'strands'
  clump: number
  frizz: number
  width: number
  hold: number
  gloss: number
}

/** An installed Epic groom entry (`installedGrooms`). */
export interface InstalledEpicGroom {
  name: string
  color: string
  hold: number
  width: number
  cut: string
  id: string
  thumb: string
}

/** One entry of `setup/epic-grooms.json`. */
export interface EpicCatalogEntry {
  name: string
  color: string
  hold: number
  width: number
}

/** Head shape with anchor buffer passed to root binders. */
export interface RootBindHead {
  anchor: Vec3Buffer
}

// ---------------------------------------------------------------------------------------------
// Export terms (`export-terms.ts`)

/** Source terms resolved for a hair export (`sourceTerms`). */
export interface HairExportTerms {
  confirm: () => boolean | Promise<boolean>
  notice: string
}

/** Minimal catalog item slice read from `setup/content-catalog.mjs`. */
export interface ContentCatalogItem {
  kind: string
  title: string
  strandSha256?: string
}

// ---------------------------------------------------------------------------------------------
// Headwear (`headwear.ts`)

/** Beanie cuff fit parameters (`fitHeadwear`). */
export interface HeadwearFit {
  tilt: number
  height: number
  ease: number
}

// ---------------------------------------------------------------------------------------------
// Surface fit (`fit-surface.ts`)

/** One collision mesh layer passed to `surfaceFit` and contact fields. */
export interface SurfaceLayer {
  positions: Float32Array
  index: IndexArray
  anchor?: Vec3Buffer
}

/** Cached rest-surface snapshot returned by `surfaceFit`. */
export interface SurfaceFit {
  matrix: number[]
  inverse: number[]
  layers: {positions: Float32Array; index: IndexArray}[]
}

// ---------------------------------------------------------------------------------------------
// Lock refinement (`lock-refine.ts`)

/** `[guideId, gather %, bend %, tip stagger mm]`. */
export type RefinementRow = [id: number, gather: number, bend: number, tip: number]

/** A `'Refine'` edit entry in `groom.edits`. */
export interface RefineEdit {
  op: 'Refine'
  locks: RefinementRow[]
  [key: string]: unknown
}

/** A `'Shape'` edit entry in `groom.edits`. */
export interface ShapeEdit {
  op: 'Shape'
  hits: [number, ...number[]][]
  [key: string]: unknown
}

/** Collection of guide ids passed to `setRefinement` (`Set<number>` or `number[]`). */
export type GuideIdCollection = Iterable<number> & {size?: number; length?: number}

// ---------------------------------------------------------------------------------------------
// Mesh solver (`mesh-solve.ts`)

/** Mesh payload sent to the isolated hair solver worker/window. */
export interface MeshSolveInput {
  positions: Float32Array
  indices: Int32Array
  vertexCount: number
  triangleCount: number
  baseColorLinear: number[]
  triangleUv?: Float32Array
  baseColorTex?: {width: number; height: number; rgba8: Uint8Array}
}

/** Parameters sent to the isolated hair solver. */
export interface MeshSolveParams {
  frontAxis: number
  partingMode: number
  seed: number
  strandCount: number
  pointsPerCurve: number
  flowPrecision: number
  rootRadiusMm: number
  tipRadiusMm: number
  volumeLoft: number
  headClearanceMm: number
  threadMode: string
}

/** Messages received from the isolated hair solver. */
export type MeshSolveMessage =
  | {type: 'ready'}
  | {type: 'progress'; percent: number}
  | {type: 'done'; groom: unknown}
  | {type: 'error'; error: string}

// ---------------------------------------------------------------------------------------------
// Wig fitting & import/export (`wig-fit.ts`, `import.ts`)

/** Mesh input to `wigFit`. */
export interface WigMeshInput {
  positions: ArrayLike<number>
  indices: ArrayLike<number>
}

/** Fitted wig slider placement returned by `wigFit`. */
export interface WigFit {
  scale: number
  x: number
  y: number
  z: number
  yaw: number
}

/** Internal scored candidate during `wigFit` search. */
export interface WigScored {
  score: number
  x: number
  y: number
  z: number
  r: number
  blocked: number
  hits: number
}

/** Packed flow map carried by HAI3/HAI4 wig assets. */
export interface FlowMapData {
  width: number
  height: number
  uv: Uint16Array
  gray: Uint8Array
  coverage?: Uint8Array
}

/** Wig placement and solve parameters (`groom.fit`). */
export interface WigFitSettings {
  scale: number
  height: number
  depth: number
  x: number
  y: number
  z: number
  pitch: number
  yaw: number
  parting: number
  follow: boolean
  comb: boolean
  bangs: boolean
  hairline?: number
  drape?: number
  sweep?: number
  longLocks?: boolean
  [key: string]: unknown
}

/** Decoded wig mesh asset (HAI1–HAI4). */
export interface WigAsset {
  strandOnly?: false
  positions: Float32Array
  indices: Uint32Array
  src?: Float32Array
  fibers?: Float32Array
  guideLockId?: Int32Array
  renderLockId?: Int32Array
  links?: Uint16Array
  flowMap?: FlowMapData
  widths?: Uint8Array
  follicleIds?: undefined
}

/** Decoded strand-only asset (HAI5). */
export interface StrandOnlyAsset {
  strandOnly: true
  src: Float32Array
  fibers: Float32Array
  follicleIds: Uint32Array
  guideLockId?: Int32Array
  renderLockId?: Int32Array
  links: Uint16Array
  positions?: undefined
  indices?: undefined
  flowMap?: undefined
  widths?: undefined
}

/** Union of decoded custom hair assets (`decodeAsset` / `encodeAsset`). */
export type HairAsset = WigAsset | StrandOnlyAsset

/** Typed arrays serialized in HAI1–HAI5 hair assets. */
export type HairTypedArray = Float32Array | Uint32Array | Int32Array | Uint16Array | Uint8Array

/** Constructor for a serialized hair typed array. */
export interface HairTypedArrayCtor<T extends HairTypedArray = HairTypedArray> {
  new (buffer: ArrayBuffer, byteOffset: number, length: number): T
  readonly BYTES_PER_ELEMENT: number
}

/** Solved curves returned by `solve(...)` and consumed by `finishSolve(...)`. */
export interface SolvedCurves {
  src: Float32Array
  fibers: Float32Array
  links: Uint16Array
  guideLockId?: Int32Array
  renderLockId?: Int32Array
  widths?: Uint8Array
}

/** Extended groom settings fields used by hair-studio modules (narrowed over `state.ts` `Groom`). */
export interface StudioGroom extends Groom {
  gray?: number
  fit?: WigFitSettings
  wire?: boolean
  endHeight?: number
  tipVariation?: number
  taper?: number
  strandDepth?: number
  tipFullness?: number
  rootFade?: number
  strandChroma?: number
  rootOffsets?: number[]
  guideWidths?: number[]
  lockGroups?: LockGroup[]
}

/** Look with optional headwear cover and body-editing flag. */
export type HairLook = Look & {
  groom?: StudioGroom
  hairCover?: HeadwearFit | null
  bodyEditing?: boolean
}

// ---------------------------------------------------------------------------------------------
// Strand rendering (`render.ts`) & hair studio (`index.ts`)

/** Styled guide curves (`curves.ts` `style`). */
export interface StyledGroom {
  out: Float32Array
  holds: Float32Array
  [key: string]: unknown
}

/** Generated follower fibers (`curves.ts` `children`). */
export type StrandFibers = HairFibers

/** Spherical scalp distance field (`scalp-field.ts` `scalpField`) and the 3D body/garment
 * signed-distance contact field (`contact.ts` `contactField`). */
export type {ContactField, ScalpField}

/** Base preset or custom groom data held by `hairStudio` and passed to `strands`. */
export interface HairBase {
  cut: string
  src: Float32Array
  fibers?: Float32Array
  links?: Uint16Array
  widths?: Uint8Array
  anchors?: Uint16Array
  follicleIds?: Uint32Array
  guideLockId?: Int32Array
  renderLockId?: Int32Array
  closeCrop?: boolean
  strandOnly?: boolean
  grown?: boolean
  recipe?: string | undefined
  waves?: Float32Array
  guideWaves?: Float32Array
  skull?: (azimuth: number, latitude: number) => number
  wispStart?: number
  roots?: Float32Array
  bindFibers?: HairDeform
  fiberRoots?: Float32Array
  prev?: Float32Array
  endHeight?: number
  tipVariation?: number
  [key: string]: unknown
}

/** Viewport callbacks passed by `hairStudio` to `strands`. */
export interface StrandViewport {
  body: () => {positions: Float32Array; index: IndexArray; inverse: number[]} | null | undefined
  render: () => void
}

/** Span/ribbon sorting function returned by `makeOrder` inside `render.ts`. */
export interface StrandOrderHandle {
  (
    wide: boolean,
    direction?: Vector3 | null,
    delta?: Float32Array | null,
    offsets?: Uint8Array | null,
    slots?: Uint32Array | null,
  ): void
  dispose?: () => void
  subdivisions?: {choices: Uint16Array; spans: number}
}

/** Uniform bag of the strand `ShaderMaterial` (`render.ts`), with `detailUniforms()` merged in. */
export type StrandUniforms = DetailUniforms &
  Record<string, IUniform<unknown>> & {
    useTaper: IUniform<boolean>
    offsetMode: IUniform<number>
    offsets: IUniform<DataTexture>
    slotMap: IUniform<DataTexture>
    bodyField: IUniform<Data3DTexture>
    fieldOrigin: IUniform<Vector3>
    fieldSize: IUniform<Vector3>
    skinRadius: IUniform<DataTexture>
    skinOrigin: IUniform<Vector3>
    viewportHeight: IUniform<number>
    motion: IUniform<DataTexture>
    tint: IUniform<Color>
    accent: IUniform<Color>
    finish: IUniform<Vector4>
    sun: IUniform<Vector3>
    power: IUniform<number>
    spanIndices: IUniform<DataTexture>
    moving: IUniform<boolean>
    hairCover: IUniform<Vector4>
    centers?: IUniform<DataTexture | null>
    wide?: IUniform<boolean>
    orderedSpans: IUniform<DataTexture>
    fiberInfo: IUniform<DataTexture>
    rootDye: IUniform<Color>
    rootFeather: IUniform<number>
    shadowDepth: IUniform<number>
    tipFullness: IUniform<number>
    rootFade: IUniform<number>
    chromaResponse: IUniform<Vector2>
  }

/** Motion preview sample passed to `prepareOrder`. */
export interface OrderSample {
  positions: Float32Array[]
  motion?: Float32Array
  contact?: Uint8Array | null
}

/** Return value of `strands(...)` (`render.ts`). */
export interface StrandView {
  fibers: StrandFibers
  mesh: Mesh<BufferGeometry, ShaderMaterial>
  guides: LineSegments
  motion: DataTexture
  guidePose?: Float32Array
  resetMotion(): void
  paint(p: ArrayLike<number>): void
  update(look: HairLook, dynamic?: boolean): void
  useContact(data?: Uint8Array | null, slots?: Uint32Array | null, key?: unknown): void
  useSurface(field: ContactField): void
  prepareOrder(world: Matrix4, sample: OrderSample, slots?: Uint32Array | null): unknown
  suspend(): boolean
  resume(): boolean
  withPortraitOrder<R>(camera: Camera, still: Float32Array, draw: () => R): R
  readonly orderStats: unknown
  readonly canReduce: boolean
  readonly reduced: boolean
  readonly refining: boolean
  readonly suspended: boolean
  dispose(): void
}

/** Extended motion preview overlay fields read by `hair-studio/index.ts`. */
export interface HairMotionPreview extends MotionPreviewOverlay {
  motion?: Float32Array
  fan?: unknown
  supportA?: unknown
  supportB?: unknown
  supportMix?: number
  contact?: Uint8Array
  strandOrder?: unknown
}

/** Frame input accepted by `hairStudio.update`, `fitMotion`, `prepareMotion` and `bakeInput`. */
export type HairStudioFrame = Pick<
  EpicFrame,
  'positions' | 'head' | 'rest' | 'loadPreview' | 'hairPlayback' | 'routinePreview'
> & {
  preview?: HairMotionPreview
}

/** Body archive fields read by `hairStudio`. */
export type HairStudioBody = Pick<EpicArchive, 'anchor' | 'triangles'>

/** Return value of `hairStudio(body, parent)` (`index.ts`). */
export interface HairStudioApi {
  root: Group
  render?: (shadows?: boolean) => void
  assetId?: string
  wornLayers?: (frame: HairStudioFrame) => SurfaceLayer[]
  update(m: HairStudioFrame, appearance: HairLook, visible?: boolean): void
  shake(pulse?: boolean, kick?: number[], background?: boolean): void
  stop(): void
  display(v?: string): void
  prepareMotion(frame: HairStudioFrame, settings: StudioGroom): Promise<unknown> | undefined
  bakeInput(frame: HairStudioFrame, settings: StudioGroom): HairBakeInput
  ensureLocks(options?: {rebuild?: boolean}): Promise<unknown>
  prepareOrder(sample: OrderSample, slots?: Uint32Array | null): unknown
  watchLocks: (fn: (status: LockSessionStatus & {generating?: boolean}) => void, signal?: AbortSignal) => void
  readonly lockStatus: LockSessionStatus
  readonly locks: PreparedLockBake | null | undefined
  readonly hybrid: unknown
  brush(active: boolean): void
  dispose(): void
  attach(id: string | undefined, bytes: ArrayBuffer | ArrayBufferView | null | undefined): void
  refresh(): void
  refit(): void
  readonly scalpRadius: ScalpRadius
  readonly contact: ContactField | null | undefined
  readonly scalp: ScalpField | null | undefined
  readonly stats: unknown
  readonly source: Mesh<BufferGeometry, MeshStandardMaterial> | null | undefined
  readonly view: StrandView | null | undefined
  readonly asset: HairAsset | null | undefined
  readonly styled: StyledGroom | null | undefined
  readonly base: HairBase | null | undefined
  readonly colliders: unknown
  readonly mode: string
  readonly simulation: unknown
  readonly settling: boolean
}

/** Result of `hairStudio.bakeInput(...)`. */
export type HairBakeInput =
  | {settings: StudioGroom; rig: unknown; lockKey: unknown; scale: number}
  | {
      settings: StudioGroom
      src: Float32Array | null
      scale: number
      rest: Float32Array
      fibers: {out: Float32Array; ids: Uint16Array; times: Float32Array | null | undefined}
    }

// ---------------------------------------------------------------------------------------------
// Motion preview (`preview.ts`)

/** Body fields read by `previewHair`, `fitHairLoop`, `fitLoopJoin`. */
export type PreviewHairBody = Pick<EpicArchive, 'anchor' | 'triangles'>

/** Groom config passed to `previewHair`, `fitHairLoop`, `fitLoopJoin`. */
export interface PreviewHairConfig {
  settings?: StudioGroom
  src?: unknown
  rest?: unknown
  rig?: unknown
  fibers?: {out: Float32Array; ids: ArrayLike<number>; times?: unknown} | null
}

/** One posed frame passed to `previewHair(...)(frame, time, layers)`. */
export interface PreviewHairFrame {
  positions: Float32Array
  joints?: Float32Array
  head?: RootBindHead | null
}

/** Checkpoint snapshot of a lock preview solver. */
export interface HairPreviewSnapshot {
  first: boolean
  lastTime: number | undefined
  carry: number
  previous: number[]
  center: number[]
  velocity: number[]
  omega: number[]
  state: LockSolverSnapshot
}

/** Callable advance function returned by `previewHair(...)`. */
export interface HairPreviewAdvance {
  (frame: PreviewHairFrame, time: number, layers?: SurfaceLayer[]): Float32Array
  delta: Float32Array
  stats?: unknown
  support: () => Uint8Array | undefined
  fan?: () => Uint8Array
  prime?: (frame: PreviewHairFrame, layers: SurfaceLayer[]) => void
  snapshot: () => HairPreviewSnapshot
  // A method, so a stepper may narrow the snapshot it accepts.
  restore(s: unknown): void
  contacts: (fibers: {out: Float32Array; ids: ArrayLike<number>; times?: unknown}) => Uint32Array
}

/** One motion sample updated in place by `fitHairLoop` / `fitLoopJoin`. */
export interface PreviewHairSample {
  /** Layout index assigned by `joinSections` before hair fitting. */
  id?: number
  positions: Float32Array[]
  joints: Float32Array
  motion?: Float32Array
  support?: Uint8Array
  fan?: Uint8Array
  contact?: Uint32Array
  contactSize?: number
  joinContacts?: (Uint32Array | null | undefined)[]
}

/** Per-sample garment mesh layout table passed to `fitHairLoop` / `fitLoopJoin`. */
export interface PreviewLayout {
  meshes: {index: IndexArray}[]
}

// ---------------------------------------------------------------------------------------------
// Fitted outfit (`outfit.ts`)

/** Saved cloth drape snapshot held on a garment layer or saved project. */
export interface ClothFitSnapshot {
  id: string
  preview?: FitRecord | null
  pose?: Float32Array
  [key: string]: unknown
}

/** Garment layer record in `clothing/workspace.ts`. */
export interface OutfitRecord {
  instance: {
    group: Group
    rest?: {snapshot(): Omit<ClothFitSnapshot, 'id'> & {id?: string}; apply(fit: unknown): void}
    cloth?: unknown
    dispose(): void
    update: (...args: unknown[]) => unknown
  }
}

/** Cached static outfit snapshot held inside `fittedOutfit`. */
export interface SavedOutfit {
  key: string
  rest: unknown
  layers: SurfaceLayer[]
  fits?: ClothFitSnapshot[]
}

/** Frame slice read by `fittedOutfit`. */
export interface OutfitFrame {
  rotations?: Float32Array
  joints?: Float32Array
  rest?: unknown
  preview?: unknown
  loadPreview?: boolean
  hairPlayback?: boolean
}

/** Saved project entry slice read by `fittedOutfit`. */
export interface OutfitSavedProject {
  id: string
  cloth?: {id: string; preview?: unknown}[]
}

/** Narrow context slice read by `fittedOutfit`. */
export interface OutfitContext {
  s: EditorState
  saved: OutfitSavedProject[]
  saveId: string | undefined
  runtime: {root: EngineRoot}
  motion: {active: boolean; dynamic?: boolean}
}

// ---------------------------------------------------------------------------------------------
// Baking & export (`bake.ts`)

/** Supported hair bake/export types. */
export type HairBakeType = 'game' | 'glb' | 'abc' | 'motion' | 'style' | 'workspace' | 'live' | string

/** Options passed to `bake(ctx, type, options)`. */
export interface HairBakeOptions {
  onProgress?: (message: string) => void
  signal?: AbortSignal
  target?: string
  animation?: string
}

/** `style.json` recipe written by `bake(...)`. */
export interface HairRecipe {
  version: number
  color: string
  groom: StudioGroom
  space: string
  samples: number
  clip?: {frames: number; fps: number; layout: string}
  colliders?: unknown
  contact?: {size: number[]; origin: number[]; cell: number; layout: string; zero: number; metersPerUnit: number}
}

/** Decoded `.hair` archive returned by `readStyle`. */
export interface ReadHairStyle {
  version: 1
  color: string
  groom: StudioGroom
  asset: Uint8Array | undefined
  [key: string]: unknown
}

/** Fitted card mesh returned by `locks/game.ts` `staticMesh`. */
export type DisposableHairMesh = Mesh & {dispose(): void}

/** Re-export of the portrait types the hair studio uses. */
export type HairBinder = Binder
export type HairDeform = Deform
