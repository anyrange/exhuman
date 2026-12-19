// Batch B23 (clothing: cuts and definitions): the garment templates, the tailored panel builder and
// the jacket, sweater and sand cuts, the loose and suspended sheets, the Z-fabric and Z-mod
// importers and the garment test hooks. Types only.
import type {BufferGeometry, Camera, Material, Object3D, Quaternion, Scene, Vector3, WebGLRenderer} from 'three'
import type {WardrobeBody} from './B05.ts'
import type {EpicFrame} from './frame.ts'
import type {EditorState, GarmentFit, GarmentItem, Look, Wardrobe} from './state.ts'

// ---------------------------------------------------------------------------------------------
// Templates (`definitions.ts`)

/** A garment template: how a type is cut, dressed and edited. Jewelry templates add their design. */
export interface GarmentTemplate {
  name: string
  fabric: string
  surface: string
  slot?: string
  /** The studio mesh the garment covers (`underLayer` hides it). */
  coverage?: 'meshTop' | 'meshShorts' | 'fittedStockings' | 'dress'
  fitted?: boolean
  stretchFit?: boolean
  draped?: boolean
  side?: string
  contact?: string
  damage?: readonly string[]
  slide?: boolean
  color?: string
  /** Rings and toe rings: the default digit. */
  digit?: string
}

/** A design of the included accessory package (`content/accessories.ts`). */
export type AccessoryDesign = ReturnType<typeof import('../content/accessories.ts').accessoryPackage>['designs'][number]

/** The coverage flags `underLayer` adds to the look. `hairCover` is the beanie's fit. */
export interface CoverFlags {
  meshTop: boolean
  meshShorts: boolean
  fittedStockings: boolean
  closedFootwear?: boolean
  hairCover?: GarmentFit
}

/** The look fields `underLayer` reads and writes. */
export type CoverLook = Partial<Pick<Look, 'clothing' | 'stockings'> & CoverFlags>

// ---------------------------------------------------------------------------------------------
// Tailored panels (`jacket-builder.ts`)

/** The frame a tailored cut reads: the posed surface and joints, the stature and the tape samples. */
export type CutFrame = Pick<
  EpicFrame,
  'positions' | 'joints' | 'rotations' | 'stature' | 'samples' | 'restPositions' | 'restJoints'
>

/** A point a panel vertex is made from: a vector or `[x, y, z]`. */
export type PanelPoint = Vector3 | (ArrayLike<number> & {isVector3?: undefined})

/** A run of the index buffer drawn with one region's material. */
export interface PanelGroup {
  name: string
  start: number
  count: number
}

/** A finished tailored panel (`jacketBuilder(...).finish()`). */
export interface PanelMesh {
  positions: Float32Array
  uv: Float32Array
  indices: Uint32Array
  regions: string[]
  groups: PanelGroup[]
}

/**
 * The tailored panel builder (`jacketBuilder`). The cuts add the optional members: the hem, neck
 * and front surface heights, the armhole seam and the per-vertex occlusion of the sand pieces.
 */
export interface PanelBuilder {
  waist: number
  scale: number
  positions: number[]
  uv: number[]
  regions: string[]
  vertex(region: string, xyz: PanelPoint, u?: number, v?: number): number
  tri(a: number, b: number, c: number): void
  quad(a: number, b: number, c: number, d: number): void
  finish(): PanelMesh
  /** World height of the hem at `x`. */
  hem?: (x: number, back?: boolean) => number
  /** World height of the neckline at `x` (jacket). */
  neckY?: (x: number, back?: boolean) => number
  /** World depth of the front or back face at `x`, `y` (jacket). */
  surface?: (x: number, y: number, back?: boolean) => number
  /** A point of the armhole seam: `sign` picks the side, `t` runs from the underarm to the shoulder. */
  armhole?: (sign: number, t: number, back?: boolean) => number[]
  /** Contact shading per vertex, 0..1 (sand pieces). */
  occlusion?: number[]
}

/** A builder of the sand pieces, whose finishing writes the occlusion of every vertex. */
export type SandBuilder = PanelBuilder & {occlusion: number[]}

/** The fit controls a cut reads (`GarmentFit` without the switches, which the cuts never read). */
export type CutFit = Record<string, number>

/** The regions of a garment item as the cuts read them. */
export type CutRegions = Record<string, {fit: CutFit}>

// ---------------------------------------------------------------------------------------------
// Sand finishing (`sand-finish.ts`)

/** A point of a finished edge: the position and the outward surface normal. */
export interface EdgePoint {
  p: Vector3
  normal: Vector3
}

