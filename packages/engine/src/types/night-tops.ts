// Night garments from the eyelet belt to the long tee: hardware, the glasses optics pass,
// high-tops, hip chain, hoodie, crew-neck knit, lace-tie top and long tee. Nothing here names a
// DOM-only type or imports `context.ts` or `stage.ts`, because worker programs reach this file.
import type {Camera, Object3D, Vector3, WebGLProgramParametersWithUniforms, WebGLRenderer} from 'three'
import type {NightBuilder, NightCut} from './night-outerwear.ts'
import type {NumericArray} from './geometry.ts'
import type {FitRegions} from './state.ts'

// ---------------------------------------------------------------------------------------------
// Shared shader and curve helpers

/** Single-argument `onBeforeCompile` wrapper used by night garment finishes. */
export type ShaderCompile = (shader: WebGLProgramParametersWithUniforms, renderer?: WebGLRenderer) => void

/** Optional flags passed to `finish(material, region, options)` (`knitCrew-yarn.ts`, `tourTee-print.ts`). */
export interface FinishOptions {
  precompile?: boolean
  preset?: string
}

/** Per-vertex occlusion callback for `hipChain-hardware.ts` `wire`. */
export type WireShade = (i: number, angle: number, point: Vector3) => number

/** Arc-length table returned by `hipChain-hardware.ts` `spaced`. */
export interface SpacedCurve {
  at(f: number): number
  length: number
}

// ---------------------------------------------------------------------------------------------
// Eyelet belt (`eyeletBelt.ts`) and hip chain (`hipChain.ts`)

/** Fit parameters of `eyeletBelt.ts` (`whole`). */
export type EyeletBeltFit = {
  height: number
  offset: number
}

/** Fit parameters of `hipChain.ts` (`whole`). */
export type HipChainFit = {
  offset: number
  height: number
}

/** Callable hip contour returned by `plaidMini-waist.ts` `plaidContour`. */
export interface HipContour {
  (angle: number, depth: number): {x: number; z: number}
  unit: number
}

// ---------------------------------------------------------------------------------------------
// Glasses (`glasses.ts`, `glasses-pass.ts`)

/** Glasses material region that switches off transmission during live preview. */
export type GlassesPreviewPart = 'whole' | 'lenses'

/** Fit parameters of `glasses.ts` (`whole`). */
export type GlassesFit = {
  scale: number
  height: number
  offset: number
}

/** Minimal renderer surface `glassesPass` wraps (`WebGLRenderer` or a test stub). */
export interface GlassesRenderer {
  render(scene: Object3D, camera: Camera): void
}

/** Returned wrapper of `glassesPass`. */
export interface GlassesPass {
  render(scene: Object3D, camera: Camera, live?: boolean): void
}

// ---------------------------------------------------------------------------------------------
// High-top sneakers (`highTops.ts`)

/** Fit parameters of `highTops.ts` (`whole`). */
export type HighTopFit = {
  ease: number
  height: number
  /** 0 is the roomy last, 100 sits close to the foot. */
  slim: number
}

/** Local builder used to build the cached high-top pattern (`bow` tracks loose lace weights). */
export interface HighTopBuilder extends NightBuilder {
  bow: number[]
}

/** Cached high-top pattern in local mm (`highTops.ts`). */
export interface HighTopPattern extends NightCut {
  occlusion: number[]
  bow: number[]
}

// ---------------------------------------------------------------------------------------------
// Hoodie (`hoodie.ts`) and crew knit (`knitCrew.ts`)

/** Fit regions of `hoodie.ts`. */
export type HoodieRegions = FitRegions<{
  whole: {ease: number; length: number}
  sleeves: {ease: number; length: number}
  hood: {height: number}
  cord: {length: number}
  pocket: {scale: number}
}>

/** Fit parameters of `knitCrew.ts` (`whole` and `sleeves`). */
export type KnitCrewWholeFit = {
  ease: number
  height: number
}

export type KnitCrewSleeveFit = {
  length: number
  ease: number
}

/** One sample of `knitCrew.ts` `strip`: position, knit-direction UV in mm and occlusion. */
export type KnitSample = [p: NumericArray, u: number, v: number, shade?: number]

/** A 3D joint coordinate triplet (`knitCrew.ts`). */
export interface JointPoint {
  x: number
  y: number
  z: number
}

// ---------------------------------------------------------------------------------------------
// Lace-tie top (`laceTie.ts`, `laceTie-flower.ts`) and long tee (`longTee.ts`)

/** Fit regions of `laceTie.ts`. */
export type LaceTieRegions = FitRegions<{
  whole: {ease: number; length: number}
  cuffs: {length: number}
  ties: {length: number}
}>

/** Fit parameters of `longTee.ts` (`whole` and `sleeves`). */
export type LongTeeFit = {
  length: number
  ease: number
}

/** Minimal 2D canvas surface used in DOM-guarded texture generators (compatible with WebWorker lib). */
export interface Canvas2DContextLike {
  fillStyle: string | CanvasPattern | CanvasGradient | null
  strokeStyle: string | CanvasPattern | CanvasGradient
  lineWidth: number
  lineJoin: CanvasLineJoin
  lineCap: CanvasLineCap
  globalAlpha: number
  globalCompositeOperation: GlobalCompositeOperation
  scale(x: number, y: number): void
  translate(x: number, y: number): void
  rotate(angle: number): void
  save(): void
  restore(): void
  resetTransform(): void
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
  ): void
  fill(path?: Path2D | CanvasFillRule, fillRule?: CanvasFillRule): void
  stroke(path?: Path2D): void
  fillRect(x: number, y: number, w: number, h: number): void
  createPattern(image: CanvasImageSource | Canvas2DElementLike, repetition: string | null): CanvasPattern | null
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient
  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData
  putImageData(imageData: ImageData, dx: number, dy: number): void
}

/** Minimal canvas element surface used by `document.createElement('canvas')` under WebWorker checks. */
export interface Canvas2DElementLike {
  width: number
  height: number
  getContext(contextId: '2d', options?: {willReadFrequently?: boolean}): Canvas2DContextLike | null
}

/** Minimal `document` surface for worker-checked modules guarded by `typeof document !== 'undefined'`. */
export interface CanvasDocumentLike {
  createElement(tagName: 'canvas'): Canvas2DElementLike
}
