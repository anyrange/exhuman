// The character document: the project state the editor holds as `ctx.s`, that `state.get` returns,
// that the journal stores and that a `.exhuman` project carries as `project.json` (plus
// `wardrobe.json`, `faces.json` and `lips.json`).
//
// Derived from the code that builds and checks it, not from samples:
//   app/models.ts       project(), lookFor()       the defaults of a new document
//   app/storage.ts      normalizeProject()         the codec every open and restore runs through
//   head/catalog.ts     faceSettings()             the head defaults
//   clothing/wardrobe.ts  buildGarment(), normalizeWardrobe()
//   studio/fabric.ts studioLook, portrait/complexion.ts, skin/parameters.ts  the look sliders
//   studio/close-light.ts, studio/view.ts, studio/optics.ts, hair-studio/curves.ts validateGroom(),
//   rig/schema.ts, dynamics/engine.ts profile(), epic/breasts.ts regionSettings()
//
// Older project versions are why several members are unions
// or optional. Nested catalogs that other modules validate (Creator skin, eyes, makeup and
// material parameter sets, garment patterns, groom edits) are typed only as deep as this
// document needs; the files of those modules own the detail.

import type {ClipRecipe, ImportedClip} from '@exhuman/contracts'
import type {Quaternion} from 'three'
import type {EpicEngine} from './engine.ts'

// ---------------------------------------------------------------------------------------------
// Primitives

/** `#rrggbb`. normalizeProject and the look validators reject other spellings. */
export type HexColor = string
/** A 64-character lowercase SHA-256 hex digest: the id of a content-addressed asset. */
export type AssetId = string
/** A random UUID (`crypto.randomUUID()`). */
export type Uuid = string
export type Vec3 = [number, number, number]
/** The body solver a document was made with; the format keeps the field. */
export type EngineId = 'epic'
export type Side = 'left' | 'right'
export type ViewSide = Side | 'both'
/** studio/view.ts `crops`. */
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
/** The studio light moods normalizeProject keeps; anything else becomes 'nocturne'. */
export type LightMood = 'nocturne' | 'sand' | 'daylight' | 'graphite' | 'softbox' | 'even'
/** Viewport shading; anything else becomes 'studio'. */
export type ShadeMode = 'clay' | 'wire' | 'rig' | 'studio'
/** The procedural hair cut of the look; anything else becomes 'none'. 'studio' means `look.groom`. */
export type HairCut = 'none' | 'crop' | 'bun' | 'studio'

// ---------------------------------------------------------------------------------------------
// Body

/**
 * Pinned body measurements by control id: the ids are '0'..'29' without the two
 * diagnostics '5' and '22' (epic/ranges.ts `bodyGroups`); metric controls are in cm and stay
 * within ±1000.
 */
export type BodyTargets = Record<string, number>

/** epic/ranges.ts `defaultRanges`, merged under the saved values. */
export interface BodyRanges {
  scaleByHeight: boolean
  unlock: boolean
  /** Range widening factor, clamped to 1..5 (default 2.5). */
  multiplier: number
  showMeasurements: boolean
  /** Present on documents saved with the Creator fit; only `true` turns it on. */
  creatorFit?: boolean
}

/** Per-side soft-tissue shape (epic/breasts.ts, epic/glutes.ts `regionSettings`). */
export interface TissueSettings {
  /** Control id → value; only nonzero values are kept, clamped to each control's range. */
  left?: Record<string, number>
  right?: Record<string, number>
  /** Physics (`firmness`, `damping`, `support`, 0..100), or `false` when switched off. */
  physics?: TissuePhysics | false
}
export interface TissuePhysics {
  firmness: number
  damping: number
  support: number
  enabled?: false
}

/**
 * Sculpt and survey detail (`s.detail`). Besides the named members it holds the sculpt amounts
 * of the survey/sections editor by name (e.g. `length`, `abdomen`, `armCap`), which
 * survey/legacy.ts and survey/sections.ts define; those stay open here.
 */
export interface BodyDetail {
  /** Anthropometric survey offsets by measure name (survey/legacy.ts `legacyDetail.survey`). */
  survey?: Record<string, number>
  /** The section profiles (survey/sections.ts validateSections). */
  sections?: BodySections
  breasts?: TissueSettings
  glutes?: TissueSettings
  /** 0..100. */
  muscleDefinition?: number
  /** Dropped by normalizeProject; only older files carry it. */
  definitionSource?: unknown
  [sculpt: string]: unknown
}
/** survey/sections.ts. Opaque here beyond the members normalizeProject reads. */
export interface BodySections {
  units?: unknown
  authored?: boolean
  surface?: {chestBlend?: number; [key: string]: unknown}
  [key: string]: unknown
}

