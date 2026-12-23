// The studio as other directories use it: `studio/stage.ts` `createStage` (`ctx.stage`),
// `studio/figure.ts` `createFigure` (`stage.figure`), `studio/view.ts` `cameraTools`
// (`ctx.view`), the light moods of `studio/rig-light.ts`, and the capture output of
// `app/photo.ts`. Members built by other studio modules are bridge types (see engine.ts).
import type {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import type {EpicEngine} from './engine.ts'
import type {BodyFrame} from './frame.ts'
import type {Vec3} from './geometry.ts'
import type {CameraOptics, Look, Viewpoint} from './state-link.ts'

/** Camera compositions (`studio/view.ts` `crops`). */
export type CropId =
  | 'full'
  | 'far'
  | 'head'
  | 'eyes'
  | 'mouth'
  | 'torso'
  | 'hips'
  | 'handPair'
  | 'hands'
  | 'legs'
  | 'feet'

/** Which side a crop or eye selection shows (`ctx.side`, `ctx.eyeSelection`). */
export type Side = 'left' | 'both' | 'right'

/** Named camera angles (`studio/view.ts` `views`). */
export type ViewId = 'front' | 'threeQuarter' | 'left' | 'right' | 'back' | 'top' | 'bottom'

/** The angle argument of `view.focus`: a named view, or a close-up of hands or feet. */
export type FocusAngle = ViewId | 'surface' | 'dorsal' | 'toes' | 'profile' | null

/** Light moods (`studio/rig-light.ts` `moods`); `look.light` holds one. */
export type LightMoodId = 'nocturne' | 'daylight' | 'sand' | 'graphite' | 'softbox' | 'even'

/** `[color, intensity]` of one studio light. */
export type LightSetting = [color: number, intensity: number]

/** One mood of `studio/rig-light.ts` `moods`. */
export interface LightMood {
  name: string
  /** CSS background of the viewport and of opaque captures. */
  bg: string
  hemi: [sky: number, ground: number, intensity: number]
  key: LightSetting
  fill: LightSetting
  edge: LightSetting
  back: LightSetting
  /** 1 for a dark backdrop, 0 for a light one. */
  deep: number
  elevation?: number
  rotation?: number
  turn?: number
  /** Strength of the key's shadow until the look sets one, 0 to 1. */
  shadow?: number
}

/** `createStage(host, body, options)`. */
export interface StageOptions {
  panOnDrag?: boolean
}

/** `stage.render(options)`: `studioOnly` draws a full-detail still (no deferred temporal samples). */
export interface RenderOptions {
  studioOnly?: boolean
}

/** The look a presenter receives: the project's look plus the editor's drag flags (`app/editor.ts` `draw`). */
export type PresentedLook = Look & {
  bodyEditing?: boolean
  fixedGround?: boolean
}

/** An `onUpdate` layer: runs before each stage update and may return a replacement look. */
export type StageLayer = (frame: BodyFrame, look: PresentedLook) => PresentedLook | undefined | void

/** The surface fields `previewSurface` reads (`studio/stage.ts`, `studio/figure.ts`). */
export interface SurfacePreview {
  positions: Float32Array
  normals: Float32Array
  values?: BodyFrame['values']
}

// Members built by other studio and portrait modules (bridges; see engine.ts).
export type QualityPipeline = ReturnType<typeof import('../studio/quality-pipeline.ts').qualityPipeline>
export type StudioLight = ReturnType<typeof import('../studio/rig-light.ts').makeLight>
export type StudioFloor = ReturnType<typeof import('../studio/floor.ts').createFloor>
export type StudioWire = ReturnType<typeof import('../studio/wire.ts').createWire>
export type BodySurface = Awaited<ReturnType<typeof import('../studio/fabric.ts').createSurface>>
export type Portrait = ReturnType<typeof import('../portrait/index.ts').createPortrait>
export type HairStudio = ReturnType<typeof import('../hair-studio/index.ts').hairStudio>
export type StrandShadows = ReturnType<typeof import('../hair-studio/strand-shadow.ts').createStrandShadows>
export type Skirt = ReturnType<typeof import('../skirt/index.ts').createSkirt>
export type FigureWardrobe = ReturnType<typeof import('../wardrobe/index.ts').createWardrobe>

/** `stage.figure`: the body mesh and everything attached to it (`studio/figure.ts` `createFigure`). */
export interface Figure {
  body: EpicEngine
  group: Group
  mesh: Mesh
  geometry: BufferGeometry
  /** Epic only. */
  portrait: Portrait | null
  /** Epic only; the hair studio of the portrait. */
  studio: HairStudio | null
  strandShadows: StrandShadows | null
  skirt: Skirt | null
  wardrobe: FigureWardrobe | null
  surface: BodySurface
  update(frame: BodyFrame, look?: PresentedLook, contactOnly?: boolean): void
  previewSurface(frame: SurfacePreview): void
  updatePolish(look: Look): void
  exportNormals(): BufferAttribute
  /** Plays or ends an eye-motion sample; `false` when nothing changed. */
  animateEyes(sample: unknown, settings?: unknown): boolean
  dispose(): void
}

/** `stage.reference`: the comparison figure shown beside the main one (`stage.compare`). */
export interface Comparison {
  figure: Figure
  model: BodyFrame
  look: PresentedLook
  floor: StudioFloor
  wire: StudioWire
  caption: unknown
  stature: number
}

/** `ctx.stage` (`studio/stage.ts` `createStage`). */
export interface Stage {
  renderer: WebGLRenderer
  quality: QualityPipeline
  /** Replaces the live draw (reference board, hair preview); `null` restores the studio draw. */
  setPreview(draw: (() => void) | null): void
  readonly camera: PerspectiveCamera | OrthographicCamera
  setProjection(ortho?: boolean): void
  /** Focal length in millimetres. */
  setLens(mm: number): void
  setOptics(state: CameraOptics): void
  /** Vertical fraction of the viewport the figure fills when framed. */
  padding(): number
  orbit: OrbitControls
  scene: Scene
  /** Frames the figure (and the comparison) in the viewport. */
  frame(): void
  render(options?: RenderOptions): void
  /** Draws the shadow under the feet for the frame on show. Playback refreshes it ten times a second. */
  settleFloor?(): void
  /** Presents a solved frame; `fit` reframes the camera, `contactOnly` keeps pose, camera and styling. */
  update(frame: BodyFrame, look?: PresentedLook, fit?: boolean, contactOnly?: boolean, draw?: boolean): void
  previewSurface(frame: SurfacePreview): void
  onRender: Set<() => void>
  onUpdate: Set<StageLayer>
  /** Runs in each stage update once the figure, its head and its hair stand in the new frame. */
  onPosed: Set<(frame: BodyFrame) => void>
  light: StudioLight
  floor: StudioFloor
  figure: Figure
  compare(model: BodyFrame | null, look: Look, caption?: unknown): Promise<void>
  clearComparison(): void
  setCropDepth(depth: number, gate?: number): void
  readonly cropDepth: number
  readonly cropGate: number
  readonly floors: StudioFloor['floor'][]
  readonly baseDistance: number
  /** The last presented frame (`undefined` before the first update). */
  readonly model: BodyFrame | undefined
  readonly look: PresentedLook | undefined
  readonly reference: Comparison | null
  dispose(): void
  /** Called by `studio/view.ts` when an orbit gesture starts. Nothing sets it today. */
  onInteraction?: () => void
}

/** `ctx.view` (`studio/view.ts` `cameraTools(stage, host)`). */
export interface CameraTools {
  focus(crop?: CropId, angle?: FocusAngle, animated?: boolean, side?: Side): void
  /** Frames a set of points. */
  detail(points: Vec3[]): void
  orient(id: ViewId, animated?: boolean): void
  rotate(dx: number, dy: number): void
  pan(dx: number, dy: number): void
  zoom(factor: number, animated?: boolean): void
  stop(): void
  /** The label of the current composition. */
  name(): string
  /** Starts or stops the turntable; `true` when it started. */
  turntable(): boolean
  save(crop: CropId, side: Side): Viewpoint
  /** Restores a saved viewpoint; invalid input is ignored. */
  restore(input: unknown): void
  readonly spin: boolean
  dispose(): void
}

/**
 * A still from `app/photo.ts` `photo(ctx, max, square, transparent, res)`: a 2D canvas with the
 * backdrop painted unless transparent. `thumbnail(ctx)` encodes a 240² JPEG data URL from it.
 */
export type Photo = HTMLCanvasElement
