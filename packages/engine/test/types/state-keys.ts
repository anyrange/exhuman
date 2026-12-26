// The member names of the state types as runtime lists, so state.test.mjs can hold the codec's real
// output against src/types/state.ts. The engine's tsconfig.json includes this file: each `Keys`
// check fails to compile when a list and its interface disagree (a member added, removed or made
// optional), so the lists cannot drift from the types.
import type {
  AppearanceSliders,
  BodyRanges,
  Digits,
  EditorState,
  FabricPhysics,
  GarmentContact,
  GarmentDamage,
  GarmentItem,
  GarmentRegion,
  HeadSettings,
  LightSettings,
  Look,
  SkinSliders,
  Wardrobe,
} from '../../src/types/state.ts'

/** The named members of T, without its index signature. */
type Known<T> = keyof {[K in keyof T as string extends K ? never : number extends K ? never : K]: unknown}
/** The named members of T that are not optional. */
type RequiredOf<T> = {[K in Known<T>]-?: {} extends Pick<T, K> ? never : K}[Known<T>]
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
/** `all` lists every named member of T and `required` exactly the non-optional ones. */
type Keys<T, All extends readonly string[], Required extends readonly string[]> = [
  Same<All[number], Known<T>>,
  Same<Required[number], RequiredOf<T>>,
] extends [true, true]
  ? {all: All; required: Required; open: boolean}
  : never

const state = {
  all: [
    'version',
    'engine',
    'preset',
    'name',
    'targets',
    'prior',
    'detail',
    'layers',
    'parametric',
    'bodyDelta',
    'pose',
    'amount',
    'correctives',
    'angles',
    'translations',
    'poseOffsets',
    'reference',
    'ranges',
    'custom',
    'clean',
    'head',
    'digits',
    'solved',
    'sourceRaw',
    'attachments',
    'material',
    'blend',
    'look',
    'wardrobe',
    'faceLibrary',
    'lipLibrary',
    'hairHistoryId',
    'viewpoint',
    'camera',
    'dynamics',
    'rig',
    'animations',
    'motions',
    'startClip',
    'fitTargets',
    'poseGround',
    'keepRootHeight',
    'scale',
    'measurements',
    'customId',
  ],
  required: [
    'version',
    'engine',
    'preset',
    'name',
    'targets',
    'prior',
    'detail',
    'layers',
    'parametric',
    'bodyDelta',
    'pose',
    'amount',
    'correctives',
    'angles',
    'translations',
    'poseOffsets',
    'reference',
    'ranges',
    'custom',
    'clean',
    'head',
    'digits',
    'solved',
    'sourceRaw',
    'attachments',
    'material',
    'blend',
    'look',
  ],
  open: false,
} as const
export const editorStateKeys: Keys<EditorState, typeof state.all, typeof state.required> = state

const head = {
  all: [
    'values',
    'symmetry',
    'edits',
    'strokes',
    'pairedLayout',
    'pins',
    'transforms',
    'blend',
    'blendMode',
    'hfVariant',
    'hfStrength',
    'hfRegions',
    'expression',
    'rawExpression',
    'lashes',
    'teeth',
    'globalDelta',
    'detailScale',
    'scale',
    'added',
    'removed',
    'preset',
    'recipe',
    'tissue',
    'smileStyle',
    'appliedBlends',
    'smoothing',
    'neckFit',
    'likeness',
    'anatomy',
    'precision',
  ],
  required: [
    'values',
    'symmetry',
    'edits',
    'strokes',
    'pairedLayout',
    'pins',
    'transforms',
    'blend',
    'blendMode',
    'hfVariant',
    'hfStrength',
    'hfRegions',
    'expression',
    'rawExpression',
    'lashes',
    'teeth',
    'globalDelta',
    'detailScale',
    'scale',
    'added',
    'removed',
    'preset',
  ],
  open: true,
} as const
export const headSettingsKeys: Keys<HeadSettings, typeof head.all, typeof head.required> = head