/** A sewn grid point shared by the panels that meet there (`settle`). */
export interface SeamNode {
  p: Vector3
  edges: Vector3[]
  normal: Vector3
  weight: number
  fold: number
  count: number
}

/** A vertex of a sampled panel grid. `node` and `normal` are set when `settle` sews the panels. */
export interface GridVertex extends EdgePoint {
  id: number
  v: number
  node: SeamNode
}

/** A panel sampled by `grid`: rows of vertices plus the winding and the fitting hooks. */
export type GridRows = GridVertex[][] & {
  flip?: boolean
  /** The front panels of the sand shorts. */
  front?: boolean
  /** How firmly the grid point at `u`, `v` is pulled onto the body, 0..1. */
  fitWeight?: (u: number, v: number) => number
  /** The tension fold at `u`, `v`, in millimetres along the normal. */
  fold?: (u: number, v: number, p: Vector3) => number
}

/** Samples a panel grid point: `u`, `v` in 0..1 and the integer column and row. */
export type GridSample = (u: number, v: number, i: number, j: number) => Vector3

/** The body contact query `settle` projects onto: the nearest point's offset and normal. */
export interface ContactTree {
  closest(x: number, y: number, z: number, radius: number, skip?: null): unknown
  dx: number
  dy: number
  dz: number
  nx: number
  ny: number
  nz: number
}

// ---------------------------------------------------------------------------------------------
// Stockings (`ankle-strain.ts`, `toe-envelope.ts`)

/** The stocking shell `ankleStrain` measures (`fitted.ts`): rest positions, faces and live attributes. */
export interface AnkleShell {
  ref: ArrayLike<number>
  restFaces: ArrayLike<number>
  baseVertex: ArrayLike<number>
  attrs: {position: Float32Array; damage: ArrayLike<number>; waleStrain: Float32Array}
  /** Pairs of a vertex and its copy across the UV seam. */
  wrap: Iterable<[source: number, copy: number]>
  geometry: BufferGeometry
}

/** The stocking shell `toeEnvelope` wraps: rest positions, the live positions and normals. */
export interface ToeShell {
  ref: ArrayLike<number>
  count: number
  attrs: {position: Float32Array}
  normal?: ArrayLike<number>
}

/** Pushes the toe stitches out to the support planes of the current skin (`toeEnvelope`). */
export type ToeUpdate = (
  skin: ArrayLike<number>,
  offset: number,
  position?: Float32Array,
  inflate?: number | null,
) => void

// ---------------------------------------------------------------------------------------------
// Sweater (`sweater-body.ts`)

/** Maps pattern millimetres (`x`, height above the waist, `z`) to a world point. */
export type PatternToWorld = (x: number, h: number, z: number) => number[]

/** The knit front over the torso: lifts `z` to the envelope plus `clearance` near the chest. */
export type KnitFront = (x: number, y: number, z: number, clearance: number) => number

/** Moves the sweater's turned neckline with the lowered arm (`bindSweaterCollar`). */
export type CollarBinding = (frame: Pick<CutFrame, 'joints' | 'rotations'>, out: Float32Array) => void

// ---------------------------------------------------------------------------------------------
// Damage tests (`garment-tests.ts`)

/** An editor-session damage test of one garment (`damage-test.ts`); the editor adds `onRupture`. */
export type DamageTest = ReturnType<typeof import('../clothing/damage-test.ts').createDamageTest> & {
  onRupture?: (ok: boolean) => void
}

/** A committed or draft damage mark: an opening or a run. */
export interface DamageMark {
  kind: string
  [key: string]: unknown
}

/** The garment layer the damage tests read and drive (`clothing/workspace.ts` records). */
export interface DamageInstance {
  pulling?: unknown
  pinCount?: number
  group: Pick<Object3D, 'visible'>
  suspended?: boolean
  inactiveMarks?: unknown[]
  useTest(test: DamageTest | null): void
}

/** The editor members the damage tests use (a subset of `EditorContext`). */
export interface DamageHost {
  s: EditorState
  pending: unknown
  motion?: {clothing?: unknown} | null
  notify(label: string, error?: boolean): void
  error(error: unknown): void
  edit(write: (s: EditorState) => void, phase?: 'commit' | 'drag' | 'end', options?: {panel?: boolean}): void
}

/** The workspace hooks of `garmentTests`. */
export interface DamageHooks {
  records: Map<string, {instance?: DamageInstance}>
  selected: () => GarmentItem | undefined
  canInteract: () => boolean
  dragging: () => unknown
  redraw: () => void
}

