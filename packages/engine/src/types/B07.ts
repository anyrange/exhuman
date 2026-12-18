// Batch B07 (head/tissue, skin): shapes local to the tissue solver and the skin material.
// Phase 1c merges them into the shared files.
import type {DataArrayTexture, DataTexture, IUniform, Vector2, Vector3, Vector4} from 'three'
import type {libraryItems} from '../../../setup/content-catalog.mjs'
import type {NumericArray} from './geometry.ts'
import type {Look} from './state.ts'
import type {Uniforms} from './three-ext.ts'

// ---------------------------------------------------------------------------------------------
// skin/creator.ts

/** One Creator skin field: a number, a freckle mask name or an RGBA colour. */
export type CreatorSkinValue = number | string | number[]
/** A Creator skin group (`Skin`, `Freckles`, one accent region): field name → value. */
export type CreatorSkinGroup = Record<string, CreatorSkinValue>
/** `checkedSkin` input: a saved or preset Creator skin, validated field by field. */
export interface CreatorSkinInput {
  Skin?: Record<string, unknown>
  Freckles?: Record<string, unknown>
  Accents?: Record<string, Record<string, unknown>>
  resolution?: number
}
/** `checkedSkin` output: every group complete, `resolution` 1024 or 2048. */
export interface CreatorSkin {
  Skin: CreatorSkinGroup
  Freckles: CreatorSkinGroup
  Accents: Record<string, CreatorSkinGroup>
  resolution: number
}

// ---------------------------------------------------------------------------------------------
// skin/parameters.ts

/** A row of `groups`: id, label, default, tip, then optional min, max, step and unit. */
export type SkinControlRow = [
  id: string,
  label: string,
  initial: number,
  tip: string,
  min?: number,
  max?: number,
  step?: number,
  unit?: string,
]
/** One slider of `skinControls`. */
export interface SkinControl {
  id: string
  label: string
  default: number
  tip: string
  min: number
  max: number
  step: number
  unit: string
}
export interface SkinGroup {
  name: string
  controls: SkinControl[]
}
/** `readSkin`: every skin slider id → its clamped value. */
export type SkinSettings = Record<string, number>
/** An installable content item (`setup/content-catalog.mjs` `libraryItems`). */
export type LibraryItem = (typeof libraryItems)[number]
/** A `skinSamples` entry: a skin library item with the authored or the gray bumps. */
export interface SkinSample {
  item: LibraryItem
  gray: boolean
  label: string
}

// ---------------------------------------------------------------------------------------------
// skin/library.ts

/** `packSample`: two tiled layers (sRGB + roughness, slopes) and the channel means. */
export interface PackedSample {
  data: Uint8Array
  width: number
  mean: number[]
}
/** The three decoded 2048² RGBA maps of a skin sample (`readMap`): color, gray, normal. */
export type SampleMaps = [color: Uint8ClampedArray, gray: Uint8ClampedArray, normal: Uint8ClampedArray]
export interface LoadedSample {
  texture: DataArrayTexture
  mean: number[]
}
/** A shared sample upload; `release` drops this user's reference. */
export interface SampleHandle extends LoadedSample {
  release(): void
}
export interface SharedSample {
  pending: Promise<LoadedSample>
  users: number
}
export type SampleLoader = (item: LibraryItem) => Promise<SampleHandle>
export type LibraryUniforms = Uniforms<{
  skinSampleMap: DataArrayTexture | null
  skinSample: Vector4
  skinSampleMean: Vector4
  skinSampleMode: Vector4
}>
export interface LibrarySlot {
  uniforms: LibraryUniforms
  update(id: unknown, s: SkinSettings): void
  dispose(): void
  ready(): Promise<void>
  readonly failed: boolean
}

// ---------------------------------------------------------------------------------------------
// skin/micro.ts, skin/body-detail.ts

export interface MicroHandle {
  texture: DataTexture
  release(): void
}
export interface BodyDetail {
  texture: DataTexture
  index: number
  release(): void
}
export interface BodyDetailEntry {
  owners: number
  pending: Promise<DataTexture | null>
}
export interface BodyTextureSlot {
  select(index: number): Promise<void>
  dispose(): void
}

// ---------------------------------------------------------------------------------------------
// skin/texture-layers.ts

/**
 * A decoded image `buildLayers` can draw (`studio/overrides.ts` `items`). Written without DOM
 * element names: the tissue modules reach this file from worker entry points too.
 */
export type LayerImage = CanvasImageSource & {width: number; height: number}
/** `buildLayers`: empty when no slot has an image. */
export interface CustomLayers {
  map?: DataArrayTexture
  indices?: Record<string, number>
  size?: number
}
export type CustomLayerSlot = 'customChest' | 'customKnit' | 'customCollar'
export type CustomLayerUniforms = Uniforms<{
  customLayers: DataArrayTexture | null
  customChest: Vector3
  customKnit: Vector3
  customCollar: Vector2
  customBlend: number
}>
export interface CustomLayerSet {
  uniforms: CustomLayerUniforms
  use(next?: CustomLayers): void
  update(strength: number): void
}

// ---------------------------------------------------------------------------------------------
// skin/material.ts

