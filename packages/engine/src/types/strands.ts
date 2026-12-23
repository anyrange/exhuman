// Hair strand shapes: the guide curves and their followers, styling, dynamics, the scalp and
// garment contact fields, strand detail, shadows, visibility and the adaptive strand preview.
// Nothing here names a DOM-only type or imports `context.ts` or `stage.ts`, because worker programs
// reach this file.
import type {
  BufferGeometry,
  Color,
  Data3DTexture,
  DataTexture,
  IUniform,
  Material,
  Matrix4,
  Mesh,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
} from 'three'
import type {IndexArray} from './geometry.ts'
import type {Groom} from './state.ts'
import type {StrandPreviewPlan, StrandPreviewResponse} from './workers.ts'

// ---------------------------------------------------------------------------------------------
// Grooms (`curves.ts`, `guide-width.ts`, `root-pigment.ts`, `trim.ts`)

/** The custom-wig fit of a 'custom' groom (`validateGroom` checks the ranges). */
export interface GroomFit {
  scale: number
  height: number
  depth: number
  pitch: number
  yaw: number
  x: number
  y: number
  z: number
  hairline?: number | null
  drape?: number | null
  sweep?: number | null
  longLocks?: boolean | null
  comb?: boolean | null
  bangs?: boolean | null
  follow?: boolean | null
  parting: number
  [key: string]: unknown
}

/** A named lock group of guide ids. */
export interface LockGroup {
  name: string
  guides: number[]
}

/** `look.groom` with the fields the hair studio reads by name beyond the shared `Groom`. */
export interface HairGroom extends Groom {
  fit?: GroomFit
  /** 0..100: shortens strands rooted low on the head (`taperCut`). */
  taper?: number
  /** 0..100: hair combed over the forehead. */
  bangs?: number
  /** 0..100: clipper fade above the ears and the nape. */
  fade?: number
  /** Length of a wave in millimetres. */
  waveSize?: number
  /** 0..100, 50 is normal: how high up the head a fade reaches. */
  fadeHeight?: number
  /** 0..100: the hairline is cut to a clean, square line. */
  lineUp?: number
  /** 0..100: single hairs that leave the shape of a rooted cut. */
  flyaway?: number
  /** 0..100: hair combed behind the ear. */
  tuckLeft?: number
  /** −60..100: how much higher the hair stands at the top. */
  crown?: number
  tuckRight?: number
  /** −100..100: the line over the forehead moved up or down, by up to 13 mm. */
  hairline?: number
  /** 0..100: share of gray hairs. */
  gray?: number
  /** Strand-only cut height and its variation (mm). */
  endHeight?: number | null
  edgeHeight?: number
  tipVariation?: number
  /** Per-guide root regrowth offsets (mm), one per guide. */
  rootOffsets?: number[]
  /** Per-guide width percentages, one per guide. */
  guideWidths?: number[]
  strandDepth?: number
  strandChroma?: number
  tipFullness?: number
  rootFade?: number
  lockGroups?: LockGroup[]
}

/**
 * A brush step of `groom.edits` as `style()` reads it. `hits` pairs a guide id with a weight, or
 * for 'Shape' with its displacement path; one binding reads both, hence the intersection.
 */
export interface BrushEdit {
  op: string
  t: number
  delta: number[]
  hits: [id: number, value: EditHitValue][]
  cuts: number[]
  [key: string]: unknown
}

/** A brush weight, or a 'Shape' path `[firstStation, dx, dy, dz, …]` (hundredths of a mm). */
export type EditHitValue = number & ArrayLike<number>

/**
 * The source guides of a groom: a procedural `preset`, the cascade, an Epic groom or an import
 * (`compressSolve`, `groupFibers`). `src` holds `guides × N` XYZ stations; imports add the fibers.
 */
export interface GroomSource {
  src: Float32Array
  fibers?: Float32Array
  /** Fiber → guide. */
  links?: Uint16Array
  cut?: string
  /** First wisp guide of the cascade. */
  wispStart?: number
  strandOnly?: boolean
  closeCrop?: boolean
  /** A rooted cut: `src` and `fibers` already follow the groom values in `recipe`. */
  grown?: boolean
  recipe?: string | undefined
  waves?: Float32Array
  guideWaves?: Float32Array
  /** Radius of the skull in metres toward an azimuth and a latitude. */
  skull?: (azimuth: number, latitude: number) => number
  /** 8-bit widths per fiber station (Epic grooms). */
  widths?: Uint8Array
  fiberRoots?: Float32Array
  guideLockId?: Int32Array
  renderLockId?: Int32Array
  follicleIds?: Uint32Array
}

/** `style()`: the styled guides, their hold and their region (1 fringe, 2 sides, 3 back). */
export interface StyledGuides {
  out: Float32Array
  holds: Float32Array
  zones?: Uint8Array
}

