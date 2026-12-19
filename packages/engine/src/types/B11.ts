// Batch B11 (studio): the stage, the figure and its surface, lights, floor, quality pipeline,
// bakes and exports. Types only.
import type {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataArrayTexture,
  DataTexture,
  DirectionalLight,
  IUniform,
  Light,
  Material,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Texture,
  Vector2,
  Vector4,
  WebGLProgramParametersWithUniforms,
} from 'three'
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import type {Topology} from './geometry.ts'
import type {EditorState, GarmentItem, Look, Viewpoint} from './state.ts'
import type {ExpressionShape, GarmentReport} from './B03.ts'

// ---------------------------------------------------------------------------------------------
// Optics (`optics.ts`)

/** A camera lens model: `standardLens` or the native Creator camera (`epic/body-extras.ts`). */
export interface NativeLens {
  /** Vertical field of view (degrees), near, far, filmback width (mm). */
  defaults: number[] | Float32Array
  field(mm: number): number
  focal(fov: number): number
}

/** Saved camera optics as `readOptics` and `patchOptics` read them (`state.camera`). */
export interface OpticsState {
  fov?: number
  near?: number
  far?: number
  ortho?: boolean
  speed?: number
  focal?: number
  [key: string]: unknown
}

// ---------------------------------------------------------------------------------------------
// Lights (`close-light.ts`, `key-flag.ts`, `key-disk.ts`)

/** The look fields the studio lights read, including the computed `role + 'Spot'` keys. */
export type LightLook = Partial<Look>

/** A shader hook as the studio receivers call it (`Material.onBeforeCompile` without the renderer). */
export type ShaderHook = (shader: WebGLProgramParametersWithUniforms) => void

/** A material whose `defines` a receiver toggles. */
export type DefinedMaterial = Material & {defines: Record<string, unknown>}

/** The wire overlay's body: render quads (epic) or triangles, mapped to the welded vertices. */
export interface WireBody {
  quads?: ArrayLike<number> | null
  baseIndex: ArrayLike<number>
  indices: ArrayLike<number>
}

/** The figure mesh the wire overlay offsets. */
export type WireMesh = Mesh<BufferGeometry, Material>

/** A refined contact layout (`contact-surface.ts`): a refinement patch or its UV layout. */
export interface ContactLayout {
  index: Uint32Array
  parents: Uint32Array
  base: number
  weld?: Uint32Array | null
}

// ---------------------------------------------------------------------------------------------
// Creator material slots (`material-slots.ts`)

/** A row of `studio/slot-index.json`: the shader slot and the LODs it is active at. */
export interface SlotCatalogEntry {
  slot: string
  levels?: string[]
}

/** A checked Unreal material instance source. */
export interface MaterialSource {
  asset: string
  parent: string
  parameters: Record<string, number | number[]>
  textures: Record<string, string | null>
}

/** A checked material override of one slot. */
export interface MaterialInstance {
  name: string
  source?: MaterialSource
  graph?: Record<string, number>
  color?: string
  strength?: number
  roughness?: number
  metal?: number
  specular?: number
  roughGain?: number
  specGain?: number
}

/** `look.creatorMaterials`: the slot overrides (a type literal, so it fits `Look['creatorMaterials']`). */
export type MaterialSet = {
  enabled: boolean
  inherit: boolean
  lod: string
  items: Record<string, MaterialInstance>
}

/** An unchecked material instance (a project or a material document); `checkedInstance` validates it. */
export interface MaterialInput {
  name: string
  source?: Partial<MaterialSource> | null
  graph?: Record<string, number> | null
  color?: string | null
  strength?: number | null
  roughness?: number | null
  metal?: number | null
  specular?: number | null
  roughGain?: number | null
  specGain?: number | null
}

/** An unchecked `look.creatorMaterials`. */
export interface MaterialSetInput {
  enabled: boolean
  inherit: boolean
  lod: string
  items: Record<string, MaterialInput>
}

/** The look fields the material slots read; `creatorMaterials` is a `MaterialSet` once checked. */
export interface SlotLook {
  creatorMaterials?: unknown
  mode?: unknown
  shade?: unknown
  skin?: string
  [key: string]: unknown
}

/** `slotUniforms(...keys)`: `tint<Key>` and `finish<Key>` per slot. */
export type SlotUniforms = Record<string, {value: Vector4}>

/** The lash material `applyLashSlot` tints. */
export interface LashMaterial {
  metalness: number
  roughness: number
  color: Color
}

