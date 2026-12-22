// Shared night garment builder, grid, collider and fit shapes, and the helpers of the beanie,
// boots, cargo trousers, checked shirt, choker and cutoff. Nothing here names a DOM-only type or
// imports `context.ts` or `stage.ts`, because worker programs reach this file.
import type {BufferAttribute, Material, Vector3} from 'three'
import type {EpicArchive} from './engine.ts'
import type {FrameCore} from './frame.ts'
import type {NumericArray} from './geometry.ts'
import type {FitRegions, GarmentItem} from './state.ts'
import type {GridRows, GridVertex} from './garments.ts'

// ---------------------------------------------------------------------------------------------
// Shared night-garment builder, body, frame, item and collider shapes

/** The minimal mesh builder `grid` and `torn` need (`vertex` + `quad`). */
export interface NightGridBuilder {
  vertex(region: string, xyz: Vector3 | NumericArray, u?: number, v?: number): number
  quad(a: number, b: number, c: number, d: number): void
}

/** The cord/sweep builder (`choker-fit.ts`, `hipChain-hardware.ts` `wire`). */
export interface NightCordBuilder extends NightGridBuilder {
  regions: string[]
  occlusion: number[]
}

/** Built night garment geometry returned by `jacketBuilder(...).finish()` and passed to `pose`. */
export interface NightCut {
  positions: Float32Array
  uv: Float32Array
  indices: Uint32Array
  regions: string[]
  groups: {name: string; start: number; count: number}[]
}

/** The garment mesh builder (`clothing/jacket-builder.ts` `jacketBuilder`, with `occlusion` added). */
export interface NightBuilder extends NightCordBuilder {
  waist: number
  scale: number
  positions: number[]
  uv: number[]
  tri(a: number, b: number, c: number): void
  finish(): NightCut
}

/** The archive fields night garments read (`jointNames`, plus `triangles` for `bodyColliders`). */
export type NightBody = Pick<EpicArchive, 'jointNames'> & Partial<Pick<EpicArchive, 'triangles' | 'indices'>>

/** The frame fields night garments read in `cut` and `pose`. */
export type NightFrame = Pick<FrameCore, 'positions' | 'joints' | 'rotations' | 'stature'> & {
  refinement?: {positions: Float32Array; triangles: Uint32Array} | null
}

/** The wardrobe item fields night garments read. Compatible with `GarmentItem`. */
export type NightItem = Pick<GarmentItem, 'type' | 'regions'>

/** The refittable triangle tree of `clothing/cloth-contact.ts` `bodyColliders`. */
export interface ClothTree {
  refit(): void
  closest(x: number, y: number, z: number, max: number, ignore?: unknown): boolean
  sweep(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    margin: number,
    supportNormal?: Vector3,
  ): number
  nx: number
  ny: number
  nz: number
  dx: number
  dy: number
  dz: number
  slide?: number
}

// ---------------------------------------------------------------------------------------------
// Relaxed panel grids (`clothing/sand-finish.ts` `grid`, `settle`, `tape`)

/** A point with position and outward normal (`tape`, `snap`, `turnHem`). */
export interface SurfacePoint {
  p: Vector3
  normal: Vector3
}

/** One cell of a `grid(...)` panel before and after `settle(...)` (`GridVertex`). */
export type GridCell = GridVertex

/** A 2D panel returned by `grid(...)`, with optional `settle` callbacks and winding flag (`GridRows`). */
export type GridPanel = GridRows

/** The sampling callback of `grid(...)`. */
export type GridSample = (u: number, v: number, i: number, j: number) => Vector3

// ---------------------------------------------------------------------------------------------
// Choker (`choker-fit.ts`, `choker-preview.ts`, `choker.ts`)

/** `neckline(body, frame)` result (`choker-fit.ts`). */
export interface NecklineFrame {
  neck: Vector3
  tree: ClothTree
  ring(a: number, h: number, pad: number): Vector3
}

/** One render-pass cache of `adaptiveCords` (`choker-preview.ts`). */
export interface CordDetailPass {
  update(scale: number): void
  compact: BufferAttribute
  readonly count: number
}

/** A material whose `wireframe` toggle `adaptiveCords` checks. */
export type WireframeMaterial = Material & {wireframe?: boolean}

/** Fit parameters of `choker.ts`. */
export type ChokerFit = {
  height: number
  thickness: number
  clearance: number
}

// ---------------------------------------------------------------------------------------------
// Beanie (`beanie.ts`)

/** Fit regions of `beanie.ts`. */
export type BeanieRegions = FitRegions<{
  whole: {ease: number; height: number; tilt: number}
  cuff: {height: number}
  crown: {length: number}
}>