/** `children()`: the follower fibers. `times` is set by `trimFibers` on cut fibers. */
export interface HairFibers {
  out: Float32Array
  ids: Uint16Array
  shade: Float32Array
  inner: Uint8Array | null
  widths: Uint8Array | undefined
  times?: Float32Array
}

/** A raw imported groom (AnyHair solve or Alembic) before resampling. */
export interface RawGroom {
  guideCount: number
  renderCount: number
  guideOffsets: ArrayLike<number>
  renderOffsets: ArrayLike<number>
  guidePositions: ArrayLike<number>
  renderPositions: ArrayLike<number>
  guideLockId?: Int32Array
  renderLockId?: Int32Array
}

/** The fill layer of an imported groom (`fillLayer`), cached per fiber buffer. */
export interface FillLayer {
  out: Float32Array
  inner: Uint8Array
  phase: Float64Array
  fly: Uint8Array
  shade: Float32Array
  surface: boolean
}

// ---------------------------------------------------------------------------------------------
// Contact fields (`scalp-field.ts`, `contact.ts`) and dynamics (`dynamics.ts`)

/** Moves point `i` of `p` out of the field; returns whether it moved. */
export type FieldProject = (p: NumericWritable, i: number, margin?: number, h?: number) => boolean

/** A writable list of numbers (`Float32Array` buffers or a `[x, y, z]` scratch array). */
export type NumericWritable = {[index: number]: number; readonly length: number}

/** `fromScalp`: the fitted skin radius as a polar texture. */
export interface ScalpField {
  data: Uint8Array
  w: number
  h: number
  project(points: NumericWritable, k: number, margin?: number): void
}

/** `fromContact`: the dressed torso as a signed narrow band. */
export interface ContactField {
  data: Uint8Array
  gap(x: number, y: number, z: number): number
  project: FieldProject
  /** Never set here: lock motion reads them on any probe (`LockContactSurface`). */
  moving?: undefined
  unchanged?: undefined
}

/** A garment or body surface rasterized into the contact field. */
export interface ContactSurface {
  positions: Float32Array
  index: IndexArray
  anchor?: Float32Array
}

/** An ellipsoid collider: centre XYZ and radii XYZ. */
export type Collider = number[]

/** The dynamics settings `simulate` reads (a `HairGroom` or the worker's settings). */
export interface DynamicsSettings {
  stiffness: number
  damping: number
  wind: number
}

/** `simulate()`: the strand solver. */
export interface StrandSolver {
  step(time: number, shake?: number, inertia?: ArrayLike<number>, angular?: AngularVelocity): void
  p: Float32Array
  /** Displacement from rest, four floats per point. */
  delta: Float32Array
}

export interface AngularVelocity {
  x: number
  y: number
  z: number
}

// ---------------------------------------------------------------------------------------------
// Strand preview (`strand-preview-order.ts`, `strand-visibility.ts`, `strand-reduction.ts`)

/** A span plan: two words per span, a centre per span and the span range of each group. */
export type SpanPlan = StrandPreviewPlan

/** A three.js `DataTexture` over a typed array the sorter writes. */
export type WordTexture = DataTexture & {image: {data: Uint32Array; width: number; height: number}}

/** The fibers the preview sorter reads. */
export interface OrderFibers {
  ids: ArrayLike<number>
  inner?: ArrayLike<number> | null
  times?: ArrayLike<number> | null
}

/** The fitted hair density volume (`strand-shadow.ts`): RGBA bytes in a box of `w × h × l` cells. */
export interface DensityGrid {
  w: number
  h: number
  l: number
  ox: number
  oy: number
  oz: number
  scale: number
  bytes: Uint8Array
}

/** The rest density grid `bakeStrandLight` reads. */
export interface DensityVolume {
  data: ArrayLike<number>
  w: number
  h: number
  l: number
  ox: number
  oy: number
  oz: number
  scale: number
}

/** Projected strand samples (`projectStrands`), in pixels of the fixed portrait scale. */
export interface ProjectedStrands {
  x: Float32Array
  y: Float32Array
  z: Float32Array
  width: Float32Array
  arc: Float32Array
  pigment: Float32Array
  /** Station × twelfths of each sample along its fiber. */
  phase: Uint16Array
  /** First sample of each fiber, plus the end. */
  starts: Uint32Array
  extent: number
  axes: number[]
}

/** The opaque body a visibility pass rasterizes. */
export interface OccluderBody {
  positions: ArrayLike<number>
  index: ArrayLike<number>
  inverse?: ArrayLike<number>
}

/** A matrix as `contactField` takes it. */
export type InverseMatrix = Pick<Matrix4, 'elements'> | null | undefined