/** A refinement patch the contact surface splices into the figure geometry. */
export interface ContactSource extends ContactLayout {
  positions: Float32Array
  normals: Float32Array
  uvLayout(): ContactLayout
}

/** A spliced attribute remembers the source attribute and version it last copied. */
export type SplicedAttribute = BufferAttribute & {sourceVersion?: number; source?: BufferAttribute}

/** One `keyFlagControls` row. */
export interface KeyFlagControl {
  id: string
  label: string
  min: number
  max: number
  default: number
  unit: string
  step: number
}

/** `map.userData.keyFlag` of a key flag texture: the mask frame and the settings it was drawn for. */
export interface KeyFlag {
  axis: Vector4
  ends: Vector2
  tint: Color
  signature?: string
}

/** A key flag texture (`DataTexture` with its `keyFlag` record). */
export type KeyFlagMap = DataTexture & {userData: {keyFlag: KeyFlag}}

/** A lamp whose projected map may hold a key flag. */
export type FlaggedLight = Light & {map?: Texture | null}

/** The directional lamp a close-up spot replaces. */
export type CloseSource = DirectionalLight

/** `frameBudget` statistics (the stage's `stats`). */
export interface FrameStats {
  targetMs: number
  cpuMs: number
  gpuMs: number | null
  pressure: number
  scale: number
  [key: string]: unknown
}

/** `EXT_disjoint_timer_query_webgl2`. */
export interface TimerQueryExtension {
  TIME_ELAPSED_EXT: number
  GPU_DISJOINT_EXT: number
}

// ---------------------------------------------------------------------------------------------
// Base layer (`base-layer.ts`)

/** The studio one-piece tint (a browser preference). */
export interface StudioTint {
  color: string
  opacity: number
}