/** What the damage tests are checked against: a garment id, a wardrobe, or every test. */
export type DamageTarget = string | Pick<Wardrobe, 'items'> | null | undefined

// ---------------------------------------------------------------------------------------------
// Hanging sheets (`support-field.ts`, `suspended-sheet.ts`)

/** The frame of the support field: the spine joint's rotation and position. */
export interface SupportSpine {
  q: Quaternion
  p: Vector3
}

/** A garment layer under a hanging sheet; `outward` layers join the support surface. */
export interface SupportLayer {
  outward?: boolean
  positions: Float32Array
  thickness?: number
}

/** The span of a hanging panel in the cut (`cloth-sheet.ts` `s`): its vertex range and net size. */
export interface SheetSpan {
  start: number
  end: number
  cols: number
  rows: number
  w: number
  /** The direction the support field faces; absent to collide with the body and outward layers. */
  outward?: [x: number, y: number, z: number] | null
}

/** The particle net of a hanging panel (`cloth-sheet.ts`) and the bindings of its vertices. */
export interface SheetGrid {
  /** Four net corners (×3) per bound vertex. */
  corners: ArrayLike<number>
  weights: ArrayLike<number>
  /** The cut vertex (×3) of each net node. */
  sources: ArrayLike<number>
  links: ArrayLike<number>
  types: ArrayLike<number>
  /** The cloth triangle under each trim vertex and its barycentric weights. */
  trim: ArrayLike<number>
  uvTrim: ArrayLike<number>
  border: number
}

/** A layer under a hanging panel; one with triangles becomes a contact surface. */
export type SheetLayer = SupportLayer & {indices?: ArrayLike<number>}

/** The live controls of a cloth step: the layers below, the pins and the drag. */
export interface SheetControls {
  layers?: SheetLayer[]
  /** Pinned vertex → goal position. */
  pins?: Map<number, ArrayLike<number>>
  drag?: {i: number; t: ArrayLike<number>} | null
}

/** The posed body a cloth step collides with: the contact query over its surface. */
export type SheetBody = ContactTree & {positions: Float32Array}

// ---------------------------------------------------------------------------------------------
// Imported fabrics and garments (`wardrobe-zfab.ts`, `wardrobe-zmod.ts`)

/** A value of a tagged CLO map: a float or int, a flag, or the raw bytes of a nested record. */
export type CloField = number | boolean | Uint8Array

/** A tagged CLO map by key. */
export type CloFields = Map<string, CloField>

/** The physical values of an imported fabric: the required stiffnesses, density and friction, plus optional values and curves. */
export interface ZfabValues {
  fSuK: number
  fSvK: number
  fHK: number
  fBuK: number
  fBvK: number
  fDensity: number
  fThickness: number
  fFriction: number
  [key: string]: number | boolean | number[][]
}

/** An imported Z-fabric record as stored on a garment region (`GarmentRegion.zfab`). */
export interface ZfabRecord {
  name: string
  values: ZfabValues
}

/** A point of a sewing pattern outline in drafting millimetres, with an optional quadratic handle. */
export type PatternPoint = {
  x: number
  y: number
  cx?: number
  cy?: number
  /** Pinned while the imported block first hangs. */
  pin?: boolean
  /** An elastic edge from the following point. */
  elastic?: {enabled: boolean; ratio: number; strength: number}
}

/** A panel of a sewing pattern (`pattern.ts`). */
export type PatternPanel = {
  id: string
  name: string
  placement?: string
  grain?: number
  points: PatternPoint[]
  offsetZ?: number
  layout?: {x: number; y: number}
}

/** A stretch of a panel edge: the edge index and the fractions along it. */
export type SeamEdge = {
  panel: string
  edge: number
  start: number
  end: number
}

/** A seam joining two panel edges. */
export type PatternSeam = {a: SeamEdge; b: SeamEdge}

/** A pin in drafting coordinates. */
export type PatternPin = {panel: string; x: number; y: number}

/** A sewing pattern (`GarmentItem.pattern` of a custom garment). */
export type SewingPattern = {
  kind: string
  panels: PatternPanel[]
  seams: PatternSeam[]
  pins: PatternPin[]
  spacing?: number
}

/** A boundary sample of an imported block: the rest mesh vertex and its 2D position. */
export interface MeshSample {
  id: number
  x: number
  y: number
}

/** What `readZmod` reports about an import. */
export interface ZmodStats {
  lines: number
  maxEndpointError: number
  maxFitError: number
  skippedParts: number
  joinPairs: number
  omittedJoins: number
}