/** A regional body blend layer (app/runtime.ts planBlend checks it). */
export interface BlendLayer {
  /** A region or group name of the preset library. */
  region: string
  type: 'Both' | 'Shape' | 'Skeleton'
  /** One to three donor bodies, each weighted 0..1. */
  sources: BlendSource[]
  /** The 429 raw controls the layer started from, each |x| < 500. */
  anchor?: number[] | null
  /** Body control id → pinned value (|v| ≤ 1000), as in `targets`. */
  pins?: BodyTargets | null
  [key: string]: unknown
}
export interface BlendSource {
  /** A preset key ('ue:…'), a built-in preset or the athletic body key. */
  key: string
  weight: number
}

/** The whole-body blend toward a donor (`s.blend`). */
export interface BodyBlend {
  /** 0 = no blend. */
  amount: number
  region: string
  /** Donor preset; removed when it is unavailable and unused. */
  key?: string
  /** Donor raw controls instead of a preset key. */
  raw?: number[]
  [key: string]: unknown
}

// ---------------------------------------------------------------------------------------------
// Pose and digits

/** Joint name → local XYZ rotation in degrees (each |x| ≤ 360). */
export type JointAngles = Record<string, Vec3>
/** Joint name → translation in metres (each |x| ≤ 4). */
export type JointTranslations = Record<string, Vec3>
/** Joint name → six offsets, each |x| ≤ 4 and the last three > −0.99 (normalizeProject). */
export type JointOffsets = Record<string, [number, number, number, number, number, number]>

/** extremities/rest-profile.ts restProfile(). */
export interface DigitRestProfile {
  enabled: boolean
  /** Five curl angles in degrees, thumb/big toe first. */
  curl: number[]
  /** 0..100. */
  tip: number
}
/** One side's digit overrides: control id → value, plus the rest profile. */
export interface DigitSide {
  relax?: DigitRestProfile
  [control: string]: number | DigitRestProfile | undefined
}
/**
 * Hand and foot pose (`s.digits`): shared control values by id (extremities/controls.ts
 * `digitControls`, e.g. `grip`, `palmCup`, `toeLift`, `ankleFlex`) and per-side overrides.
 */
export interface Digits {
  left: DigitSide
  right: DigitSide
  [control: string]: number | DigitSide | undefined
}

// ---------------------------------------------------------------------------------------------
// Head

/** What a person's face has beyond the sliders (`head/likeness.ts`). */
export interface Likeness {
  version: 1
  /** The correction of every region of the head: base64 of 16-bit numbers. */
  data: string
  /** 0..100. */
  strength: number
  /** The pictures it was found from, so that the same call does not read them again. */
  from: {picture: string; sha256: string}[]
}

/**
 * The face (`s.head`), head/catalog.ts faceSettings() merged under the saved values.
 * Slider values are −100..100, expression channels 0..1 (signed channels −1..1).
 */
export interface HeadSettings {
  /** Semantic face sliders by id (head/catalog.ts `controls`), −100..100. */
  values: Record<string, number>
  symmetry: boolean
  edits: Record<string, unknown>
  strokes: Record<string, unknown>
  pairedLayout: boolean
  /** Pinned sculpt landmarks. */
  pins: unknown[]
  /** Regional patch transforms by patch name. */
  transforms: Record<string, unknown>
  /** Face blend weights by region. */
  blend: Record<string, unknown>
  blendMode: string
  /** High-frequency detail texture; 0 = none, else the Creator face texture index + 1. */
  hfVariant: number
  hfStrength: number
  hfRegions: Record<string, unknown>
  /** Expression channels (head/catalog.ts `expressions`). */
  expression: Record<string, number>
  /** Raw rig channels set directly (e.g. by animation). */
  rawExpression: Record<string, number>
  /** A lash groom id (head/catalog.ts `lashes`): 'default', 'LongCurl', 'ShortFine', … */
  lashes: string
  /** Tooth controls by id (head/catalog.ts `teethControls`), plus `jawOpen`. */
  teeth: Record<string, number>
  globalDelta: number
  /** Face detail scale, 0..2. */
  detailScale: number
  /** Head scale (Creator HeadScale). */
  scale: number
  added: unknown[]
  removed: unknown[]
  /**
   * The face identity: 'neutral', a starter recipe id, a Creator preset 'ue:<name>' or an
   * imported face 'dna:<sha256>'.
   */
  preset: string
  /** A starter recipe whose settings produced `preset` (head/catalog.ts selectedPreset). */
  recipe?: string
  tissue?: true
  smileStyle?: string
  /** Applied face-edit steps (head/operations.ts checkFaceSteps), at most 512. */
  appliedBlends?: unknown[]
  /** Smoothing paint layer (head/smoothing.ts checkSmoothing). */
  smoothing?: Record<string, unknown>
  /** Neck fit control id → value (survey/neck.ts checkNeckFit). */
  neckFit?: Record<string, number>
  /** A person's own shape, found from pictures. */
  likeness?: Likeness
  anatomy?: Record<string, unknown>
  precision?: unknown
  [key: string]: unknown
}