/** `packFlowMap`: a grayscale copy of a groom's colour map for strand direction estimation. */
export interface FlowMap {
  width: number
  height: number
  gray: Uint8Array
  uv: Uint16Array
  /** Per-triangle coverage flags. */
  coverage?: Uint8Array
}

/** `groupFibers`: imported fibers grouped into guides (one real strand per cluster). */
export interface GroupedFibers {
  src: Float32Array
  links: Uint16Array
  fibers: Float32Array
  renderLockId?: Int32Array
  guideLockId?: Int32Array
}

/** The scissors step of `groom.edits`: pairs of fiber key and end station. */
export type ScissorsEdit = {op: string; cuts: number[]}

/** A decoded motion sample's hair contacts (`follower-contact.ts` `compactContacts`). */
export interface HairContactSample {
  contact?: Uint32Array
  joinContacts?: (Uint32Array | null | undefined)[]
  contactSize?: number
}

/** A direction or point with named components (`Vector3` or a plain copy). */
export interface XYZ {
  x: number
  y: number
  z: number
}

/** `strandOrder(...).subdivisions`: the chosen twelfths per knot and their total. */
export interface StrandSubdivisions {
  choices: Uint16Array
  spans: number
}

/** The strand finish the preview projects with (`strand-detail.ts` uniforms). */
export interface StrandFinish {
  tipFullness: number
  rootFeather: number
  radius: number
  rootFade: number
  useTaper: boolean
}

/** The body the preview worker rasterizes, in actor space with the inverse rest fit. */
export interface PreviewBody {
  positions: Float32Array
  index: ArrayLike<number>
  inverse: ArrayLike<number>
}

/** `strand-preview.ts` `source()`: everything the preview worker needs, structured-cloned. */
export interface StrandPreviewSource extends StrandSubdivisions {
  body: PreviewBody
  scalp: Uint8Array
  contact: Uint8Array
  styled: Pick<StyledGuides, 'out' | 'holds'>
  physics: DynamicsSettings
  grid: DensityGrid | null
  /** Per-station XYZ and arc length (four floats). */
  path: ArrayLike<number>
  /** Per-fiber guide, shade, … and signed length (four floats). */
  info: ArrayLike<number>
  shape: ArrayLike<number> | null | undefined
  roots: ArrayLike<number>
  finish: StrandFinish
}

/** The worker's copy of the source with its contact fields. */
export interface StrandPreviewInput extends StrandPreviewSource {
  skin?: ScalpField
  surface?: ContactField
  /** Filled by the first projection at rest; later views only rotate it. */
  rest?: Partial<StrandRest>
}

/** `projectStrands`: what no camera changes about the strands at rest. */
export interface StrandRest extends Pick<ProjectedStrands, 'width' | 'arc' | 'pigment' | 'phase' | 'starts'> {
  px: Float64Array
  py: Float64Array
  pz: Float64Array
}

/** `portraitSpans`: a still view's samples, visibility and plan. */
export interface PortraitView {
  samples: ProjectedStrands
  weights: Float32Array
  portrait: SpanPlan | null
  scale: number
}

/**
 * A message to the strand preview worker, read field by field (the worker tests each key; see
 * `StrandPreviewRequest` in workers.ts for the variants).
 */
export interface StrandPreviewMessage {
  source?: StrandPreviewSource
  /** A new fit of the same groom: everything of `source` that the fit changes. */
  update?: Omit<StrandPreviewSource, 'path' | 'info' | 'shape' | 'choices' | 'spans' | 'grid'>
  /** The fit this message belongs to; the worker repeats it, so late answers can be dropped. */
  generation?: number
  scale?: number
  turnBudget?: number
  zoom?: boolean
  direction?: number[]
  pass?: number
}

export type StrandPreviewKind = StrandPreviewResponse['kind']

/** A camera view the preview has asked the worker for. */
export interface PreviewJob {
  scale: number
  direction: number[]
  pass: number
  portrait?: SpanPlan | null
  moving?: SpanPlan | null
  done?: boolean
}

/** The strand material uniforms `strand-preview.ts` reads (`strand-detail.ts`). */
export interface StrandPreviewUniforms {
  gridOrigin: {value: XYZ}
  gridScale: {value: number}
  extinction: {value: {image: {width: number; height: number; depth: number; data: Uint8Array}}}
  fiberPath: {value: {image: {data: Float32Array}}}
  fiberInfo: {value: {image: {data: Float32Array}}}
  fiberShape: {value: {image: {data: Float32Array}} | null}
  rootLengths: {value: {image: {data: Float32Array}; version: number}}
  tipFullness: {value: number}
  rootFeather: {value: number}
  rootFade: {value: number}
  useTaper: {value: boolean}
  finish: {value: XYZ}
}

