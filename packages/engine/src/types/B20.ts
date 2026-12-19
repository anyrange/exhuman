// Batch B20 (clothing: shaders, tear, damage): damage records and live damage tests, tear mask
// sampling and GPU binding, textile/stocking packs, metal/twill/wool/fold shader helpers, and
// the garment material/settings system.
// Types only. Nothing here names a DOM-only type or imports types/context.ts or types/stage.ts
// (shader-wool.ts is reached from yarn-worker.ts under tsconfig.worker.json).
import type {
  BufferGeometry,
  Camera,
  Color,
  ColorRepresentation,
  DataArrayTexture,
  DataTexture,
  DepthPackingStrategies,
  IUniform,
  Material,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLProgramParametersWithUniforms,
} from 'three'
import type {GarmentItem, GarmentMaterial} from './state.ts'

// ---------------------------------------------------------------------------------------------
// Damage records (`damage-record.ts`, `damage-test.ts`)

/** The two authored stocking damage mark kinds. */
export type DamageKind = 'run' | 'opening'

/** Left or right stocking side on a damage mark. */
export type DamageSide = 'l' | 'r'

/** Pattern variant parameters of a generator-2 damage mark. */
export interface DamagePattern {
  hole: number
  run: number
  stretch: number
  dx: number
  dy: number
}

/** One validated rest-space damage mark stored in a `DamageBake`. */
export interface DamageMark {
  id: number
  kind: DamageKind
  side: DamageSide
  region: string
  point: number[]
  normal: number[]
  tangent: number[]
  width: number
  length: number
  progress: number
  seed: number
  pattern?: DamagePattern
}

/** Validated stocking damage bake record stored on a wardrobe item. */
export interface DamageBake {
  version: 1
  chart: 1
  generator: 1 | 2
  marks: DamageMark[]
}

/** Unchecked input to `readMark` (`damage-record.ts`). */
export interface DamageMarkInput {
  id: number
  kind: DamageKind
  side: DamageSide
  region: string
  width: number
  length: number
  progress: number
  seed: number
  point: unknown
  normal: unknown
  tangent: unknown
  pattern?: DamagePattern
}

/** Unchecked input to `normalizeDamageBake` (`damage-record.ts`). */
export interface DamageBakeInput {
  version?: number
  chart?: number
  generator?: number
  marks?: unknown
}

/** Wardrobe item slice read by `wardrobeVersion` (`damage-record.ts`). */
export interface WardrobeVersionItem {
  damageBake?: unknown
  damageProfile?: string
  regions?: Record<string, {damage?: {hold?: number}; material?: {knitVersion?: unknown}}>
}

/** Item slice read by `damage-test.ts`. */
export interface DamageBakeOwner {
  damageBake?: DamageBake
}

/** Session-only damage test state returned by `createDamageTest`. */
export interface DamageTest {
  readonly revision: number
  readonly dirty: boolean
  readonly marks: readonly DamageMark[] | undefined
  compatible(item?: DamageBakeOwner | null): boolean
  reset(): void
  apply(item: DamageBakeOwner | null | undefined, marks: readonly DamageMark[]): boolean
}

// ---------------------------------------------------------------------------------------------
// Tear masks and projection (`tear-pattern.ts`, `tear-render.ts`)

/** Writable output record populated by `sampleTear`. */
export interface TearSample {
  cut: number
  run: number
  edge: number
  rim: number
}

/** Base run frame fields read and populated by `preparePattern`. */
export interface TearRunFrame {
  region: string
  width: number
  length: number
  center: Vector3
  tangent: Vector3
  cross: Vector3
  pattern?: DamagePattern
  uAxis?: Vector3
  vAxis?: Vector3
  u?: number
  v?: number
  depth?: number
  runScale?: number
}

/** Pattern projection fields populated on a run by `preparePattern`. */
export interface PatternedTearFields {
  pattern: DamagePattern
  uAxis: Vector3
  vAxis: Vector3
  u: number
  v: number
  depth: number
  runScale: number
}

/** Run fields read by `sampleTear`. */
export interface TearSampleMark extends PatternedTearFields {
  kind: DamageKind
  width: number
  length: number
  progress: number
  center: Vector3
  normal: Vector3
}

/** Projected tear run passed to `bindTears`. */
export interface TearRenderRun {
  kind: DamageKind
  region: string
  progress: number
  center: Vector3
  preview?: boolean
  pattern?: DamagePattern
  uAxis?: Vector3
  vAxis?: Vector3
  u?: number
  v?: number
  depth?: number
  runScale?: number
}