// ---------------------------------------------------------------------------------------------
// Look: skin, eyes, makeup, hair, lights

/** portrait/complexion.ts `appearanceControls`: color fields are `#rrggbb`, the rest 0..100. */
export interface AppearanceSliders {
  skinTexture: number
  skinRoughness: number
  skinFlush: number
  skinFreckles: number
  eyeColor: HexColor
  eyeIris: number
  eyePupil: number
  eyeRing: number
  eyeVeins: number
  eyeVesselReach: number
  eyeIrisDepth: number
  eyeWetness: number
  browColor: HexColor
  browDensity: number
  browLength: number
  browSoftness: number
  lipColor: HexColor
  lipLowerColor: HexColor
  lipLowerMix: number
  lipTint: number
  lipGloss: number
  lipGradient: number
  lipFeather: number
  lipScattering: number
  lipDefinition: number
  lipCorners: number
  lipFine: number
  lipMapStrength: number
  lipBounce: number
  nailColor: HexColor
  nailTint: number
}

/** skin/parameters.ts `skinControls`. Mostly 0..100; the exceptions are noted (their min..max). */
export interface SkinSliders {
  /** 40..210 */
  skinTileWidth: number
  skinTileBump: number
  /** 0..200 */
  skinTileRough: number
  /** 0..200 */
  skinTileColor: number
  skinTileTint: number
  /** 0..8 */
  skinBodyTexture: number
  /** 0..200 */
  skinBodyDefinition: number
  skinPatchTone: number
  skinPatchFlush: number
  /** 3..24 */
  skinPatchSize: number
  /** 0..99 */
  skinPatchSeed: number
  /** −100..100 */
  skinMelanin: number
  skinPheo: number
  /** 35..160 */
  skinEpidermis: number
  /** −100..100 */
  skinWarmth: number
  /** −100..100 */
  skinOlive: number
  /** 0..160 */
  skinSaturation: number
  skinBlood: number
  skinOxygen: number
  skinFlush: number
  skinJoint: number
  skinEye: number
  skinMottle: number
  skinSun: number
  skinScatter: number
  /** 0..5 */
  skinRadius: number
  /** 0..250 */
  skinRed: number
  /** 0..250 */
  skinGreen: number
  /** 0..250 */
  skinBlue: number
  skinShadow: number
  skinIndirectAO: number
  skinTransmission: number
  /** 0.5..10 */
  skinDepth: number
  skinForward: number
  skinRoughness: number
  /** Index of refraction, 1.25..1.65. */
  skinIOR: number
  skinSpecular: number
  skinOil: number
  skinGloss: number
  skinZone: number
  /** −100..100 */
  skinCheekOil: number
  skinOilBreak: number
  skinSweat: number
  skinFuzz: number
  skinTexture: number
  /** 45..220 */
  skinPoreScale: number
  skinNormal: number
  skinGrain: number
  skinCrevice: number
  skinPoreZone: number
  skinLines: number
  skinDry: number
  skinCavity: number
  /** 0..160 */
  skinMapDepth: number
  /** 0..150 */
  skinMapRed: number
  skinMapSheen: number
  skinMapWarm: number
  /** 0..160 */
  skinMapCheek: number
  /** 0..160 */
  skinMapNose: number
  /** 0..160 */
  skinMapOuter: number
  skinClusters: number
  skinFreckles: number
  /** 40..240 */
  skinFreckleSize: number
  skinFreckleDark: number
  skinBodySpots: number
  skinSpots: number
}

/**
 * Studio light rig overrides (studio/close-light.ts normalizeCloseLights, studio/rig-light.ts,
 * the `scene.light` command). Absent means the mood's value; normalizeProject drops malformed ones.
 */