/** The `portrait/complexion.ts` uniforms the skin material reads and writes. */
export interface ComplexionSlice {
  uniforms: {
    /** Three 384² RGBA layers built from a `Uint8Array`: relief, the face map, body patches. */
    dermis: IUniform<DataArrayTexture & {image: {data: Uint8Array}}>
    skinFinish: IUniform<Vector4>
  }
}
/** `skinMaterial`'s per-figure vec4 uniforms, `'skin' + key`. */
export type SkinVectorUniform =
  | 'skinPhoto'
  | 'skinCoverage'
  | 'skinSurface'
  | 'skinGain'
  | 'skinSpread'
  | 'skinBack'
  | 'skinOil'
  | 'skinLight'
  | 'skinRelief'
  | 'skinPattern'
  | 'skinRegion'
  | 'skinSpecks'
  | 'skinPatches'
export type SkinUniforms = {skinDiffusion: IUniform<DataTexture>} & Record<SkinVectorUniform, IUniform<Vector4>>
export interface SkinMaterial {
  uniforms: SkinUniforms
  update(look: Look): SkinSettings
  dispose(): void
}
export type RGB = [r: number, g: number, b: number]

// ---------------------------------------------------------------------------------------------
// head/tissue

/** Expression channels by id (`head/brow-muscles.ts` ids); missing or invalid reads as 0. */
export type TissueExpression = Record<string, unknown> | null | undefined
/**
 * Height of the registered bone (or contact field) under a point in cage millimetres, `null`
 * off the surface. Writes ∂z/∂x, ∂z/∂y into `slope` when given.
 */
export type SurfaceCast = (x: number, y: number, slope?: Float64Array) => number | null
/** `path.ts` `cable(front)`: cable length, or its energy when it adds the gradient to `g`. */
export type CableMeasure = (
  p: NumericArray,
  a: number,
  b: number,
  route?: number[] | null,
  g?: Float64Array | null,
  target?: number,
  stiffness?: number,
) => number
/** A bone of the BodyParts3D atlas in millimetres (`atlas/index.ts` `skullAtlas`). */
export interface SkullBone {
  positions: Float32Array
  triangles: Uint32Array
}
export type SkullBones = Record<string, SkullBone>
/** A fitted or estimated eyeball in cage millimetres (`skull.ts` `globe`). */
export interface Globe {
  x: number
  y: number
  z: number
  r: number
  estimated: boolean
}
/** `skull.ts` `fit`: landmark map from atlas to cage millimetres. */
export interface SkullFit {
  point(x: number, y: number, z: number): number[]
  center: number[]
}
export interface RegisteredSkull {
  bones: SkullBones
  depth(x: number, y: number, z: number): number | null
  front: SurfaceCast
  eyes: Globe[]
}
/** The head data the tissue registers to (`head/archive.ts`): template positions in metres and triangles. */
export interface TissueSource {
  anchor: NumericArray
  triangles: NumericArray
}
/** `cage.ts` `register`: the cage binding of the upper face. */
export interface TissueBinding {
  samples: [vertex: number, weight: number][][]
  anchor: NumericArray
  triangles: NumericArray
  lidGuard: Float32Array
  bind: Uint32Array
  ids: Uint16Array
  weights: Float32Array
  faces: Uint32Array
}
/** A muscle segment between two cage nodes; `length` is set once the cage is built. */
export interface Fibre {
  id: string
  a: number
  b: number
  ratio: number
  stiffness: number
  length: number
}
/** `cage.ts` `buildCage`. */
export interface TissueCage {
  rest: Float64Array
  normals: Float64Array
  atlas: Float64Array
  front: SurfaceCast
  measure: CableMeasure
  cast: SurfaceCast
  fixed: number[]
  edges: Float64Array
  tets: Float64Array
  surface: Uint16Array
  fibres: Fibre[]
}
/** An L-BFGS correction pair (`elastic.ts` `equilibrium`). */
export interface CorrectionPair {
  step: Float64Array
  change: Float64Array
  sy: number
  alpha: number
}
export type EnergyFunction = (p: Float64Array, g: Float64Array) => number
export interface EquilibriumResult {
  p: Float64Array
  initial: number
  energy: number
  iterations: number
  residual: number
}
/** `index.ts` `solve`, then the displacement `createTissue` caches with it. */
export interface TissueSolve extends EquilibriumResult {
  contactCount?: number
  correction?: number
  contactScale?: number
  delta?: Float64Array
}
export interface TissueFibreReport {
  id: string
  a: number
  b: number
  route: number[]
  activation: number
  strain: number
}
/** `createTissue().inspect`: copies of the solve for the tissue view. */
export interface TissueInspection {
  p: Float64Array
  reference: Float64Array
  skin: Float32Array
  surface: Uint16Array
  normals: Float64Array
  atlas: Float64Array
  fibres: TissueFibreReport[]
  stats: {
    contactCount: number | undefined
    contactScale: number | undefined
    correction: number | undefined
    atlasHits: number
    initial: number
    energy: number
    iterations: number
    residual: number
    minJ: number
    maxJ: number
    volume: number
    scale: number
    guard: number
    cells: number
    vertices: number
  }
}
export interface Tissue {
  deform(rest: Float32Array, posed: Float32Array, expression: TissueExpression): Float32Array
  inspect(rest: Float32Array, expression: TissueExpression, posed?: Float32Array): TissueInspection
}
