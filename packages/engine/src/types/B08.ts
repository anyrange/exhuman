// Batch B08 (portrait): the eyes, brows, lashes, teeth, hair caps and skin accents fitted to the
// welded neutral template, their materials and the Creator eye, makeup and head presets.
// Types only. Worker entry points reach several portrait modules (surface, eye-motion, scalp,
// pigment, brows, attachment), so nothing here names a DOM-only type and this file does not
// import types/context.ts.
import type {
  BufferGeometry,
  Color,
  DataArrayTexture,
  IUniform,
  Material,
  Matrix4,
  Matrix3,
  Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type {EpicArchive} from './engine.ts'
import type {HeadFrame} from './frame.ts'
import type {StubbleOptions} from '../portrait/stubble.ts'
import type {Surface} from '../portrait/surface.ts'
import type {AppearanceSliders, HairCut, Look, ShadeMode} from './state.ts'

// ---------------------------------------------------------------------------------------------
// The head frame and the body the portrait reads

/** The body fields the portrait modules read (`createPortrait(body)`, an epic engine root). */
export type PortraitSource = Pick<EpicArchive, 'anchor' | 'triangles' | 'topology'>

/** An atlas the teeth or lash cards are drawn from (`head/index.ts` `layout.teethAtlas`, `lashAtlas`). */
export interface HeadAtlas {
  /** Atlas vertex → head part vertex. */
  vertex: Uint16Array
  faces: Uint16Array
  uv: Float32Array
}

/** `HeadFrame.layout` (`head/index.ts` `presentation`): the rest parts and the tables of the rig. */
export interface PortraitLayout {
  /** Row-major 3×4 DNA → welded template transform. */
  dnaToAnchor: Float32Array
  lashBase: Float32Array
  /** Index of `eyeBlinkL` / `eyeBlinkR` in `raw`. */
  blinkLeft: number
  blinkRight: number
  teethBase: Float32Array
  eyeLeftBase: Float32Array
  eyeRightBase: Float32Array
  teeth: Uint16Array
  toothUV: Float32Array
  eyeLeft: Uint16Array
  eyeRight: Uint16Array
  teethAtlas: HeadAtlas
  lashAtlas: HeadAtlas
  strips: Uint16Array
  stripCounts: Uint8Array
  stripTop: Uint8Array
}

/** A fitted head as the portrait reads it: `raw` is the rig control vector, `layout` the rig tables. */
export interface PortraitHead extends HeadFrame {
  raw: Float32Array
  layout: PortraitLayout
  /** Head anatomy sliders by side (`settings.anatomy`). */
  brows: BrowAnatomy | undefined
}

/** A part of the head frame with its own rest copy in the layout (`${part}Base`). */
export type HeadGlobePart = 'eyeLeft' | 'eyeRight'

// ---------------------------------------------------------------------------------------------
// Options: the look as `studio/figure.ts` hands it to the portrait

/** `Look` without its open index signature, so `Omit` keeps the named keys. */
export type LookFields = {
  [K in keyof Look as string extends K ? never : number extends K ? never : K]: Look[K]
}

/** Viewport modes the portrait tells apart (`look.shade`, with 'rig' drawn as 'clay'). */
export type PortraitMode = ShadeMode

/**
 * The options of `portrait.update` (`studio/figure.ts`): the look with the colours as linear
 * `Color`s, the viewport mode, the body frame score and the hair cut to show. The Creator dental
 * and lash sets are the checked ones (`app/storage.ts` runs `dentalSettings`, `lashSettings`).
 */
export type PortraitOptions = Omit<LookFields, 'skin' | 'hairColor' | 'hair' | 'creatorDental' | 'creatorLashes'> & {
  skin: Color
  hairColor: Color
  hair: HairCut
  creatorDental?: DentalSettings | undefined
  creatorLashes?: LashSettings | undefined
  mode: PortraitMode
  /** The body frame score, −1..1. */
  frame: number
  /** Keep the portrait style while a body slider drags. */
  bodyEditing?: boolean
  [key: string]: unknown
}

/** The parts of a body frame `portrait.update` reads. */
export interface PortraitFrame {
  positions: Float32Array
  head?: PortraitHead | undefined
  rest?: {head?: PortraitHead | undefined}
  preview?: {pupil?: number; scalp?: PortraitHead | undefined}
}

// ---------------------------------------------------------------------------------------------
// complexion.ts

/** One row of `appearanceControls`. */
export interface AppearanceControl {
  id: keyof AppearanceSliders
  label: string
  group: string
  type: 'range' | 'color'
  min: number
  max: number
  step: number
  default: string | number
}

/** The look fields `complexionUniforms().update` reads. */
export type ComplexionLook = Partial<AppearanceSliders> & {
  lipMap?: string | null | undefined
  lowerLipShade?: number | undefined
}

/** The uniforms `complexionUniforms` builds; the skin material reads `dermis` and `skinFinish`. */
export interface ComplexionUniforms {
  eyeClosure: IUniform<Vector2>
  /** Three 384² RGBA layers built from a `Uint8Array`: relief, the face map, body patches. */
  dermis: IUniform<DataArrayTexture & {image: {data: Uint8Array}}>
  skinFinish: IUniform<Vector4>
  cosmetics: IUniform<Vector3>
  enamelTint: IUniform<Color>
  vermilionTint: IUniform<Color>
  lipFinish: IUniform<Vector4>
  lipBounce: IUniform<number>
  lipShelfShade: IUniform<number>
  lipResponse: IUniform<Vector2>
  lowerLipTint: IUniform<Color>
  lipControls: IUniform<Vector3>
}

/** `complexionUniforms()`. B07's `ComplexionSlice` is the part of it the skin material takes. */
export interface Complexion {
  uniforms: ComplexionUniforms
  update(look: ComplexionLook): void
  dispose(): void
}

/** The body fields `featureMasks` reads. */
export interface FeatureBody {
  anchor: Float32Array
  engine: 'epic' | 'momentum'
  /** One nail weight per welded vertex (epic only). */
  nailMask?: ArrayLike<number> | undefined
}

// ---------------------------------------------------------------------------------------------
// accents.ts, pigment.ts, periocular.ts

/** A linear RGB multiplier per welded vertex and its update. */
export interface TintLayer {
  tint: Float32Array
}
export interface Pigmentation extends TintLayer {
  update(m: number, hair?: string, density?: number): boolean
}
export interface Accents extends TintLayer {
  update(options: StubbleOptions, dirty: boolean, style: BrowStyle): boolean
}
export interface Periocular extends TintLayer {
  update(head: Pick<HeadFrame, 'anchor'> | undefined, dirty: boolean): boolean
}

// ---------------------------------------------------------------------------------------------
// brows.ts

/** Head anatomy sliders by side (`settings.anatomy`), −100..100. */
export type BrowAnatomy = Partial<Record<'left' | 'right', Record<string, number | undefined>>>

/** One side of a brow style (`browStyle` `sides`). */
export interface BrowSide {
  start: number
  shift: number
  drop: number
  end: number
  head: number
  peak: number
  dip: number
  bend: number
  inner: number
  middle: number
  outer: number
  body: number
  brush: number
  tuft: number
  gauge: number
  fan: number
  spread: number
}

/** `browStyle(options, m, anatomy)`: the brow shape for the pigment, the strands and the accents. */
export interface BrowStyle {
  length: number
  soft: number
  strength: number
  start: number
  span: number
  m: number
  density: number
  /** Right, then left. */
  sides: BrowSide[]
  key: string
}

/** The look fields `browStyle` reads. */
export interface BrowOptions {
  browLength?: number | undefined
  browSoftness?: number | undefined
  browDensity?: number | undefined
}

// ---------------------------------------------------------------------------------------------
// attachment.ts

/** Moves bound points with the head: writes into `dst`. */
export type Deform = (dst: Float32Array, head?: Pick<HeadFrame, 'anchor' | 'scale'> | undefined) => void
/** `projector(...)`: binds source points to the skin triangles under them. */
export type Binder = (src: Float32Array) => Deform
/** A triangle of the projector's grid in projected coordinates. */
export interface ProjectedTriangle {
  x: number
  y: number
  z: number
  u: number
  v: number
  xx: number
  xy: number
  yx: number
  yy: number
}
/** The binding `attachments` caches per object. */
export interface BoundObject {
  warp: Deform
  frame: string | undefined
  head?: Pick<HeadFrame, 'anchor' | 'scale'> | undefined
}

// ---------------------------------------------------------------------------------------------
// scalp.ts, hair.ts, groom.ts

/** `scalpRadius(...)`: the skull radius at an azimuth and elevation, millimetres. */
export type ScalpRadius = (a: number, b: number) => number

/** A sample of the hair chart (`chart(...).sample`), filled in place. */
export interface ScalpSample {
  lift: number
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  flow: number
  rho: number
  tone: number
  fade: number
}

/** `chart(radius, crop)`: the hair growth field of a cut. */
export interface HairChart {
  axis: Vector3
  front: Vector3
  origin: Vector3
  pole: Vector3
  sample(a: number, latitude: number, out: ScalpSample): ScalpSample
}

/** A hair `Surface` with the per-vertex hairline fade and, for the cap, the ring size of its UV seam. */
export type HairLayerSurface = Surface & {fade?: number[]; wrap?: number}

/** `grow(...)`: a point a distance along a lock, shifted sideways. */
export interface GrowAt {
  (distance: number, slide: number, out: ScalpSample): void
  lengthMM: number
}

// ---------------------------------------------------------------------------------------------
// eye-motion.ts

/** One step of the idle eye motion: gaze offsets, blink and squeeze, pupil change. */
export interface EyeFrame {
  x: number
  y: number
  blink: number
  squeeze: number
  pupil: number
}
/** The cursor target of the eyes, in the native signed look channels. */
export interface EyePointer {
  x: number
  y: number
}
/** A gaze sample `eyeChannels` turns into raw controls (`squeeze` optional). */
export interface EyeSample {
  x: number
  y: number
  blink: number
  squeeze?: number | undefined
  pupil?: number | undefined
}

// ---------------------------------------------------------------------------------------------
// eye-settings.ts, creator-eyes.ts

/** An eye field (`eyeFields`): an appearance control of the Eyes group or an extra iris control. */
export interface EyeField {
  id: string
  label: string
  default: string | number
  min: number
  max: number
  step: number
  group?: string
  type?: string
}

/** Per-side eye overrides (`look.eyeSides`). */
export type EyeSides = Partial<Record<'left' | 'right', Record<string, unknown>>>

/** A Creator eye parameter value: a number, an RGBA colour, a flag or an enum string. */
export type CreatorEyeValue = number | number[] | boolean | string
/** A Creator eye group (`Iris`, `Pupil`, `Cornea`, `Sclera`). */
export type CreatorEyeGroup = Record<string, CreatorEyeValue>
/** One Creator eye. */
export type CreatorEye = Record<string, CreatorEyeGroup>
/** The Creator eye pair (`look.creatorEyes`). */
export interface CreatorEyes {
  EyeLeft: CreatorEye
  EyeRight: CreatorEye
}

/**
 * One Creator eye as the atlas bakes it (the groups `checkedPair` keeps). A type literal, so a
 * checked `CreatorEye` narrows to it with a plain `as`.
 */
export type CreatorEyeMaterial = {
  Iris: {
    IrisRotation: number
    PrimaryColorU: number
    PrimaryColorV: number
    SecondaryColorU: number
    SecondaryColorV: number
    ColorBlend: number
    ColorBlendSoftness: number
    ShadowDetails: number
    LimbalRingSize: number
    LimbalRingSoftness: number
    GlobalSaturation: number
    LimbalRingColor: number[]
    GlobalTint: number[]
    IrisPattern: string
    BlendMethod: string
  }
  Pupil: {Dilation: number; Feather: number}
  Cornea: {Size: number; LimbusSoftness: number; LimbusColor: number[]}
  Sclera: {
    Rotation: number
    TransmissionSpread: number
    VascularityIntensity: number
    VascularityCoverage: number
    Tint: number[]
    TransmissionColor: number[]
    bUseCustomTint: boolean
  }
}

/** `portrait/creator-eye-data.json` in the epic tables. */
export interface CreatorEyeData {
  /** The default pair. */
  initial: CreatorEyes
  /** Default values by group, the reference for each parameter's kind. */
  reset: CreatorEye
  /** `[min, max]` of the numeric parameters by group. */
  ranges: Record<string, Record<string, [min: number, max: number]>>
  /** Built-in presets. */
  stock: (CreatorEyes & {label: string})[]
  /** Material constants by name. */
  constants: Record<string, number | number[]>
}

/** An eye preset file (`humanoit.eyes/1`), or the procedural form (`humanoit.procedural-eyes/1`). */
export interface EyePresetFile {
  format: string
  name: string
  eyes?: CreatorEyes
  left?: Record<string, unknown>
  right?: Record<string, unknown>
}

/** The look fields that say whether the Creator eyes drive the eyes (`creatorEyesOn`). */
export interface EyeSourceFields {
  eyeSource?: string | undefined
  creatorEyes?: CreatorEyes | undefined
}

/** The look fields the eye settings read and paint. */
export interface EyeLookFields extends EyeSourceFields {
  eyeSides?: EyeSides | undefined
  [key: string]: unknown
}

/** A named Creator character (`creator-character-data.json`): its eye, head and makeup settings. */
export interface CreatorCharacter {
  EyesSettings?: CreatorEyes
  HeadModelSettings?: {Teeth?: Record<string, unknown>; Eyelashes?: Record<string, unknown> & {Type?: string}}
  MakeupSettings?: Record<string, unknown>
}

// ---------------------------------------------------------------------------------------------
// head-properties.ts, head-material.ts, lash-color.ts

/**
 * Creator dental settings (`dentalSettings`): RGBA colours, plaque and the exhuman shifts. Type
 * literals, like `LashSettings`, so both fit `look.creatorDental` (`CreatorParameters`).
 */
export type DentalSettings = {
  TeethColor: number[]
  GumColor: number[]
  PlaqueColor: number[]
  PlaqueAmount: number
  Whiteness?: number
  GumTone?: number
}
/** Creator lash settings (`lashSettings`). */
export type LashSettings = {
  UpperLength: number
  LowerLength: number
  FibreWidth: number
  Curl: number
  Fan: number
  Clumping: number
  DyeColor: number[]
  Melanin: number
  Redness: number
  Roughness: number
  SaltAndPepper: number
  Lightness: number
  bEnableGrooms: boolean
}
/** The lash fields `lashColor` reads. */
export interface LashPigment {
  Melanin: number
  Redness: number
  DyeColor: ArrayLike<number>
}

/** `portrait/head-textures.json` in the epic tables: the size and digest of each head texture. */
export type HeadTextureTable = Record<string, {bytes: number; pixels: string; shape: number[]; sha256: string}>

/** The image `head-material.ts` decodes (an `HTMLImageElement` in the page). */
export type HeadImage = CanvasImageSource & {width: number; height: number}

/** The look fields the head materials read (material slots, Creator dental and lashes). */
export interface HeadMaterialOptions {
  creatorDental?: DentalSettings | undefined
  creatorLashes?: LashSettings | undefined
  creatorMaterials?: unknown
  [key: string]: unknown
}

/** A head part with an update and a dispose (`articulation.ts` parts, `lashCards`). */
export interface HeadPart {
  update(head: PortraitHead | undefined, options?: HeadMaterialOptions): void
  dispose(): void
}

/** Writes the atlas vertices of a head part into a geometry's positions. */
export type UpdatePositions = (g: BufferGeometry, vertex: ArrayLike<number>, src: ArrayLike<number>) => void

/** A lash fibre of `lashFibres`: its strip cursor and shape. */
export interface LashRef {
  cursor: number
  steps: number
  across: number
  drift: number
  radius: number
  top: number
  length: number
  curl: number
}
/** A clump of lash fibres (`lashClusters`). */
export interface LashGroup {
  members: {x: number; offset: number; follow: number}[]
  reach: number
  sway: number
}

// ---------------------------------------------------------------------------------------------
// makeup.ts, makeup-material.ts

/** A Creator makeup layer value: an RGBA colour, a number, a flag or a type name. */
export type MakeupValue = number | number[] | boolean | string
/** A makeup document (`checkedMakeup`): layer → parameter → value. */
export type Makeup = Record<string, Record<string, MakeupValue>>
/** The four layers `makeupFor` returns, as `makeupMaterial` reads them. */
export interface MakeupLayers {
  Foundation: {
    bApplyFoundation: boolean
    PresetIndex: number
    Color: number[]
    Intensity: number
    Roughness: number
    Concealer: number
  }
  Eyes: {
    Type: string
    Edge: number
    SecondaryStrength: number
    PrimaryColor: number[]
    SecondaryColor: number[]
    Roughness: number
    Opacity: number
    Metalness: number
  }
  Blush: {Type: string; Color: number[]; Intensity: number; Roughness: number}
  Lips: {Type: string; Color: number[]; Roughness: number; Opacity: number; Metalness: number}
}
/** The look fields the makeup reads. */
export interface MakeupLook {
  creatorMakeup?: Makeup | undefined
  makeupBase?: string | undefined
  skin?: string | undefined
  shade?: string | undefined
}
/** A decoded makeup mask (`decodeMask`). */
export interface MakeupMask {
  data: Uint8Array
  size: number
  channels: number
}
/** The uniforms of `makeupMaterial`: fixed ones plus `paint<Key>` colours and `paint<Group>Mask` textures. */
export type MakeupUniforms = {
  makeupOn: IUniform<boolean>
  paintShape: IUniform<Vector2>
  paintFlags: IUniform<Vector4>
  paintOpacity: IUniform<Vector4>
  paintFinish: IUniform<Vector4>
  paintExtra: IUniform<Vector3>
} & Record<string, IUniform>

// ---------------------------------------------------------------------------------------------
// eye-graph.ts, eye-accessories.ts

/** `portrait/eye-graphs.json` in the epic tables: the eye shell and tear film material graphs. */
export interface EyeGraphTable {
  hashes: string[]
  /** Default parameters of the eye occlusion shell. */
  shell: Record<string, number | number[]>
  /** Default parameters of the tear film. */
  tear: Record<string, number | number[]> & {Metallic: number}
  /** Channel names per mask (outer, top, inner, bottom). */
  masks: string[][]
  offsets: [number, number][]
  blurScale: number
  shift: number
  frequency: number
  normalScale: number
  normalStrength: number
}
/** A material source of an eye accessory slot (`look.creatorMaterials.items[key].source`). */
export interface EyeGraphSource {
  parent: string
  parameters: Record<string, unknown>
}
/** An editable graph field (`graphFields`). */
export interface GraphField {
  id: string
  label: string
  step: number
  min: number
  max: number
  unit: string
  default: number
}
/** An eye accessory slot as `materialSlot` returns it. */
export interface EyeAccessorySlot {
  source: EyeGraphSource
  graph?: Record<string, unknown> | undefined
  color?: string | undefined
  strength: number
}
/** The look fields `prepareEyeSurfaces` reads. */
export interface EyeSurfaceLook {
  creatorMaterials?: {items?: Record<string, {source?: EyeGraphSource} | undefined>} | undefined
}
/** A layer material of an eye accessory and its update from the slot. */
export interface EyeAccessoryStyle<M extends Material = Material> {
  mat: M
  update(item: EyeAccessorySlot): void
}
/** An eye accessory mesh (`layer`): shown per slot, its points refitted per head. */
export interface EyeAccessoryLayer {
  show(item: EyeAccessorySlot | false | null | undefined): void
  set(points: ArrayLike<number>, matrix: Matrix4): void
  dispose(): void
}

// ---------------------------------------------------------------------------------------------
// iris.ts, eye-atlas.ts, cornea.ts

/** The look fields `irisEditor().update` reads. */
export interface IrisLook extends EyeSourceFields {
  eyeWetness?: number
  eyeIrisDepth?: number
  eyeColor?: string
  eyeIris?: number
  eyePupil?: number
  eyeRing?: number
  eyeVeins?: number
  eyeVesselReach?: number
  eyeFibres?: number
  eyeFractal?: number
  eyeCrypts?: number
  eyeFurrows?: number
  eyeRelief?: number
  eyeRotation?: number
  eyeSeed?: number
  eyeInnerColor?: string
  eyeInnerMix?: number
}
/** The per-side template `iris.ts` caches: sclera base, stroma atlas, vessel and iris samples. */
export interface IrisField {
  base: Uint8Array
  atlas: Float32Array
  seed: number
  vessels: Uint32Array
  samples: Float32Array
}
/** The uniforms of the cornea material: its own, plus the material slots' `tint<Key>` and `finish<Key>`. */
export interface CorneaUniforms {
  eyeAxis: IUniform<Matrix3>
  eyeOffset: IUniform<Vector3>
  eyeCentre: IUniform<Vector2>
  /** 33 upper and lower lid heights, interleaved. */
  eyeLids: IUniform<Float32Array>
  eyeSpan: IUniform<Vector2>
  creatorEye: IUniform<number>
  irisNormalField: IUniform<Texture>
  eyeRadius: IUniform<number>
  eyeWet: IUniform<number>
  eyeDepth: IUniform<number>
  eyePulse: IUniform<number>
  /** The slot of this eye (`tintEyeLeft` or `tintEyeRight`). */
  tintGlobe?: IUniform<Vector4>
  finishGlobe?: IUniform<Vector4>
  [key: string]: IUniform<unknown> | undefined
}

/** A source map of the eye atlas being fetched. */
export interface EyeMapRecord {
  load?: Promise<Uint8Array>
  bytes?: Uint8Array
}
/** The WebGL 2 eye baker (`makeBaker`). */
export interface EyeBaker {
  bake(eye: CreatorEyeMaterial, centre: number[], out: Uint8Array, normals: Uint8Array): boolean
  lost(): boolean
}