export interface LightSettings {
  /** Degrees, −180..180. */
  lightAngle?: number
  /** Degrees, −30..80. */
  keyElevation?: number
  /** EV, −2..2. */
  exposure?: number
  /** Percent, 0..200. */
  keyPower?: number
  fillPower?: number
  edgePower?: number
  ambientPower?: number
  /** Percent, 0..100. */
  keyShadow?: number
  /** Percent, −100..100. */
  keyWarmth?: number
  fillAngle?: number
  fillElevation?: number
  /** 0..80. */
  keyDiameter?: number
  /** 0..200. */
  rimPower?: number
  /** Degrees, −180..180. */
  rimAngle?: number
  /** Degrees, −80..80. */
  rimElevation?: number
  keyColor?: HexColor
  keyFlagColor?: HexColor
  fillColor?: HexColor
  rimColor?: HexColor
  ambientColor?: HexColor
  /** Draw the character with flat tones and ink lines; absent = realistic. */
  style?: 'toon'
  /** Strength of the ink lines and of the shadow tone of the toon style, 0..100. */
  toonLines?: number
  toonShadow?: number
  /** Solid backdrop; absent = the mood gradient. */
  backdrop?: HexColor
  /** Aim points of the close-up lamps (scene units, metres). */
  keyTarget?: Vec3
  fillTarget?: Vec3
  /** Present only when `true`. */
  keyFlag?: true
  rimIndependent?: true
  polishStrip?: true
  /** studio/key-flag.ts `keyFlagControls`: angle in degrees, the rest in percent. */
  keyFlagAngle?: number
  keyFlagDepth?: number
  keyFlagLength?: number
  keyFlagShift?: number
  keyFlagFeather?: number
  /** Close-up spot instead of the directional lamp (studio/close-light.ts reads `look[role + 'Spot']`). */
  keySpot?: boolean
  fillSpot?: boolean
  /** `false` hides the studio floor. */
  floor?: boolean
}

/** Procedural/studio groom (`look.groom`), checked by hair-studio/curves.ts validateGroom(). */
export interface Groom {
  /** A known cut id: an Epic studio groom ('Hair_M_BobStraight', …), a procedural cut or 'custom'. */
  cut: string
  /** 1..20000 guide strands (integer). */
  density: number
  /** 35..160. */
  length: number
  /** 0..100. */
  curl: number
  /** −100..100. */
  part: number
  /** −30..100. */
  volume: number
  /** 0..98. */
  hold: number
  /** 30..210. */
  width: number
  clump: number
  frizz: number
  gloss: number
  roots: number
  tips: number
  stiffness: number
  /** 1..100. */
  damping: number
  /** −100..100. */
  wind: number
  /** Per-zone overrides of length/curl/part/volume/hold; zone ids '1', '2', '3'. */
  zones: Partial<Record<'1' | '2' | '3', Partial<Record<'length' | 'curl' | 'part' | 'volume' | 'hold', number>>>>
  /** Refine/Shape/Scissors/… steps; validateGroom checks each `op`. */
  edits: GroomEdit[]
  /** 0..150. */
  coverage?: number
  /** 0..150. */
  friction?: number
  renderMode?: 'hybrid' | 'strands'
  accent?: HexColor
  rootColor?: HexColor
  /** 0..120. */
  rootLength?: number
  /** 1..80. */
  rootFeather?: number
  strandOnly?: boolean
  strandDetail?: boolean
  adaptiveStrands?: boolean
  pending?: boolean
  title?: string
  libraryId?: string
  recentId?: string
  [key: string]: unknown
}
export interface GroomEdit {
  op: string
  [key: string]: unknown
}

/** A Creator parameter group (eyes, skin, makeup, dental): parameter name → value. */
export type CreatorParameters = Record<string, number | string | boolean | number[]>
/** portrait/creator-eyes.ts checkedPair(): `EyeLeft`/`EyeRight` → `Iris`/`Pupil`/`Cornea`/`Sclera`. */
export interface CreatorEyePair {
  EyeLeft: Record<string, CreatorParameters>
  EyeRight: Record<string, CreatorParameters>
}

/** One Creator skin field: a number, a freckle mask name or an RGBA colour. */
export type CreatorSkinValue = number | string | number[]
/** A Creator skin group (`Skin`, `Freckles`, one accent region): field name → value. */
export type CreatorSkinGroup = Record<string, CreatorSkinValue>
/** `checkedSkin` output: every group complete, `resolution` 1024 or 2048. */
export interface CreatorSkin {
  Skin: CreatorSkinGroup
  Freckles: CreatorSkinGroup
  Accents: Record<string, CreatorSkinGroup>
  resolution: number
}

/** Creator dental settings (`dentalSettings`): RGBA colours, plaque and the exhuman shifts. */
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

/** A Creator makeup layer value: an RGBA colour, a number, a flag or a type name. */
export type MakeupValue = number | number[] | boolean | string
/** A makeup document (`checkedMakeup`): layer → parameter → value. */
export type Makeup = Record<string, Record<string, MakeupValue>>
/** The four layers `checkedMakeup` and `makeupFor` return, as `makeupMaterial` reads them. */
export type MakeupLayers = {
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
    /** The character's left eye, where it is painted differently. */
    LeftPrimaryColor?: number[]
    LeftSecondaryColor?: number[]
    Roughness: number
    Opacity: number
    Metalness: number
  }
  Blush: {Type: string; Color: number[]; Intensity: number; Roughness: number}
  Lips: {Type: string; Color: number[]; Roughness: number; Opacity: number; Metalness: number}
}