const ranges = {
  all: ['scaleByHeight', 'unlock', 'multiplier', 'showMeasurements', 'creatorFit'],
  required: ['scaleByHeight', 'unlock', 'multiplier', 'showMeasurements'],
  open: false,
} as const
export const bodyRangesKeys: Keys<BodyRanges, typeof ranges.all, typeof ranges.required> = ranges

const digits = {all: ['left', 'right'], required: ['left', 'right'], open: true} as const
export const digitsKeys: Keys<Digits, typeof digits.all, typeof digits.required> = digits

const appearanceList = [
  'skinTexture',
  'skinRoughness',
  'skinFlush',
  'skinFreckles',
  'eyeColor',
  'eyeIris',
  'eyePupil',
  'eyeRing',
  'eyeVeins',
  'eyeVesselReach',
  'eyeIrisDepth',
  'eyeWetness',
  'browColor',
  'browDensity',
  'browLength',
  'browSoftness',
  'lipColor',
  'lipLowerColor',
  'lipLowerMix',
  'lipTint',
  'lipGloss',
  'lipGradient',
  'lipFeather',
  'lipScattering',
  'lipDefinition',
  'lipCorners',
  'lipFine',
  'lipMapStrength',
  'lipBounce',
  'nailColor',
  'nailTint',
] as const
const appearance = {all: appearanceList, required: appearanceList, open: false} as const
/** Equal to portrait/complexion.ts `appearanceControls` ids. */
export const appearanceSliderKeys: Keys<AppearanceSliders, typeof appearance.all, typeof appearance.required> =
  appearance

const skinList = [
  'skinTileWidth',
  'skinTileBump',
  'skinTileRough',
  'skinTileColor',
  'skinTileTint',
  'skinBodyTexture',
  'skinBodyDefinition',
  'skinPatchTone',
  'skinPatchFlush',
  'skinPatchSize',
  'skinPatchSeed',
  'skinMelanin',
  'skinPheo',
  'skinEpidermis',
  'skinWarmth',
  'skinOlive',
  'skinSaturation',
  'skinBlood',
  'skinOxygen',
  'skinFlush',
  'skinJoint',
  'skinEye',
  'skinMottle',
  'skinSun',
  'skinScatter',
  'skinRadius',
  'skinRed',
  'skinGreen',
  'skinBlue',
  'skinShadow',
  'skinIndirectAO',
  'skinTransmission',
  'skinDepth',
  'skinForward',
  'skinRoughness',
  'skinIOR',
  'skinSpecular',
  'skinOil',
  'skinGloss',
  'skinZone',
  'skinCheekOil',
  'skinOilBreak',
  'skinSweat',
  'skinFuzz',
  'skinTexture',
  'skinPoreScale',
  'skinNormal',
  'skinGrain',
  'skinCrevice',
  'skinPoreZone',
  'skinLines',
  'skinDry',
  'skinCavity',
  'skinMapDepth',
  'skinMapRed',
  'skinMapSheen',
  'skinMapWarm',
  'skinMapCheek',
  'skinMapNose',
  'skinMapOuter',
  'skinClusters',
  'skinFreckles',
  'skinFreckleSize',
  'skinFreckleDark',
  'skinBodySpots',
  'skinSpots',
] as const
const skin = {all: skinList, required: skinList, open: false} as const
/** Equal to skin/parameters.ts `skinControls` ids. */
export const skinSliderKeys: Keys<SkinSliders, typeof skin.all, typeof skin.required> = skin

const light = {
  all: [
    'lightAngle',
    'keyElevation',
    'exposure',
    'keyPower',
    'fillPower',
    'edgePower',
    'ambientPower',
    'keyShadow',
    'keyWarmth',
    'fillAngle',
    'fillElevation',
    'keyDiameter',
    'rimPower',
    'rimAngle',
    'rimElevation',
    'keyColor',
    'keyFlagColor',
    'fillColor',
    'rimColor',
    'ambientColor',
    'style',
    'toonLines',
    'toonShadow',
    'backdrop',
    'keyTarget',
    'fillTarget',
    'keyFlag',
    'rimIndependent',
    'polishStrip',
    'keyFlagAngle',
    'keyFlagDepth',
    'keyFlagLength',
    'keyFlagShift',
    'keyFlagFeather',
    'keySpot',
    'fillSpot',
    'floor',
  ],
  required: [],
  open: false,
} as const
export const lightSettingKeys: Keys<LightSettings, typeof light.all, typeof light.required> = light