// ---------------------------------------------------------------------------------------------
// Boots (`boots.ts`)

/** Fit parameters of `boots.ts` (shared with `buckles.ts` and `strider.ts`). */
export type BootFit = {
  height: number
  ease: number
}

/** Cached single-boot pattern kept per style (`boots.ts`). */
export interface BootPattern extends NightCut {
  height: number
  ease: number
  shade: number[]
}

/** `grid` shading callback inside `boots.ts`. */
export type BootShade = (u: number, v: number, p: Vector3, i: number, j: number) => number

// ---------------------------------------------------------------------------------------------
// Cargo trousers (`cargo-waist.ts`, `cargo-pockets.ts`, `cargo.ts`)

/** `trouser(...)` result (`cargo-waist.ts`). */
export interface CargoLegs {
  point(sign: number, u: number, h: number, lift?: number): Vector3
  hem(u: number): number
}

/** `cargoWaist(b, body, frame)` callable surface with attached helpers (`cargo-waist.ts`). */
export interface CargoWaistSurface {
  (t: number, d?: number, lift?: number): Vector3
  rise(t: number, d?: number): number
  mm: number
  width: number
  front(x: number, y: number): number
  legs(ease: number, length: number): CargoLegs
}

/** Fit parameters of `cargo.ts`. */
export type CargoFit = {
  length: number
  ease: number
}

/** Parametric patch evaluator in `cargo.ts` / `cargo-pockets.ts`. */
export type CargoPatch = (x: number, y: number, lift: number) => Vector3

/** Arguments passed from `cargo.ts` to `cargoPockets`. */
export interface CargoPocketsArgs {
  b: NightBuilder
  P: (u: number, h: number, w?: number) => Vector3
  section: (name: string, n: number, m: number, sample: GridSample) => GridPanel
  button: (patch: CargoPatch, x: number, y: number, r: number, offset: number) => void
  welt: (
    n: number,
    curve: (u: number, q: number, l: number) => Vector3,
    width?: number,
    base?: number,
    thread?: boolean,
  ) => void
  sign: number
  mm: number
  ease: number
}

// ---------------------------------------------------------------------------------------------
// Checked shirt (`checkShirt.ts`)

/** Fit regions of `checkShirt.ts`. */
export type CheckShirtRegions = FitRegions<{
  whole: {length: number; ease: number}
  sleeves: {length: number; ease: number}
}>

/** Elbow-bend sleeve deforming callback with its blend weight (`checkShirt.ts` `pose`). */
export interface SleeveBend {
  (p: Vector3, x: number, h: number, z: number): void
  amount: number
}

// ---------------------------------------------------------------------------------------------
// Cutoff denim shorts (`cutoff.ts`)

/** Fit regions of `cutoff.ts`. */
export type CutoffRegions = FitRegions<{
  whole: {ease: number; length: number}
  waistband: {height: number}
  fringe: {scale: number}
}>

/** A relaxed quarter panel of `cutoff.ts` with its side tags. */
export type CutoffPanel = GridPanel & {
  front: boolean
  sign: number
}

// ---------------------------------------------------------------------------------------------
// Moto jacket (`motoJacket.ts`, `moto-trim.ts`)

/** Fit regions of `motoJacket.ts`. */
export type MotoRegions = FitRegions<{
  whole: {length: number; ease: number}
  sleeves: {length: number; ease: number}
}>

/** A fitted panel read at `u`, `v`, raised `h` mm off its surface (`moto-trim.ts`). */
export type MotoSurface = (u: number, v: number, h?: number) => SurfacePoint

// ---------------------------------------------------------------------------------------------
// Classic trousers (`trouser-block.ts`, `trousers.ts`)

/** The settings of the classic trousers, mm (`length` in percent of the inseam, `press` in percent). */
export type TrouserFit = {
  length: number
  waistHeight: number
  thighEase: number
  kneeEase: number
  hem: number
  break: number
  pleat: number
  press: number
  shoe: number
}

/** The convex outline of a horizontal slice of the body, mm. */
export interface BodySection {
  girth: number
  x: number
  z: number
  /** Distance from a centre to the outline towards a direction. */
  reach(cx: number, cz: number, dx: number, dz: number): number
}

/** What the trousers read off the wearer: joint and fork heights, girths and slices, mm. */
export interface TrouserMeasures {
  scale: number
  hip: number
  knee: number
  ankle: number
  fork: number
  thigh: number
  calf: number
  section(y: number, leg: boolean): BodySection
  /** The centre of the left leg at a height, along the bones. */
  axis(y: number, axis: 'x' | 'z'): number
}

/** Radius at a depth below the waist and an angle from the front. */
export type TrouserProfile = (depth: number, angle: number) => number