/** Hand or foot skin detail sliders for one side (`hand-detail.ts`, `foot-detail.ts`). */
export type DetailValues = Record<string, number>
/** Per-side hand or foot detail (`checkedHandDetail`, `checkedFootDetail`): a side is absent when it has none. */
export type DetailSides = Partial<Record<'left' | 'right', DetailValues>>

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
/** `look.quality`: the profiles and the selected one; `studio` means the studio renderer. */
export interface QualitySet {
  selected: number
  profiles: QualityProfile[]
  studio?: boolean
}

/** A complexion read from pictures: `match/skin.ts` makes it, `skin/photo-map.ts` packs and draws it. */
export interface PhotoSkin {
  version: 1
  /** Packed map, base64. */
  map: string
  /** 0..100. */
  strength: number
  /** The pictures it was read from, so that the same call does not read them again. */
  from: {picture: string; sha256: string}[]
}

/**
 * The look (`s.look`): studio/fabric.ts `studioLook` + app/models.ts lookFor(), plus optional
 * Creator material sets, groom, details and light overrides. It stays an open bag: code also
 * reads keys by computed name (`look[id]` for sliders, `look[role + 'Spot']`).
 */
export interface Look extends AppearanceSliders, SkinSliders, LightSettings {
  /** 'procedural' or a skin library id (skin/parameters.ts libraryId). */
  skinLibrary: string
  skin: HexColor
  top: HexColor
  shorts: HexColor
  trim: HexColor
  hairColor: HexColor
  /** Show the clothing (studio one-piece or the wardrobe). */
  clothing: boolean
  hair: HairCut
  showHair: boolean
  /** Studio stockings, 0..100. */
  stockings: number
  stockTop: number
  skirtLength: number
  skirt: boolean
  light: LightMood
  shade: ShadeMode
  details: number
  /** Studio outfit slots of the older clothing, 'none' when empty. */
  outer: string
  bottom: string
  head: string
  outerFit: number
  bottomFit: number
  bottomLength: number
  scarfColor: HexColor
  groom?: Groom
  /** 'creator' when `creatorEyes` drives the eyes, 'studio' when studio eye controls override them. */
  eyeSource?: 'creator' | 'studio'
  creatorEyes?: CreatorEyePair
  /** Per-side eye overrides (portrait/eye-settings.ts checkedSides). */
  eyeSides?: Partial<Record<Side, Record<string, unknown>>>
  creatorSkin?: CreatorSkin | null
  skinSource?: 'creator' | 'studio'
  creatorFinish?: boolean
  creatorMakeup?: MakeupLayers | null
  /** The skin color the makeup was authored on. */
  makeupBase?: HexColor
  creatorMaterials?: Record<string, unknown>
  creatorDental?: DentalSettings
  creatorLashes?: LashSettings
  /** Packed face pigment chart (skin/face-map.ts). */
  faceMap?: string | null
  /** The person's own complexion, read from pictures (skin/photo-map.ts). */
  photoSkin?: PhotoSkin
  /** Packed lip chart, base64 (lips/map.ts). */
  lipMap?: string | null
  footDetail?: DetailSides
  handDetail?: DetailSides
  /** Render quality preset (studio/quality.ts verifiedQuality). */
  quality?: QualitySet
  /** 0..100. */
  seamTension?: number
  tailored?: boolean
  textureFullFrames?: boolean
  textureDirectX?: boolean
  textureOverrides?: boolean
  textureMaskSize?: 1024 | 2048
  /** 0..100. */
  mapFaceStrength?: number
  mapBodyStrength?: number
  [key: string]: unknown
}

// ---------------------------------------------------------------------------------------------
// Wardrobe

/** clothing/wardrobe.ts `fabrics`. */
export type FabricId =
  | 'wool'
  | 'woven'
  | 'jersey'
  | 'denim'
  | 'satin'
  | 'velvet'
  | 'leather'
  | 'lace'
  | 'rib'
  | 'hosiery'
  | 'silk'

/** Fabric physics for the preview. Weight in g/m², thickness in mm, the rest 0..100. */
export interface FabricPhysics {
  weight: number
  warp: number
  weft: number
  shear: number
  bend: number
  damping: number
  friction: number
  thickness: number
  selfCollision: boolean
}
/** Elastic band contact (depth in mm). */
export interface GarmentContact {
  enabled: boolean
  width: number
  ratio: number
  stiffness: number
  depth: number
  bulge: number
  grip: number
  recovery: number
}
export interface GarmentDamage {
  enabled: boolean
  threshold: number
  rate: number
  hold?: number
}
/**
 * Fit controls present on a region (only the keys its garment uses): ease −50..100 %, length
 * 25..250 %, offset 0..50 mm, stretch 25..200 %, height 0..100 (stockings up to 140), tilt
 * −18..18°, scale 20..220 %, turn −180..180°, … plus a few boolean switches.
 */