/** Shader uniforms bag attached to a garment material (`shader.ts`). */
export interface GarmentUniforms {
  g_pullEdges: IUniform<Float32Array>
  g_pullRect: IUniform<Vector4>
  g_pullViewport: IUniform<Vector4>
  g_pullCount: IUniform<number>
  g_pullFade: IUniform<number>
  g_builtinWeave: IUniform<boolean>
  g_tearTable: IUniform<DataTexture | null>
  g_tearAtlas: IUniform<DataArrayTexture | null>
  g_tearRange: IUniform<Vector2>
  g_ribbon: IUniform<boolean>
  g_regionFoot: IUniform<number>
  g_regionBand: IUniform<boolean>
  g_legOpacity: IUniform<number>
  g_diagnostic: IUniform<number>
  g_kind: IUniform<number>
  g_woolLoops: IUniform<DataTexture | null>
  g_twill: IUniform<DataTexture | null>
  g_knitVersion: IUniform<number>
  g_rotation: IUniform<number>
  g_mapScale: IUniform<number>
  g_frostBodyCoverage: IUniform<number>
  g_frostFootCoverage: IUniform<number>
  g_thinningStretch: IUniform<number>
  g_tensionMode: IUniform<boolean>
  g_footMask: IUniform<Texture | null>
  g_footMaskSet: IUniform<boolean>
  g_opacityMap: IUniform<Texture | null>
  g_opacityMapSet: IUniform<boolean>
  g_laceDensity: IUniform<number>
  g_frostClearAtStretch: IUniform<number>
  g_colorMap: IUniform<Texture | null>
  /** The texture maps below are set while their `…Set` flag is on. */
  g_normalMap: IUniform<Texture | null>
  g_roughnessMap: IUniform<Texture | null>
  g_emissionMap: IUniform<Texture | null>
  g_emissionTiling: IUniform<number>
  g_emissionColor: IUniform<Color>
  g_emissionPower: IUniform<number>
  [key: string]: IUniform<unknown>
}

// ---------------------------------------------------------------------------------------------
// Garment shader settings and materials (`shader-settings.ts`, `shader-folds.ts`, `shader.ts`,
// `shader-glsl.ts`, `metal.ts`, `stocking-material.ts`)

/** Known garment shader preset ids (`shader-settings.ts`). */
export type ShaderId =
  | 'hosiery'
  | 'silk'
  | 'woven'
  | 'jersey'
  | 'rib'
  | 'satin'
  | 'denim'
  | 'velvet'
  | 'leather'
  | 'lace'
  | 'wool'

/** Numeric shader control descriptor. */
export interface ShaderNumberField {
  key: string
  label: string
  default: number
  min: number
  max: number
  step: number
  type: 'number'
  unit: string
}

/** Color shader control descriptor. */
export interface ShaderColorField {
  key: string
  label: string
  type: 'color'
  default: string
  min?: undefined
  max?: undefined
}

/** Boolean shader control descriptor. */
export interface ShaderBooleanField {
  key: string
  label: string
  type: 'boolean'
  default: boolean
  min?: undefined
  max?: undefined
}

/** Texture shader control descriptor. */
export interface ShaderTextureField {
  key: string
  label: string
  type: 'texture'
  default: string
  min?: undefined
  max?: undefined
}

/** Any shader control field descriptor. */
export type ShaderField = ShaderNumberField | ShaderColorField | ShaderBooleanField | ShaderTextureField

/** A named group of shader controls for the material inspector. */
export interface ShaderControlGroup {
  group: string
  fields: ShaderField[]
}

/** Normalized garment material settings produced by `shaderDefaults` and `normalizeMaterial`. */
export interface NormalizedGarmentMaterial extends GarmentMaterial {
  shader: ShaderId
  color: string
  opacity: number
  roughness: number
  metalness: number
  knitVersion?: 1 | 2
  thinningStretch?: number
  twoSided?: boolean
  weaveNormalMap?: string
  wrinkleMap?: string
  opacityMap?: string
}

/** Partial material input accepted by `normalizeMaterial` and `updateGarmentMaterial`. */
export type GarmentMaterialInput = Partial<GarmentMaterial> & {
  knitVersion?: unknown
  [key: string]: unknown
}

/** Metal finish parameters for `createMetal` and `updateMetal` (`metal.ts`). */
export interface MetalFinish {
  color: ColorRepresentation
  metalness: number
  roughness: number
}

/** Writable 2D slope output for `sampleStockingFolds`. */
export interface FoldSlopeOut {
  x: number
  y: number
}

