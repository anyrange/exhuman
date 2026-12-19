// Batch B24 (clothing: wardrobe, drape, cloth, library, export): the wardrobe store, the cloth
// contact trees and solvers, drapes and bakes, the garment library and its workers, jewelry and the
// garment export. Types only. Worker modules reach this file: it names no DOM-only type and imports
// neither types/context.ts nor types/stage.ts.
import type {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Frustum,
  Group,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from 'three'
import type {WardrobeBody} from './B05.ts'
import type {BandLoad, EdgePin, ElasticEdge} from './B04.ts'
import type {AccessoryDesign, CutFrame, LayerTree, PanelMesh, PatternLayout, SandBuilder, SheetSpan} from './B23.ts'
import type {IndexArray} from './geometry.ts'
import type {BindFrame, BindReference} from './B22.ts'
import type {TapePoint} from './B01.ts'
import type {FabricPhysics, GarmentContact, GarmentDamage, GarmentFit, GarmentItem} from './state.ts'

// ---------------------------------------------------------------------------------------------
// Contact trees (`cloth-contact.ts`)

/** A triangle set a contact tree is built over: the body skin or a garment layer. */
export interface TreeSurface {
  positions: Float32Array
  indices: ArrayLike<number>
  /** Skin trees remember the last positions to refit only the moved leaves. */
  skin?: boolean
}

/**
 * A refittable triangle tree. `closest` and `sweep` leave their result on the tree: the face, its
 * barycentric `u`, `v`, the unit normal, the offset from the face to the query and the lift to slide.
 */
export interface TriangleTree extends LayerTree {
  closest(x: number, y: number, z: number, limit: number, exclude?: ReadonlySet<number> | null): boolean
  sweep(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    margin: number,
    supportNormal?: Vector3 | null,
  ): number
  positions: Float32Array
  triangles: ArrayLike<number>
  count: number
  face: number
  u: number
  v: number
  slide: number
}

/** A surface `layerTree` accepts: a garment layer or a toe patch, whose arrays exist by the first query. */
export interface LayerSurface {
  positions?: Float32Array
  indices?: ArrayLike<number>
  skin?: boolean
}

/** The skin collider of a posed body (`bodyColliders`). */
export interface SkinCollider extends TreeSurface {
  skin: true
  tree: TriangleTree
}

/** The frame `bodyColliders` reads: the posed positions, or a refined contact patch. */
export interface ColliderFrame {
  positions?: ArrayLike<number>
  refinement?: {positions: Float32Array; triangles?: ArrayLike<number>} | null
}

/** A local skin collider around a grip (`gripCollider`). */
export interface GripSkin extends TreeSurface {
  bounds: Box3
  /** Per vertex: the planes every excluded triangle lies beyond. */
  planes: Uint8Array
  /** The body triangles it was cut from. */
  index: ArrayLike<number>
  indices: Uint32Array
  tree?: TriangleTree
}

// ---------------------------------------------------------------------------------------------
// Preview patches (`preview-patches.ts`)

/** A simplified index list of a preview patch and its absolute error in metres. */
export interface PatchLevel {
  list: IndexArray
  error: number
}

/** A run of at most 2048 triangles of one material, with its bounding sphere and simplified levels. */
export interface PreviewPatch {
  start: number
  count: number
  materialIndex: number | undefined
  levels: PatchLevel[]
  /** The level the camera last chose: -1 the master list, -2 outside the view. */
  level?: number
  /** The bounding sphere; absent on patches too small to simplify. */
  x?: number
  y?: number
  z?: number
  radius?: number
}

/** The constructor of an index array of the same type. */
export type IndexArrayConstructor = new (length: number) => IndexArray

// ---------------------------------------------------------------------------------------------
// Stretch cuts and the garment library (`stretch-fit.ts`, `library-fit.ts`)

/** The body a stretch cut reads: the joint names and the welded triangles. */
export type CutBody = Pick<WardrobeBody, 'jointNames' | 'triangles'>

/** The fitting frame of a stretch cut: posed positions and joints, stature and tape samples. */
export type StretchFrame = Pick<CutFrame, 'positions' | 'joints' | 'stature' | 'samples'>

/** A cut of a stretch garment: adds its panels to the builder. `settle` fills the occlusion before the finishing reads it. */
export type PanelCut = (
  b: SandBuilder,
  body: CutBody,
  frame: StretchFrame,
  item: Pick<GarmentItem, 'type' | 'regions'>,
) => void

/** A finished stretch cut, with the contact shading of each vertex when its cut writes one. */
export type StretchCut = PanelMesh & {occlusion?: Float32Array}

/** The fitting session of the garment library: the body, its rest frame, the posed frame and the support triangles. */
export interface LibrarySession {
  body: CutBody
  /** The fitting pose (`RefSnapshot`) and the posed frame (`PoseSnapshot`) that binds to it. */
  ref: StretchFrame & BindReference
  frame: StretchFrame & BindFrame
  support: {triangles: ArrayLike<number>}
}

/** A message to the library fit worker (`LibraryFitRequest` with the session and item read field by field). */
export interface LibraryFitMessage {
  session: Omit<LibrarySession, 'support'> | null
  item: Pick<GarmentItem, 'type' | 'regions'>
  positions: Float32Array | undefined
  stretch: boolean
}

/** A message to the stretch worker (`StretchWorkerRequest` read with the cut's own types). */
export interface StretchMessage {
  body: CutBody
  ref: StretchFrame
  item: Pick<GarmentItem, 'type' | 'regions'>
}

/** The members of a night design (`night.ts` `nightDesigns`) the wardrobe, cuts and library read. */
export interface NightDesign {
  cut: PanelCut
  /** The default regions of the design. */
  regions: Record<
    string,
    {
      name: string
      fabric: string
      color?: string
      fit?: GarmentFit
      physical?: Partial<FabricPhysics>
      material?: unknown
    }
  >
  /** Extra clearance from the body, metres. */
  clearance?: number
  /** Moves the cut from the rest frame into the posed frame. */
  pose?: (
    cut: StretchCut,
    ref: StretchFrame,
    frame: StretchFrame,
    body: CutBody,
    out: Float32Array,
    item: Pick<GarmentItem, 'type' | 'regions'>,
  ) => void
}

// ---------------------------------------------------------------------------------------------
// Cloth services, bakes and the solve cache (`cloth-host.ts`, `bake-request.ts`, `solve-cache.ts`)

/** `globalThis` with the page's `localStorage`, which workers lack. */
export interface StorageGlobal {
  localStorage?: {getItem(key: string): string | null; setItem(key: string, value: string): void}
}

/** The run statistics a cloth service reports with a solve; the cache adds `cached` and `originalSeconds`. */
export interface SolveStats {
  backend?: string | null
  optimizer?: string | null
  seconds?: number
  originalSeconds?: number
  cached?: boolean
  /** Per knit panel: the optimizer that ran it. */
  knit?: {optimizer?: string | null}[]
  meanMovementMm?: number
  [field: string]: unknown
}

/** One line of a cloth service: progress, an error, or the result (encoded motion or positions). */
export interface BakeMessage {
  progress?: number | null
  error?: string
  result?: string
  positions?: number[]
  stats?: SolveStats
}

/** A cached result row: the JSON of a solve and its digest. */
export interface SolveRow {
  data: string
  hash: string
}

/** An index row of the solve cache, for eviction. */
export interface SolveIndexRow {
  key: string
  bytes: number
  saved: number
}

// ---------------------------------------------------------------------------------------------
// The NeDO garment solver (`nedo.ts`)

/** One garment of a NeDO packet: its pattern, its particle poses per frame, its fabric and extra pins. */
export interface GarmentPart {
  pattern: PatternLayout
  poses: ArrayLike<number>[]
  item: Pick<GarmentItem, 'regions'>
  extra?: number[]
}

/** The wire packet of the NeDO garment solver: welded particles, fabric, pins and the body trajectory (base64). */
export interface GarmentInput {
  count: number
  indices: number[]
  pins: number[]
  bodyIndices: number[]
  fabric: number[]
  body: string
  positions: string
  targets: string
  folds?: unknown[]
  tacks?: unknown[]
}

/** A NeDO packet and, per garment, the welded particle of each pattern vertex. */
export interface GarmentPacket {
  input: GarmentInput
  maps: Int32Array[]
}

// ---------------------------------------------------------------------------------------------
// Drapes (`drape.ts`)

/** A saved cloth bake: the drape key, the joint rotations it was baked at and the base64 int16 offsets (0.01 mm). */
export interface SavedDrape {
  version: 1
  key: string
  rotations: number[]
  offsets: string
}

// ---------------------------------------------------------------------------------------------
// The wardrobe store (`wardrobe.ts`)

/** A fabric preset: its display name, its shader and its physical settings. */
export interface FabricSwatch {
  name: string
  shader: string
  physical: FabricPhysics
}

/** The optional settings of a new region (`region`). */
export interface RegionOptions {
  color?: string | undefined
  opacity?: number | undefined
  fit?: GarmentFit
  contact?: Partial<GarmentContact>
  damage?: Partial<GarmentDamage>
}

/** The fields a new or loaded garment may carry: unvalidated input, checked field by field. */
export interface GarmentOptions {
  id?: unknown
  name?: unknown
  visible?: unknown
  side?: unknown
  digit?: unknown
  preset?: unknown
  fitVersion?: unknown
  regions?: unknown
  drape?: unknown
  pattern?: unknown
  region?: unknown
  accessory?: unknown
  damageProfile?: unknown
  damageBake?: unknown
}

// ---------------------------------------------------------------------------------------------
// Jewelry (`jewelry-design.ts`, `jewelry-shadow.ts`, `jewelry.ts`)

/** A flat pattern polyline of a jewelry strip, in pattern millimetres. */
export type StripPath = readonly (readonly number[])[]

/** Receives each strip of a jewelry pattern: a band (`band` is its index) or a drawn path. */
export type StripSink = (
  path: StripPath,
  width: number,
  closed: boolean | undefined,
  lift?: number,
  band?: number,
) => void

/** A swept jewelry design: points (angle, height, radial lift) and their faces, before bending. */
export interface JewelrySweep {
  points: [number, number, number][]
  faces: number[]
  roundness: number
  span: number
}

/** The contact shading of a band stack: its strength and its height and gap in pattern units. `key` names its atlas tile. */
export interface BandShadow {
  key?: string
  strength: number
  height: number
  gap: number
}

/** A design in the jewelry contact atlas, with the band shading of the piece that wears it. */
export type ShadowDesign = AccessoryDesign & {bandShadow?: BandShadow | null; contactShade?: number}

/** The fit settings of a jewelry piece (the accessory design's `fit`). */
export type JewelryFit = AccessoryDesign['fit']

/** A worn jewelry item: its accessory recipe is validated (`readAccessory`). */
export type JewelryItem = GarmentItem & {accessory: {design: AccessoryDesign}}

/** A skin edge crossing a toe section: the edge's vertices and the crossing parameter. */
export type ToeAnchor = [number, number, number]

/** The frame a jewelry piece is fitted to; the identity model adds its rest pose. */
export interface JewelryFrame {
  positions: Float32Array
  joints: Float32Array
  rotations: Float32Array
  restPositions?: Float32Array
  restJoints?: Float32Array
  restRotations?: Float32Array
}

/** A fitted jewelry mesh (`fitJewelry` results assigned onto the mesh). */
export type JewelryPiece = Mesh<BufferGeometry, MeshStandardMaterial[]> & {
  joint: number
  projection: Matrix4
  bandShadow: BandShadow | null
  track: ((mesh: Object3D, p?: Float32Array) => void) | null
  contactShade: number
  rest?: Float32Array
  cut?: string
}

/** The group of a jewelry layer: it carries the worn design for the contact atlas. */
export type JewelryGroup = Group & {accessoryPattern?: AccessoryDesign; accessoryKey?: string}

// ---------------------------------------------------------------------------------------------
// Preview geometry (`preview-geometry.ts`)

/** Triangle counts of the studio draw: the master lists and the selected levels, and the bytes of the levels. */
export interface PreviewStats {
  master: number
  selected: number
  bytes: number
}

/** The patch state of a mesh that may draw a simplified index list in the studio view. */
export interface PreviewRecord {
  animated: boolean
  mesh?: Mesh<BufferGeometry, Material | Material[]>
  patches?: PreviewPatch[] | null
  /** The position version the patches were built for, and the last one seen. */
  version?: number
  observed?: number
  /** When a moved mesh may rebuild, in `performance.now()` milliseconds. */
  readyAt?: number
  disposed?: boolean
  bytes?: number
  update?: (camera: PreviewCamera, height: number, stats: PreviewStats, frustum: Frustum) => void
}

/** The cameras the studio draws with. */
export type PreviewCamera = PerspectiveCamera | (OrthographicCamera & {isPerspectiveCamera?: false})

/** The reply of the preview patches worker. */
export interface PreviewPatchesReply {
  error?: string
  patches: PreviewPatch[]
}

// ---------------------------------------------------------------------------------------------
// Garment contact (`contact.ts`)

/** A knit damage record saved on a garment (`damage-record.ts` `normalizeDamageBake`): its marks. */
export interface DamageBakeRecord {
  marks: DamageRecordMark[]
}

/** A saved damage mark: its kind (`opening`, `run`, …), the side and the rest-space point. */
export interface DamageRecordMark {
  kind: string
  side: string
  point: [number, number, number]
  [field: string]: unknown
}

/** A torn opening or run of a worn layer (`tearFields`, `damageRun`). */
export interface TearRun {
  kind: string
  side: string
  center: Vector3
  size: number
  width?: number
  length?: number
}

/** A grip a worn layer reports (`gripContacts`). */
export interface GarmentGrip {
  id: string | number
  center: Vector3
  side: string
  radius: number
  vector: number[]
  grip: number
}

/** The contact members of a worn layer that `prepareContacts` and `hasContacts` read. */
export interface ContactLayer {
  tearFields?(): TearRun[]
  gripContacts?(): GarmentGrip[]
  contact?(side: string, p: Vector3): number
  contactAtHole?(run: TearRun, p: Vector3): number
  elasticEdges?(): ElasticEdge[]
}

/** A pattern point the waist contact reads: a pinned point with an elastic edge. */
export interface ElasticPoint {
  pin?: unknown
  elastic?: {enabled: boolean; ratio: number; strength: number}
}

/** The elastic settings of a pattern edge. */
export interface ElasticSpec {
  enabled: boolean
  ratio: number
  strength: number
}

/** The pattern members the waist contact binds to: elastic edges and the skin anchors of the particles. */
export interface WaistPattern {
  elastic?: [number, number, ElasticSpec][]
  pinnedElastic?: Set<ElasticSpec>
  anchors?: {id: number; a: number; b: number; c: number; w: number[]}[]
}

/** A waist contact sample: a pinned elastic particle bound to a body triangle. */
export interface WaistSample extends EdgePin {
  id: number
  value: (v: ArrayLike<number>, k: number) => number
  weight: number
  load: number
}

/** A band contact before `bandLoad` binds it, or a bound load (`indentation`). */
export type BandInput = Partial<BandLoad> &
  Pick<GarmentContact, 'width' | 'depth' | 'stiffness' | 'ratio'> & {offset?: number}

// ---------------------------------------------------------------------------------------------
// Hanging sheets and wraps (`cloth-sheet.ts`, `shawl-solve.ts`)

/** How a wrapped shawl slides: the mobility at a height and facing, the slope of the sliding direction and the regions it rests on. */
export interface ShawlWrap {
  mobility: (y: number, facing: number) => number
  slope: number
  under?: string[]
}

/** A hanging panel of a couture cut: its span, its region and, for a wrap, how it slides. */
export type ClothSheetSpec = SheetSpan & {
  h: number
  closed?: boolean
  region?: string
  suspended?: boolean
  wrap?: ShawlWrap
}

/** The couture cut the sheets read: rest positions in millimetres, the pattern UVs and every sheet. */
export interface ShawlCut {
  positions: Float32Array
  uv: ArrayLike<number>
  sheets: ClothSheetSpec[]
}

/** A tension-only link of a wrap, with its flat rest length. Kind 0 warp, 1 weft, 2 shear. */
export interface ShawlLink {
  i: number
  j: number
  kind: number
  length: number
}

/** The posed spine frame a wrap slides in. */
export interface SpinePose {
  q: Quaternion
  p: Vector3
}

/** A cached support footprint of one surface. */
export interface SupportFootprint {
  depth: Float32Array
  points?: Float32Array
  extra?: number
}

// ---------------------------------------------------------------------------------------------
// Automatic rest fits (`rest-fit.ts`)

/** A drape record a rest fit chooses: a saved drape or a derived preview, with the backend that solved it. */
export type FitRecord = SavedDrape & {backend?: string | null; optimizer?: string | null}

/** The rest-fit state of a layer the queue reads and drives. */
export interface RestState {
  readonly needed: boolean
  apply(record: FitRecord): void
  skip(error?: unknown): void
}

/** A bake snapshot of a layer: stale once `valid()` is false. */
export interface BakeSnapshot {
  valid(): boolean
}

/** A worn layer the rest queue fits. */
export interface RestRecord {
  item: GarmentItem
  instance: {
    rest?: RestState | null
    pinIndices(): ArrayLike<number>
    bakeInput(): BakeSnapshot
  }
}

/** The hooks of the rest-fit queue (`restQueue`). */
export interface RestQueueOptions {
  instances(): RestRecord[]
  allowed(): boolean
  busy(): boolean
  solve(item: GarmentItem, snapshot: BakeSnapshot, signal: AbortSignal): Promise<FitRecord>
  redraw(item: GarmentItem, result: FitRecord): void
  failed(error: unknown, item: GarmentItem): void
  status?: () => void
}

// ---------------------------------------------------------------------------------------------
// Outfit presets (`atelier.ts`)

/** An accessory package (`content/accessories.ts` `accessoryPackage`). */
export type AccessoryPack = ReturnType<typeof import('../content/accessories.ts').accessoryPackage>

/** The part of the document an outfit preset edits: the wardrobe and the look's clothing switches. */
export interface OutfitState {
  wardrobe?: import('./state.ts').Wardrobe | undefined
  look: Partial<import('./state.ts').Look>
}

// ---------------------------------------------------------------------------------------------
// The garment library cache (`library-cache.ts`)

/** A fitted library piece from the worker: the cut, its base positions and the contact shading. */
export type LibraryFit = ReturnType<typeof import('../clothing/library-fit.ts').fitLibraryPiece>

/** The frame fields the library fits read. */
export type LibraryModel = Pick<
  import('./frame.ts').EpicFrame,
  'positions' | 'joints' | 'rotations' | 'seated' | 'restPositions' | 'stature' | 'samples' | 'skin'
>

/** A copied pose the cache compares the next frame with. */
export type PoseSnapshot = Pick<LibraryModel, 'positions' | 'joints' | 'rotations' | 'seated'>

/** The copied fitting pose: the snapshot plus its stature, waist tape samples and skin binding. */
export type RefSnapshot = PoseSnapshot & {
  stature: number
  samples: {4: TapePoint[] | undefined}
  skin: Pick<LibraryModel['skin'], 'offsets' | 'jointIds' | 'weights'>
}

/** The session the fitting workers share: the body, the posed frame and the fitting pose. */
export interface CacheSession {
  body: CutBody
  frame: PoseSnapshot
  ref: RefSnapshot
}

/** A queued or finished library fit. */
export interface LibraryJob {
  item: ReturnType<typeof import('../clothing/library-fit.ts').libraryPattern>
  positions: Float32Array | null
  promise: Promise<void>
  result?: LibraryFit
  complete(result?: LibraryFit): void
}

/** A fitting worker and the job it runs. */
export interface LibrarySlot<W> {
  worker: W
  job?: LibraryJob | null
  watch?: ReturnType<typeof setTimeout>
  sent?: boolean
}

// ---------------------------------------------------------------------------------------------
// The garment library cards (`library-prepare.ts`)

/** The editor members the library reads (`ctx`). `tab` and `sub` are UI members the shared context does not declare. */
export interface LibraryContext {
  s: import('./state.ts').EditorState
  tab: string
  sub: string
  loading: boolean
  stage: import('./B23.ts').ProgramStage
  model: import('./frame.ts').EpicFrame
  runtime: {root: import('./B04.ts').DynamicsBody & Pick<WardrobeBody, 'triangles' | 'jointNames'>}
  motion: {active: unknown; dynamic: unknown}
}

/** A library card: the element and the undoable edit its click runs. */
export type LibraryRecipe = () => {items: GarmentItem[]}

// ---------------------------------------------------------------------------------------------
// Inter-layer light (`layer-light.ts`)

/** A garment geometry whose attributes are plain buffers. */
export type LayerGeometry = BufferGeometry<Record<string, BufferAttribute>>

/** A drawn garment mesh with one material per group. */
export type LayerMesh = Mesh<LayerGeometry, (Material & {defines?: Record<string, unknown>})[]>

/** A shell in the light field: its points (posed, figure space), triangles, opacity per group and the layers it receives from. */
export interface LightLayer {
  slot: string
  type: string
  shift: Vector3
  opacity: number[]
  receive: boolean
  groups: {start: number; count: number; materialIndex?: number}[]
  count: number
  indices: ArrayLike<number>
  points: ArrayLike<number>
  normals: ArrayLike<number>
  box?: Box3 | undefined
  /** Motion tracks: the mesh slot in a sample, the layers it receives from and its offset in the track. */
  j?: number
  sources?: LightLayer[]
  offset?: number
  /** Live layers: the mesh, its change stamp and the attributes last written. */
  mesh?: LayerMesh
  stamp?: string
  normalAttribute?: BufferAttribute
  key?: string
  contact?: BufferAttribute
  occlusion?: BufferAttribute
}

/** A garment mesh of a motion layout (`preview-decode.ts`): its item, regions per group and draw ranges. */
export interface LayoutMesh {
  id: string
  regions: string[]
  attributes: {occlusion?: unknown}
  index: ArrayLike<number>
  groups: LightLayer['groups']
  count: number
}

// ---------------------------------------------------------------------------------------------
// Garment export (`export.ts`)

/** The four skin influences of an exported mesh. A type alias, so attribute tables fit it. */
export type SkinPair = {skinIndex: BufferAttribute; skinWeight: BufferAttribute}

/** The UV-split layout of a refinement patch (`RefinementPatch.uvLayout`): welded vertices, the split triangles and the parents of each added vertex. */
export interface UvLayout {
  base: number
  weld: ArrayLike<number>
  index: Uint32Array | Uint16Array
  parents: ArrayLike<number>
}