export type GarmentFit = Record<string, number | boolean>
/**
 * A garment's `regions` read with the fit keys its design uses, region by region
 * (`{whole: {ease: number}}` gives `whole.fit.ease: number`). A design narrows `item.regions` to it.
 */
export type FitRegions<F extends {[region: string]: {[key: string]: number}}> = {
  [R in keyof F]: GarmentRegion & {fit: F[R]}
}
/**
 * Shader settings (clothing/shader-settings.ts normalizeMaterial): `shader`, `color`, `opacity`,
 * roughness/metalness and map URIs (`data:image/…` in the runtime state, `@map:<n>` in the archive).
 */
export interface GarmentMaterial {
  shader: string
  color?: HexColor
  opacity?: number
  metalness?: number
  roughness?: number
  [setting: string]: unknown
}
export interface GarmentRegion {
  name: string
  fabric: FabricId
  material: GarmentMaterial
  physical: FabricPhysics
  fit: GarmentFit
  contact: GarmentContact
  damage: GarmentDamage
  /** An imported Z-fabric record (clothing/wardrobe-zfab.ts). */
  zfab?: unknown
}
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
  point: [number, number, number]
  normal: [number, number, number]
  tangent: [number, number, number]
  width: number
  length: number
  progress: number
  seed: number
  pattern?: DamagePattern
}
/** Validated stocking damage bake record stored on a wardrobe item (`damage-record.ts`). */
export interface DamageBake {
  version: 1
  chart: 1
  generator: 1 | 2
  marks: DamageMark[]
}

/** A validated drape bake persisted on a wardrobe item (`clothing/drape.ts` `normalizeDrape`). */
export interface SavedDrape {
  version: 1
  key: string
  rotations: number[]
  offsets: string
}
/** A drape record a rest fit chooses: a saved drape or a derived preview, with the backend that solved it. */

/** A validated jewelry accessory snapshot stored on a wardrobe item (`content/accessories.ts` `readAccessory`). */
export type AccessoryRecord = ReturnType<typeof import('../content/accessories.ts').readAccessory>
/** A validated jewelry accessory design (`AccessoryRecord['design']`). */
export type AccessoryDesign = AccessoryRecord['design']

/** One worn garment, shoe or accessory. Items are stored outermost first. */
export interface GarmentItem {
  /** A UUID, or a safe id (`[A-Za-z0-9_-]{1,80}`) from an older file. */
  id: string
  /** A key of clothing/definitions.ts `templates`. */
  type: string
  name: string
  visible: boolean
  side: ViewSide
  /** The region the inspector edits. */
  region: string
  /** Always has `whole`. */
  regions: Record<string, GarmentRegion>
  preset?: string
  /** Jewelry: the accessory recipe (content/accessories.ts). */
  accessory?: AccessoryRecord
  /** Rings and toe rings: the digit they sit on. */
  digit?: string
  /** Stockings: 2. */
  fitVersion?: number
  damageProfile?: 'classic' | 'staged'
  damageBake?: DamageBake
  /** An explicit cloth bake (clothing/drape.ts normalizeDrape). */
  drape?: SavedDrape
  /** Loose garments: the sewing pattern (clothing/pattern.ts). */
  pattern?: {kind: string; panels: Array<{id: string; name?: string; [key: string]: unknown}>; [key: string]: unknown}
}
/** `s.wardrobe`: the editable outfit (absent on projects without one). */
export interface Wardrobe {
  /** 1 in the runtime state; the archive may write 2 (clothing/damage-record.ts wardrobeVersion). */
  version: 1 | 2
  items: GarmentItem[]
  selected: string | null
  /** Archive only: the shared texture table that `@map:<n>` refers to. */
  maps?: string[]
}

// ---------------------------------------------------------------------------------------------
// Attachments, rig, camera

/**
 * A content-addressed file the document refers to by slot (app/storage.ts saveAsset adds the
 * caller's metadata). Slots: 'outer', 'head', 'bottom', 'body', 'face', 'groom', texture,
 * material, reference and rig slots, and voice slots.
 */
export interface AttachmentRef {
  id: AssetId
  /** File name, at most 144 characters. */
  name: string
  /** 'creator-body', 'creator-face', 'ue-material', … */
  format?: string
  /** Rig attachments: the byte size, 100 B..100 MB. */
  bytes?: number
  [meta: string]: unknown
}
export type Attachments = Record<string, AttachmentRef>

/** A generated local rig (rig/schema.ts validateRig). */
export interface RigSettings {
  version: 1
  mode: 'joints' | 'shapes'
  /** SHA-256 hex of the identity the rig was built from. */
  signature: string
  options?: {multi: boolean; reel: boolean; clip: {id: string; start: number; end: number} | null}
}