/** The viewport a preview redraws and reads the body from. */
export interface PreviewViewport {
  render(): void
  body(): PreviewBody
}

/** The strand-order worker's message, with the first message's payload narrowed. */
export interface StrandOrderMessage {
  axis: XYZ
  motion: Float32Array
  fibers?: OrderFibers
  guideSamples?: number
  plan?: SpanPlan
  slots?: Uint32Array | null
  contact?: Uint8Array
  words?: Uint32Array
}

/** The shake worker's message, read field by field. */
export interface StrandShakeMessage {
  styled?: Pick<StyledGuides, 'out' | 'holds'>
  kick?: number[]
  contact?: Uint8Array
  scalp?: Uint8Array
  until?: number
  settings?: DynamicsSettings
  pose?: Float32Array
}

/** `strand-spans.ts` `strandOrder`: sorts the full-detail spans for a view, with two expandos. */
export interface StrandOrder {
  (
    wide: boolean,
    direction: XYZ,
    delta: ArrayLike<number>,
    offsets?: ArrayLike<number> | null,
    slots?: ArrayLike<number> | null,
  ): void
  subdivisions: StrandSubdivisions
  dispose(): void
}

/** `settle.ts`: scratch rows of the drape planner, one entry per station. */
export interface DrapeScratch {
  arc: Float64Array
  depth: Float64Array
  offset: Float64Array
  source: Float32Array
}

/** A float `DataTexture` over a `Float32Array` the code writes. */
export type FloatTexture = DataTexture & {image: {data: Float32Array; width: number; height: number}}

/** `strand-detail.ts` `detailUniforms()`: the fine strand material's uniforms. */
export type DetailUniforms = Record<string, IUniform> & {
  orderedSpans: {value: Texture | null}
  fiberPath: {value: DataTexture | null}
  fiberInfo: {value: DataTexture | null}
  fiberShape: {value: DataTexture | null}
  extinction: {value: Data3DTexture | null}
  gridOrigin: {value: Vector3}
  gridScale: {value: number}
  rootLengths: {value: FloatTexture | null}
  hasGuideWidths: {value: boolean}
  rootFeather: {value: number}
  shadowDepth: {value: number}
  rootDye: {value: Color}
  chromaResponse: {value: Vector2}
  tipFullness: {value: number}
  rootFade: {value: number}
}

/** A byte volume texture (`extinction`): RGBA bytes per cell. */
export type ByteVolume = Data3DTexture & {image: {data: Uint8Array; width: number; height: number; depth: number}}
/** A byte `DataTexture` (contact offsets). */
export type ByteTexture = DataTexture & {image: {data: Uint8Array; width: number; height: number}}

/** The strand material uniforms the strand shadows read. */
export interface StrandShadowUniforms {
  extinction: {value: ByteVolume | null}
  gridOrigin: {value: Vector3}
  gridScale: {value: number}
  offsetMode: {value: number}
  offsets: {value: ByteTexture | null}
  slotMap: {value: WordTexture | null}
}

/** The hair studio's live strand view (`hair-studio/render.ts`) as the strand shadows read it. */
export interface StrandView {
  fibers: Pick<HairFibers, 'out' | 'ids' | 'times'>
  /** Guide motion, four floats per station. */
  motion: FloatTexture
  mesh: Mesh<BufferGeometry, ShaderMaterial & {uniforms: StrandShadowUniforms}>
  suspended?: boolean
}

/** A receiver's private shadow material and when it was last synced. */
export interface ShadowReceiver {
  material: ReceiverMaterial
  inactive: string
  frame?: number
  version?: number
}

/** The figure surface whose skin may compile out a feature (`studio/figure.ts`). */
export interface ShadowSurface {
  material: Material
  uniforms: Record<string, IUniform>
}

/** A material a strand shadow receiver copies, with the fields three's `Material` omits. */
export type ReceiverMaterial = Material & {
  isMeshStandardMaterial?: boolean
  defines?: Record<string, unknown>
  defaultAttributeValues?: Record<string, unknown>
}

/** `strand-spans.ts` `chooseSpans`: the split mask per knot, the span total and the bend quantum. */
export interface SpanDivision {
  choices: Uint16Array
  total: number
  unit: number
}

/** `surface-flow.ts` `surfaceChart`: the key's coverage, depth and tone over the azimuthal chart. */
export interface SurfaceChart {
  coverage: Float32Array
  mask: Float32Array
  lift: Float32Array
  tone: Float32Array
  skin: Float32Array
  edge: Float32Array
  cells: number[]
}

/** `strand-preview-order.ts` `previewOrder`: the strand sorter of the adaptive preview. */
export type PreviewOrder = ReturnType<typeof import('../hair-studio/strand-preview-order.ts').previewOrder>