/** Decoded wrinkle normal atlas sampled by `sampleStockingFolds` (`knit-export.ts`). */
export interface WrinkleMapSample {
  data: ArrayLike<number>
  offset(u: number, v: number): number
}

/** Material settings slice read by `sampleStockingFolds`. */
export interface StockingFoldSettings {
  wrinkleMap?: WrinkleMapSample | null
  baseWrinkleMap?: unknown
  tensionNormalBoost: number
  wrinkleStrength: number
}

/** Vertex and fragment shader source pair transformed by `knitShadowShader`. */
export interface ShaderSourcePair {
  vertexShader: string
  fragmentShader: string
}

/** Options for `createGarmentMaterial` and `updateGarmentMaterial`. */
export interface GarmentMaterialOptions {
  type?: string
  region?: string
  pleated?: boolean
  precompile?: boolean
  refresh?: () => void
  legOpacity?: number
  diagnostic?: string
}

/** Swatch profile attached to a garment material (`night-surface.ts`). */
export interface SurfaceSwatch {
  name: string
  fabric: string
  params: number[]
}

/** Per-material shader uniform and image state tracked by `shader.ts`. */
export interface GarmentMaterialState {
  couture: boolean
  interlock: boolean
  pleated: boolean
  precompile: boolean | undefined
  uniforms: GarmentUniforms
  images: Map<string, GarmentImageBinding>
  swatch?: SurfaceSwatch
  refresh?: (() => void) | null
  shader?: string
  previous?: Record<string, unknown>
  settings?: NormalizedGarmentMaterial
  fallback?: string
}

/** Shared loaded texture resource in `shader.ts`. */
export interface GarmentImageResource {
  id: string
  texture: Texture
  listeners: Set<(refresh: boolean) => void>
  ready: boolean
}

/** Active binding of one image slot on one garment material. */
export interface GarmentImageBinding {
  state: GarmentMaterialState
  resource: GarmentImageResource
  uri: string
  apply: (refresh: boolean) => void
}

/** Material whose runtime `defines` map is read or mutated (`shader-twill.ts`, `shader-wool.ts`). */
export type DefinedMaterial = Material & {
  defines?: Record<string, unknown>
}

/** Standard material with runtime `defines` and `defaultAttributeValues` (`metal.ts`, `shader.ts`). */
export type GarmentMaterialWithDefines = MeshStandardMaterial & {
  defines?: Record<string, unknown>
  defaultAttributeValues?: Record<string, number[]>
}

/** Garment design module slice read by `createGarmentMaterial` (`night.ts`). */
export interface NightDesign {
  materialFor?: (region?: string) => GarmentMaterialWithDefines | undefined
  regions: Record<string, {fabric: string; material?: {metalness?: number}}>
  finish?: (material: MeshStandardMaterial, region?: string, options?: GarmentMaterialOptions) => void
}

/** Mesh carrying garment materials for `syncKnitShadow` / `disposeKnitShadow`. */
export type KnitShadowMesh = Mesh<BufferGeometry, MeshStandardMaterial[]>

/** Shadow-pass `ShaderMaterial` carrying `depthPacking` (`shader.ts` `knitCaster`). */
export type KnitCasterMaterial = ShaderMaterial & {
  depthPacking: DepthPackingStrategies
}

/** Shadow-pass state cached per knit mesh in `shader.ts`. */
export interface KnitShadowState {
  before: Mesh['onBeforeShadow']
  surface: BufferGeometry
  lifted: BufferGeometry
  active?: boolean
}

/** Tear rendering binding state per material array (`tear-render.ts`). */
export interface TearRenderState {
  slots: (GarmentUniforms | undefined)[]
  refresh?: () => void
  mesh?: Mesh
  runs?: readonly TearRenderRun[]
  editing?: boolean
  extent?: number
  table?: DataTexture
}

/** Stocking item slice read and updated by `stocking-material.ts`. */
export type StockingItem = Pick<GarmentItem, 'type' | 'regions'>

/** Shader object passed to `installMetal` and `installFabric`. */
export type FabricShader = WebGLProgramParametersWithUniforms

/** Camera passed to `tearDetail`. */
export type TearDetailCamera = Camera

/** Structural image element shape usable under both DOM and WebWorker libs (`shader.ts`). */
export interface BrowserImage {
  src: string
  onload: (() => void) | null
  readonly naturalWidth: number
  readonly naturalHeight: number
}

/** Color value uniform helper. */
export type ColorUniform = IUniform<Color>