/** The body fields `knitNormals` reads. */
export interface KnitBody {
  topology?: Topology | null
  anchor: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Quality profiles (`quality.ts`)

/** One section of a rendering profile: Unreal setting name to value. */
export type QualitySection = Record<string, number | boolean | string>

/** A profile's engine flags; only the preview screen percentage is read by name. */
export type QualityFlags = QualitySection & {bPreviewingScreenPercentage?: boolean; PreviewScreenPercentage?: number}

/** Depth of field: f-stop and focus distance (cm); 0 is off. */
export type QualityOptics = Record<string, number> & {fstop: number; focus: number}

/** A profile's post-processing settings (`studio/quality-presets.json` `post`). */
export type QualityPost = {
  BloomIntensity: number
  AutoExposureMethod: string
  AutoExposureBias: number
  AutoExposureApplyPhysicalCameraExposure: boolean
  LensFlareIntensity: number
  VignetteIntensity: number
  BlueCorrection: number
  ExpandGamut: number
  ToneCurveAmount: number
  MotionBlurAmount: number
  MotionBlurMax: number
  PathTracingMaxBounces: number
}

/** One rendering profile. */
export interface QualityProfile {
  name: string
  flags: QualityFlags
  post: QualityPost
  optics: QualityOptics
}

/** `state.quality`: the profiles and the selected one; `studio` means the studio renderer. */
export interface QualitySet {
  selected: number
  profiles: QualityProfile[]
  studio?: boolean
}

/** `studio/quality-presets.json`. */
export interface QualitySource {
  presets: Record<string, QualityFlags>
  post: QualityPost
}

/** An unchecked profile list (a project file). */
export interface QualityInput {
  selected?: unknown
  studio?: unknown
  profiles: (Partial<Record<'flags' | 'post' | 'optics', Record<string, unknown>>> & {name: string})[]
}

// ---------------------------------------------------------------------------------------------
// Bakes and exports (`bake.ts`, `material-export.ts`)

/** `bakeOutfit(..., {tile})`: the raw tile maps (albedo, roughness, normal, occlusion). */
export interface BakedTile {
  maps: Uint8Array[]
  w: number
  h: number
}

/** One exported map: name, baked output, channel (`null` for RGB) and colour space. */
export type SurfaceMapRow = [name: string, index: number, component: number | null, colorSpace: string]

/** One tile of `materials.json`. */
export interface SurfaceTile {
  region: string
  id: number
  width: number
  height: number
  maps: Record<string, {filename: string; colorSpace: string}>
}

/** `materials.json` of a texture bundle. */
export interface SurfaceDescriptor {
  format: string
  version: number
  normal: string
  uv: string
  tiles: SurfaceTile[]
  materialOverrides?: MaterialSet & {bindings: Record<string, string>}
}

/** `textureBundle` options. */
export interface TextureBundleOptions {
  faceOnly?: boolean
  progress?: (message: string) => void
}

// ---------------------------------------------------------------------------------------------
// Floor (`floor.ts`)

/** A garment of a decoded motion preview, as the floor's footwear test reads it. */
export interface FootwearItem {
  id: unknown
  type: string
}

/** `createFloor` options: the close-up floor, and the key lamp that casts the shoes' oblique shadow. */
export interface FloorOptions {
  closeUp?: boolean
  key?: DirectionalLight
}

// ---------------------------------------------------------------------------------------------
// Body surface (`fabric.ts`)

/** The uniforms `createSurface` adds once its textures have loaded. */
export interface SurfaceLateUniforms {
  bodyDetailMap: IUniform<Texture | null>
  bodyDefinition: IUniform<number>
  lipScan: IUniform<Texture | null>
  skinMicro: IUniform<Texture>
  nailTransmission: IUniform<Vector2>
}

// ---------------------------------------------------------------------------------------------
// Texture overrides (`overrides.ts`)

/** Custom texture uniforms: the two maps, per-tile channel flags and the layer set's uniforms. */
export type OverrideUniforms = Record<string, IUniform<unknown>>

/** `reliefMaps(...)`: the combined normal and surface detail array, if any image was given. */
export interface ReliefMaps {
  map?: DataArrayTexture
  maskIndex?: number
}

/** The project attachments by texture slot. */
export type TextureAttachments = Record<string, {id: string} | undefined>

// ---------------------------------------------------------------------------------------------
// Quality pipeline (`quality-pipeline.ts`)

/** The pipeline's `stats`: the frame budget's timings plus the last frame's size and samples. */
export type PipelineStats = FrameStats & {
  width: number
  height: number
  samples: number
  hdr: boolean
  processing: boolean
}

/** A look the pipeline reads its rendering profile from. */
export interface QualityLook {
  quality?: unknown
}

/** The orbit controls; `state` (−1 when idle) is internal to three but read by the stage. */
export type Orbit = OrbitControls & {state: number}

/** A camera of the stage. */
export type StageCamera = PerspectiveCamera | OrthographicCamera

// ---------------------------------------------------------------------------------------------
// Rig and mesh export (`rig-export.ts`)

/** The rig options of a rigged GLB export (`rig/local.ts`). */
export interface GlbRig {
  state: EditorState
  shapes?: ExpressionShape[] | null
  motion?: Parameters<typeof import('../rig/animation.ts').animation>[4] | null
  multi?: boolean
  reel?: boolean
  progress?: (message: string) => unknown
}

/** `glb` options: the state whose garments are exported, and a callback for the garment report. */
export interface GlbOptions {
  state?: EditorState
  onGarments?: (report: GarmentReport) => void
}

/** An object the export visits: a mesh, possibly a committed knit garment or a nail plate. */
export type ExportObject = Mesh<BufferGeometry, Material | Material[]> & {
  knitItem?: GarmentItem
  knitShell?: unknown
}

/** The frame fields `posedRig` reads. */
export interface PosedFrame {
  joints: ArrayLike<number>
  rotations: ArrayLike<number>
  scales?: ArrayLike<number>
}

// ---------------------------------------------------------------------------------------------
// Camera tools (`view.ts`)

/** An unchecked saved viewpoint (a project file); `readViewpoint` validates it. */
export type ViewpointInput = Partial<Viewpoint>

// ---------------------------------------------------------------------------------------------
// The figure (`figure.ts`)

/**
 * The look the figure presents: the presented look (`types/stage.ts` `PresentedLook`, the look plus
 * the editor's drag flags) and the wardrobe's coverage flags.
 */
export type FigureLook = Look & {
  bodyEditing?: boolean
  fixedGround?: boolean
  fittedStockings?: boolean
  closedFootwear?: boolean
}

/** A render-split attribute remembers the welded array and version it last expanded. */
export type SplitAttribute = BufferAttribute & {sourceVersion?: number; source?: ArrayLike<number>}

// ---------------------------------------------------------------------------------------------
// The stage (`stage.ts`)

/**
 * The stage's live camera, typed by the fields the stage reads: `setProjection` gives the
 * orthographic camera the perspective `fov` and `aspect`.
 */
export type StageLens = PerspectiveCamera &
  Partial<Pick<OrthographicCamera, 'isOrthographicCamera' | 'top' | 'bottom' | 'left' | 'right'>>

/** A solved frame as `keepFrame` copies it: typed-array fields, and the `skin` buffers by key. */
export interface KeptFrame {
  [key: string]: unknown
  skin?: Record<string, Float32Array>
}