/** A saved camera (studio/view.ts readViewpoint). Positions in metres, scene space. */
export interface Viewpoint {
  position: Vec3
  target: Vec3
  crop: CropId
  side: ViewSide
  up?: Vec3
  /** Distance behind the pivot in metres, 0..1000. */
  depth?: number
  gate?: number
}
/** Lens settings (`s.camera`, studio/optics.ts creatorCamera/patchOptics). `fov` in degrees. */
export interface CameraOptics {
  fov?: number
  near?: number
  far?: number
  ortho?: boolean
  speed?: number
  focal?: number
  [key: string]: unknown
}

/** dynamics/engine.ts `defaults` (percent values; `lateral`/`forward` −100..100, `weight` up to 300). */
export interface DynamicsProfile {
  weight: number
  lateral: number
  forward: number
  gravity: number
  softness: number
  joints: number
  spread: number
  elasticity: number
  inertia: number
  damping: number
  friction: number
  feet: number
  legs: number
  torso: number
  arms: number
  hands: number
  self: boolean
  cuffs: boolean
}

/** A saved face card carried in the project (`faces.json`, app/storage.ts checkedFace). */
export interface FaceCard {
  id: Uuid
  name: string
  /** `data:image/jpeg;base64,…`, at most 128 000 characters. */
  thumb: string
  head: Partial<HeadSettings>
  look: Partial<Look>
  lighting: Partial<Look>
}
/** A saved lip preset (`lips.json`, lips/recipe.ts checkedLipPreset). */
export interface LipPreset {
  id: Uuid
  name: string
  thumb: string
  [recipe: string]: unknown
}

// ---------------------------------------------------------------------------------------------
// The document

/** The project state (`ctx.s`). The members a new document always has come first. */
export interface EditorState {
  /** Always 3 after normalizeProject. */
  version: 3
  engine: EngineId
  /** The base identity: 'neutral', a built-in preset or a Creator preset 'ue:<name>'. */
  preset: string
  /** 1..80 characters. */
  name: string
  targets: BodyTargets
  /** 288 PCA prior controls, or null. */
  prior: number[] | null
  detail: BodyDetail
  layers: BlendLayer[]
  parametric: boolean
  /** Creator body delta, 0..1. */
  bodyDelta: number
  /** A pose id of the engine (epic/index.ts `poses`). */
  pose: string
  /** Pose strength in percent, 0..100. */
  amount: number
  correctives: boolean
  angles: JointAngles
  translations: JointTranslations
  poseOffsets: JointOffsets | null
  /** Always true for 'epic'. */
  reference: boolean
  ranges: BodyRanges
  /** Survey sculpt on. */
  custom: boolean
  clean: boolean
  head: HeadSettings
  digits: Digits
  /** 429 solved raw controls (each |x| < 500), or null before the first solve. */
  solved: number[] | null
  /** 429 raw controls of the source identity, or null. */
  sourceRaw: number[] | null
  attachments: Attachments
  /** Material overrides by slot. */
  material: Record<string, unknown>
  blend: BodyBlend
  look: Look

  // Present when used.
  wardrobe?: Wardrobe
  faceLibrary?: FaceCard[]
  lipLibrary?: LipPreset[]
  /** UUID of the hair history (recent hairstyles) in the browser store. */
  hairHistoryId?: Uuid
  viewpoint?: Viewpoint
  camera?: CameraOptics
  dynamics?: DynamicsProfile
  rig?: RigSettings
  /** Clips made from poses, by name. */
  animations?: Record<string, ClipRecipe>
  /** Clips imported from files, by name (`motion/external.ts`). */
  motions?: Record<string, ImportedClip>
  /** Only 'SunDance'. */
  startClip?: 'SunDance'
  /** Fitted values of pinned targets, by control id ('0'..'29'). */
  fitTargets?: BodyTargets
  /** Ground height of the pose in metres, |x| ≤ 4. */
  poseGround?: number
  keepRootHeight?: true
  /** Passed through from older files. */
  scale?: unknown
  measurements?: unknown
  customId?: unknown
}

/** A whole project as stored: the state plus the archive's integrity hashes (app/storage.ts projectFiles). */
export interface ProjectDocument extends Omit<EditorState, 'wardrobe' | 'faceLibrary' | 'lipLibrary'> {
  faceLibraryHash?: AssetId
  lipLibraryHash?: AssetId
  wardrobeHash?: AssetId
}

// ---------------------------------------------------------------------------------------------
// Creator state files (state/binary.ts): the body and face records of an attachment.