// ---------------------------------------------------------------------------------------------
// Shader programs (`garment-programs.ts`)

/** The stage members the garment programs compile against. */
export interface ProgramStage {
  renderer: WebGLRenderer
  camera: Camera
  scene: Scene
  quality: {stats: {processing?: unknown}}
}

/** A compile-only garment material: its defines and, on glass, the transmission. */
export type ProgramMaterial = Material & {defines: Record<string, unknown>; transmission?: number}

/** A scene node that may carry a transmissive material. */
export type TransmissiveNode = Object3D & {material?: {transmission?: number}}

/** A cached set of compile-only materials for one garment variant. */
export interface ProgramEntry {
  key: string
  materials: ProgramMaterial[]
  live: boolean
}

/** A linked WebGL program as three keeps it in its material properties. */
export interface LinkedProgram {
  isReady(): boolean
  getUniforms(): unknown
}

// ---------------------------------------------------------------------------------------------
// Loose garments (`loose.ts`, `loose-surface.ts`)

/** A contact tree over a garment layer, refitted when the layer moves (`cloth-contact.ts` `layerTree`). */
export type LayerTree = ContactTree & {refit(): void}

/** The panel mesh of a sewing pattern (`pattern-mesh.ts` `meshPattern`), as the loose garment reads it. */
export interface PatternLayout {
  positions: Float32Array
  indices: Uint32Array
  uv: Float32Array
  rest2d: Float32Array
  /** Sewn particle pairs; a zero strength leaves the pair apart in the solver. */
  seams: [number, number, {strength: number; tear?: unknown}][]
  /** The panel of each particle, an index into `groups`. */
  panelIds: Uint16Array
  /** Elastic edges between particles, and the ones that end at a pin. */
  elastic?: [number, number, {enabled: boolean; ratio: number; strength: number}][]
  pinnedElastic?: Set<{enabled: boolean; ratio: number; strength: number}>
  /** Pinned particles bound to body triangles (barycentric weights `w`). */
  anchors?: {id: number; a: number; b: number; c: number; w: number[]}[]
  /** Pinned particles. */
  pins: number[]
  /** The triangles of each panel. */
  groups: {id: string; start: number; count: number}[]
  /** Pleat folds: pairs of particles. */
  creases?: number[][]
  pleats?: unknown
  /** The pleat grain per particle. */
  grain?: Float32Array
  /** The seated lap (`seated-pleats.ts`). */
  lap?: {neutral?: Float32Array}
}

/** The simulated surface of a loose garment (`patternSurface`). */
export interface LooseCloth {
  positions: Float32Array
  indices: Uint32Array
  pinned: Uint8Array
  outward: boolean
  /** Metres. */
  thickness: number
  strain: Float32Array
  damage: Float32Array
  contact: Float32Array
}

/** The display attributes of a loose garment: subdivided positions and normals plus the shading values. */
export interface LooseAttributes {
  position: Float32Array
  normal: Float32Array
  edgeDistance?: Float32Array
  strain: Float32Array
  damage: Float32Array
  contact: Float32Array
}

/** The display mesh of a loose garment (`displayMesh`): one subdivision of the cloth, split at folds. */
export interface LooseSurface {
  attrs: LooseAttributes
  uv: Float32Array
  grain: Float32Array | null
  indices: Uint32Array
  topology: Uint32Array
  sync(tree?: ContactTree | null, layers?: LooseCloth[]): void
  collisionTree(): LayerTree
}

/** The body a loose garment hangs on; a dynamic preview body skips the colliders. */
export type LooseBody = Pick<WardrobeBody, 'triangles' | 'anchor'> & {dynamicPreview?: boolean}

/** The frame a loose garment fits to. */
export type LooseFrame = Pick<EpicFrame, 'positions' | 'restPositions' | 'rotations' | 'seated' | 'refinement'>

/** The body colliders of a pose, shared by every loose garment on it. */
export interface CollisionPose {
  positions: Float32Array
  triangles: ArrayLike<number>
  version: number
  colliders?: {tree: ContactTree}[]
}

/** Options of `createLoose`. */
export interface LooseOptions {
  refresh?: unknown
  /** The number of layers underneath. */
  layer?: number
  /** The neutral frame a dynamic preview cuts in. */
  identity?: () => LooseFrame
}

/** A saved drape (`drape.ts`): the baked offsets under the key of the fabric settings. */
export type DrapeRecord = import('./B24.ts').FitRecord