/** Look's own members, besides the sliders and light settings it extends. */
const lookOwnRequired = [
  'skinLibrary',
  'skin',
  'top',
  'shorts',
  'trim',
  'hairColor',
  'clothing',
  'hair',
  'showHair',
  'stockings',
  'stockTop',
  'skirtLength',
  'skirt',
  'light',
  'shade',
  'details',
  'outer',
  'bottom',
  'head',
  'outerFit',
  'bottomFit',
  'bottomLength',
  'scarfColor',
] as const
const lookOwnOptional = [
  'groom',
  'eyeSource',
  'creatorEyes',
  'eyeSides',
  'creatorSkin',
  'skinSource',
  'creatorFinish',
  'creatorMakeup',
  'makeupBase',
  'creatorMaterials',
  'creatorDental',
  'creatorLashes',
  'faceMap',
  'photoSkin',
  'lipMap',
  'footDetail',
  'handDetail',
  'quality',
  'seamTension',
  'tailored',
  'textureFullFrames',
  'textureDirectX',
  'textureOverrides',
  'textureMaskSize',
  'mapFaceStrength',
  'mapBodyStrength',
] as const
const look = {
  all: [...appearanceList, ...skinList, ...light.all, ...lookOwnRequired, ...lookOwnOptional],
  required: [...appearanceList, ...skinList, ...lookOwnRequired],
  open: true,
} as const
export const lookKeys: Keys<Look, typeof look.all, typeof look.required> = look

const wardrobe = {all: ['version', 'items', 'selected', 'maps'], required: ['version', 'items', 'selected'], open: false} as const
export const wardrobeKeys: Keys<Wardrobe, typeof wardrobe.all, typeof wardrobe.required> = wardrobe

const item = {
  all: [
    'id',
    'type',
    'name',
    'visible',
    'side',
    'region',
    'regions',
    'preset',
    'accessory',
    'digit',
    'fitVersion',
    'damageProfile',
    'damageBake',
    'drape',
    'pattern',
  ],
  required: ['id', 'type', 'name', 'visible', 'side', 'region', 'regions'],
  open: false,
} as const
export const garmentItemKeys: Keys<GarmentItem, typeof item.all, typeof item.required> = item

const region = {
  all: ['name', 'fabric', 'material', 'physical', 'fit', 'contact', 'damage', 'zfab'],
  required: ['name', 'fabric', 'material', 'physical', 'fit', 'contact', 'damage'],
  open: false,
} as const
export const garmentRegionKeys: Keys<GarmentRegion, typeof region.all, typeof region.required> = region

const physicsList = ['weight', 'warp', 'weft', 'shear', 'bend', 'damping', 'friction', 'thickness', 'selfCollision'] as const
const physics = {all: physicsList, required: physicsList, open: false} as const
export const fabricPhysicsKeys: Keys<FabricPhysics, typeof physics.all, typeof physics.required> = physics

const contactList = ['enabled', 'width', 'ratio', 'stiffness', 'depth', 'bulge', 'grip', 'recovery'] as const
const contact = {all: contactList, required: contactList, open: false} as const
export const garmentContactKeys: Keys<GarmentContact, typeof contact.all, typeof contact.required> = contact

const damage = {all: ['enabled', 'threshold', 'rate', 'hold'], required: ['enabled', 'threshold', 'rate'], open: false} as const
export const garmentDamageKeys: Keys<GarmentDamage, typeof damage.all, typeof damage.required> = damage

const fabricList = [
  'wool',
  'woven',
  'jersey',
  'denim',
  'satin',
  'velvet',
  'leather',
  'lace',
  'rib',
  'hosiery',
  'silk',
] as const
/** clothing/wardrobe.ts `fabrics`: every FabricId. */
export const fabricIds: Same<(typeof fabricList)[number], GarmentRegion['fabric']> extends true ? typeof fabricList : never =
  fabricList