/** state/binary.ts readBodyState(): a Creator BodyState record, positions in cm. */
export interface BodyStateRecord {
  /** 14 or 15. */
  version: number
  /** 580 GUI controls (|x| ≤ 499); the first 444 map to raw controls. */
  gui: Float32Array
  /** Measurement name → target (at most 30). */
  targets: Array<[string, number]>
  /** Vertex residuals, 3 × 54412. */
  v: Float32Array
  /** Joint residuals, 3 × 342. */
  j: Float32Array
  /** Seam residuals, 3 × 54412, or empty. */
  seam: Float32Array
  /** Rest positions in cm, 3 × 54412. */
  positions: Float32Array
  /** Rest joints in cm, 3 × 342. */
  joints: Float32Array
  /** Joint bind rotations as 3×3 matrices, 9 × 342. */
  axes: Float32Array
  /** 0..10 on read; the editor accepts 0..1. */
  delta: number
  floor: boolean
  locks: number[]
  faceBlend: number
  /** 1397 face controls, or null. */
  faceState: Float32Array | null
  scale: number
  evaluatePose: boolean
  /** 18 = archive. */
  type: number
}
/** One face patch of a FaceState record. */
export interface FacePatchRecord {
  scale: number
  /** Absolute centre in cm. */
  center: Float32Array
  /** Unit quaternion, xyzw. */
  quaternion: ArrayLike<number>
  weights: Float32Array
  offsets: Float32Array
}
/** state/binary.ts readFaceState(): a Creator FaceState record. */
export interface FaceStateRecord {
  /** 2 or 3. */
  version: number
  /** 22 patches (state/binary.ts `faceCounts`). */
  patches: FacePatchRecord[]
  /** 3 × 30705 points. */
  points: ArrayLike<number>
  markers: number[]
  /** Detail scale, 0..2 in the editor. */
  factor: number
  symmetry: boolean
  evaluateBody: boolean
  /** 0 or 1. */
  orientation: number
  /** Body normals of the four LODs (3 × 73823), or empty. */
  normals: Float32Array
  /** The four LOD vertex counts, or empty. */
  lods: number[]
}

/** state/face.ts decodeFace(): a FaceState record in editor units, kept with the face attachment. */
export interface DecodedFace {
  /** 'dna:<sha256>'. */
  id: string
  patches: Array<{
    /** mm relative to the patch centroid. */
    translation: number[]
    /** XYZ Euler angles in degrees (ZYX order). */
    rotation: number[]
    scale: number
    weights: Float32Array
    unit: number
    offsets: Float32Array
  }>
  markers: number[]
  archive: true
}

/** state/face.ts encodeFace(): a FaceState record before the body normals are appended. */
export interface EncodedFace extends Omit<FaceStateRecord, 'normals' | 'lods'> {
  /** The evaluated face points (cm), compared with the neutral evaluation on export. */
  evaluated: Float32Array
}

// ---------------------------------------------------------------------------------------------
// Engine slices the state codec reads: only the members it needs. `engine.ts` and `frame.ts` own
// the full shapes.

/** The face database of the head (`root.head` internals): patch regions and their mean. */
export interface FaceDatabase {
  /** Neutral face points (cm), 3 × 30705. */
  mean: Float32Array
  regions: {
    /** Patch centroids (cm), 3 per patch. */
    origins: ArrayLike<number>
    /** Evaluates the patch states into point offsets (cm). */
    geometry(states: FacePatchState[], factor: number): ArrayLike<number>
  }
  patches: Array<{ids: ArrayLike<number>; index: number}>
}
/** One patch of the live face solve (state/face.ts encodeFace input). */
export interface FacePatchState {
  scale: number
  /** mm relative to the patch centroid. */
  translation: ArrayLike<number>
  quaternion: Quaternion
  weights: ArrayLike<number>
  details: Array<{patch: {unit: number; offsets: ArrayLike<number>}; amount: number}>
}

/**
 * The character model root the state codec reads and writes (`loadEpic`): the epic engine. The
 * codec calls `native` (archive GUI ↔ raw controls, body normals) and `head` (face archive), which
 * `loadEpic` and `enableHead` load before any Creator file is read or written.
 */
export type CreatorRoot = EpicEngine

/** A fitted body in the bind pose (the solver's BodyFrame, rest members only). Metres. */
export interface FittedBody {
  raw: Float32Array | readonly number[]
  restPositions: Float32Array
  restJoints: Float32Array
  restRotations: Float32Array
}

/** The identity file a document was opened from (`ctx.activeFile`), as the body export reads it. */
export interface CreatorBodyFile {
  id: string
  kind?: string
  faceId?: string | null
  raw?: ArrayLike<number>
  restPositions?: Float32Array
  restJoints?: Float32Array
  /** Body control id → value the file was saved with. */
  savedTargets: BodyTargets
  creatorState?: {delta: number; type: number; posed: boolean; gui: Float32Array}
  baselineHead?: HeadSettings
  scale?: number
  exactFit?: boolean
}
