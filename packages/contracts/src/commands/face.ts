import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {HexColor, Side, Vec3, withDefault} from '../primitives.ts'

const Bounded = (minimum: number, maximum: number) => Schema.Finite.check(Schema.isBetween({minimum, maximum}))

export const FaceShapeControl = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  group: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  value: Schema.Finite,
})
export type FaceShapeControl = typeof FaceShapeControl.Type

export const FaceAnatomyRow = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  left: Schema.Finite,
  right: Schema.Finite,
})
export type FaceAnatomyRow = typeof FaceAnatomyRow.Type

export const FaceExpression = Schema.Struct({
  presets: Schema.Array(Schema.String),
  channels: Schema.Array(FaceShapeControl),
  gaze: Schema.Struct({x: Schema.Finite, y: Schema.Finite}),
})
export type FaceExpression = typeof FaceExpression.Type

const PhotoNote = Schema.Struct({
  from: Schema.Array(Schema.Struct({picture: Schema.String, sha256: Schema.String})),
  strength: Schema.Finite,
})

export const FaceParams = Schema.Struct({
  shape: Schema.optionalKey(Schema.Array(FaceShapeControl)),
  anatomy: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(FaceAnatomyRow))),
  expression: Schema.optionalKey(FaceExpression),
  age: Schema.optionalKey(Schema.Unknown.annotate({description: 'face.age, with the shape section'})),
  smoothing: Schema.optionalKey(
    Schema.Struct({cheeks: Schema.Finite, chin: Schema.Finite, forehead: Schema.Finite}).annotate({
      description: 'face.smooth, with the shape section',
    }),
  ),
  likeness: Schema.optionalKey(
    PhotoNote.annotate({description: 'The pictures of face.likeness, with the shape section'}),
  ),
})
export type FaceParams = typeof FaceParams.Type

const ChannelValues = Schema.Record(Schema.String, Schema.Finite)

export const faceParams = defineCommand({
  name: 'face.params',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  mcp: true,
  summary: 'Face controls with current values: shape sliders, anatomy rows, expression channels, presets.',
  input: Schema.Struct({
    section: Schema.Literals(['shape', 'anatomy', 'expression', 'all'])
      .annotate({description: 'shape has the sliders most faces need; all is several times longer'})
      .pipe(withDefault('all')),
    group: Schema.optionalKey(Schema.String.annotate({description: 'Filter by group, e.g. Nose, Mouth, Eyes, Brows'})),
  }),
  output: FaceParams,
  positional: ['section'],
  examples: [{cli: '--session hero face.params shape --group Nose'}, {cli: '--session hero face.params expression'}],
})

export const faceSet = defineCommand({
  name: 'face.set',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Set face shape sliders and anatomy rows (most −100..100, some further), e.g. noseLength=30 jawWidth=-20 lidCover=60.',
  description:
    'Takes the keys of face.params: Face → Shape sliders (head.values) and anatomy rows (head.anatomy), which --side can limit to one side. With --anatomy true every key must be an anatomy row.',
  input: Schema.Struct({
    values: Schema.Record(
      Schema.String,
      Bounded(-400, 400).annotate({description: 'The range of each key is in face.params'}),
    ),
    anatomy: Schema.Boolean.pipe(withDefault(false)),
    side: Side.pipe(withDefault('both')),
  }),
  output: Schema.Struct({
    values: Schema.Record(Schema.String, Schema.Union([Schema.Finite, ChannelValues])).annotate({
      description: 'Shape keys → value. When an anatomy row was set, also every non-zero row, as {left, right}.',
    }),
  }),
  assignments: 'values',
  examples: [
    {cli: '--session hero face.set noseLength=25 jawWidth=-15 eyeSize=10'},
    {cli: '--session hero face.set nostrilSpan=-20 --side left'},
  ],
})

export const faceExpression = defineCommand({
  name: 'face.expression',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Apply an expression preset (smile, angry, sad, ...) and/or set expression channels (0..1) and gaze.',
  input: Schema.Struct({
    preset: Schema.optionalKey(
      Schema.String.annotate({
        description:
          'neutral, smile, softSmile, laugh, wink, surprise, angry, sad, afraid, disgust, pout, concern, browFurrow, browQuery, blink, teeth',
      }),
    ),
    values: Schema.optionalKey(
      Schema.Record(Schema.String, Bounded(-1, 1)).annotate({
        description: 'Channel key → value, e.g. browRaise=0.4',
      }),
    ),
    gaze: Schema.optionalKey(
      Schema.Tuple([Bounded(-1, 1), Bounded(-1, 1)]).annotate({
        description: '[x, y] eye direction, -1..1: x to the right of the character, y up',
      }),
    ),
    lookAt: Schema.optionalKey(
      Schema.Union([Schema.Literal('camera'), Vec3]).annotate({
        description:
          'Turn the eyes to "camera" (the one of the front views) or to a point [x,y,z] in metres, for the pose as it is now. Pose first, then aim',
      }),
    ),
  }),
  output: Schema.Struct({
    expression: ChannelValues.annotate({description: 'Every channel that has been set'}),
    limited: Schema.optionalKey(
      Schema.Literal(true).annotate({
        description: 'The eyes cannot turn that far: turn the head toward the target too',
      }),
    ),
  }),
  positional: ['preset'],
  assignments: 'values',
  examples: [
    {cli: '--session hero face.expression smile'},
    {cli: '--session hero face.expression browRaise=0.5 --gaze 0.3,0'},
    {cli: '--session hero face.expression softSmile --look-at camera', note: 'eyes on the viewer with the head turned'},
    {cli: "--session hero face.expression --look-at '[0.6,1.2,1]'"},
  ],
})

const smoothing = {cheeks: Schema.Finite, chin: Schema.Finite, forehead: Schema.Finite}

export const faceSmooth = defineCommand({
  name: 'face.smooth',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Smooth folds and bumps of the face shape: --amount 0..100 everywhere, or cheeks, chin, forehead.',
  description:
    'Reversible: it is a layer over the face shape, and 0 removes it. The lips, eyes, nose, ears and neck keep their shape. The amount is applied first, then the areas you name.',
  input: Schema.Struct({
    amount: Schema.optionalKey(Bounded(0, 100).annotate({description: 'All three areas'})),
    values: Schema.Record(Schema.String, Bounded(0, 100)).pipe(withDefault({})),
  }),
  output: Schema.Struct({smoothing: Schema.Struct(smoothing)}),
  assignments: 'values',
  examples: [
    {cli: '--session hero face.smooth --amount 40'},
    {cli: '--session hero face.smooth forehead=70 cheeks=30'},
  ],
})

export const FaceAge = Schema.Struct({
  years: Schema.Finite,
  lines: Schema.Finite,
  texture: Schema.Finite,
  tone: Schema.Finite,
  shape: Schema.Finite,
}).annotate({description: 'Years, and the strength of each part in %'})
export type FaceAge = typeof FaceAge.Type

export const faceAge = defineCommand({
  name: 'face.age',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Age of an adult face in years (18..90): lines, skin texture, uneven tone, volume loss and sag. "none" removes it.',
  description: [
    'A layer over your own face.set and skin.set values: it never changes them, and they keep working on top.',
    'Up to 24 the face stays as modelled; lines start to show in the thirties.',
    'Parts, in % of what the age gives (0..200, 100 = normal): lines (forehead, brows, eyes, nose to mouth, neck),',
    'texture (pores, dryness), tone (blotches, age spots, under-eyes), shape (jowls, eye bags, folds, hollow temples, thinner lips).',
    'Age leaves hair alone: grey it with hair.color, brows.set and stubble.set.',
  ].join('\n'),
  input: Schema.Struct({
    years: Schema.optionalKey(Schema.Union([Bounded(18, 90), Schema.Literal('none')])),
    values: Schema.Record(Schema.String, Bounded(0, 200)).pipe(withDefault({})),
  }),
  output: Schema.Struct({age: Schema.NullOr(FaceAge)}),
  positional: ['years'],
  assignments: 'values',
  examples: [{cli: '--session hero face.age 45'}, {cli: '--session hero face.age 60 lines=130 shape=70'}],
})

export const SkinMark = Schema.Struct({
  x: Bounded(-80, 80).annotate({description: "mm from the middle of the face; + is the character's left"}),
  y: Bounded(-180, 90).annotate({description: 'mm; pupils 5, nose tip -28, mouth -63, chin -95'}),
  size: Bounded(0.3, 12).pipe(withDefault(2)),
  depth: Bounded(0, 100).pipe(withDefault(60)),
})
export type SkinMark = typeof SkinMark.Type

export const SkinControl = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  step: Schema.Finite,
  unit: Schema.String,
  default: Schema.Finite,
  value: Schema.Finite,
})
export type SkinControl = typeof SkinControl.Type

export const SkinParams = Schema.Struct({
  tone: HexColor,
  tones: Schema.Array(HexColor),
  finishes: Schema.Array(Schema.String),
  finish: Schema.NullOr(Schema.String).annotate({
    description: 'The finish the values spell out; null once one of its controls was changed',
  }),
  base: Schema.optionalKey(
    Schema.Struct({finish: Schema.String, changed: Schema.Array(Schema.String)}).annotate({
      description: 'The closest finish, and its controls that were changed since',
    }),
  ),
  marks: Schema.optionalKey(Schema.Array(SkinMark)),
  photo: Schema.optionalKey(PhotoNote.annotate({description: 'The pictures skin.photo read the complexion from'})),
  library: Schema.String,
  libraries: Schema.Record(Schema.String, Schema.String),
  groups: Schema.Array(Schema.Struct({name: Schema.String, controls: Schema.Array(SkinControl)})),
})
export type SkinParams = typeof SkinParams.Type

const eyeField = {key: Schema.String, label: Schema.String, min: Schema.Finite, max: Schema.Finite}

export const EyeColorField = Schema.Struct({
  ...eyeField,
  type: Schema.Literal('color'),
  default: HexColor,
  value: HexColor,
})
export type EyeColorField = typeof EyeColorField.Type

export const EyeRangeField = Schema.Struct({
  ...eyeField,
  type: Schema.Literal('range'),
  default: Schema.Finite,
  value: Schema.Finite,
})
export type EyeRangeField = typeof EyeRangeField.Type

const EyeValues = Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.String]))

export const EyeParams = Schema.Struct({
  source: Schema.NullOr(Schema.Literals(['creator', 'studio'])).annotate({
    description: 'creator: an eyes.preset is shown. studio or null: the fields below are shown.',
  }),
  presets: Schema.Int,
  preset: Schema.Struct({left: Schema.NullOr(Schema.Int), right: Schema.NullOr(Schema.Int)}).annotate({
    description: 'The eyes.preset index each eye shows; null for procedural or edited eyes',
  }),
  sides: Schema.Struct({left: EyeValues, right: EyeValues}),
  fields: Schema.Array(Schema.Union([EyeColorField, EyeRangeField])).annotate({
    description: 'Values are those of the left eye; `sides` has both',
  }),
})
export type EyeParams = typeof EyeParams.Type

export const MakeupLayers = Schema.Struct({
  Foundation: Schema.Struct({
    bApplyFoundation: Schema.Boolean,
    PresetIndex: Schema.Int,
    Color: HexColor,
    Intensity: Schema.Finite,
    Roughness: Schema.Finite,
    Concealer: Schema.Finite,
  }),
  Eyes: Schema.Struct({
    Type: Schema.String,
    Edge: Schema.Finite,
    SecondaryStrength: Schema.Finite,
    PrimaryColor: HexColor,
    SecondaryColor: HexColor,
    Roughness: Schema.Finite,
    Opacity: Schema.Finite,
    Metalness: Schema.Finite,
  }),
  Blush: Schema.Struct({
    Type: Schema.String,
    Color: HexColor,
    Intensity: Schema.Finite,
    Roughness: Schema.Finite,
  }),
  Lips: Schema.Struct({
    Type: Schema.String,
    Color: HexColor,
    Roughness: Schema.Finite,
    Opacity: Schema.Finite,
    Metalness: Schema.Finite,
  }),
})
export type MakeupLayers = typeof MakeupLayers.Type

export const MakeupParams = Schema.Struct({
  types: Schema.Struct({
    Eyes: Schema.Array(Schema.String),
    Blush: Schema.Array(Schema.String),
    Lips: Schema.Array(Schema.String),
  }),
  layers: MakeupLayers,
})
export type MakeupParams = typeof MakeupParams.Type

const lipField = {key: Schema.String, label: Schema.String}

export const LipColorField = Schema.Struct({
  ...lipField,
  type: Schema.Literal('color'),
  default: HexColor,
  value: Schema.String.annotate({description: '#hex'}),
})
export type LipColorField = typeof LipColorField.Type

export const LipRangeField = Schema.Struct({
  ...lipField,
  type: Schema.Literal('range'),
  min: Schema.Finite,
  max: Schema.Finite,
  default: Schema.Finite,
  value: Schema.Finite,
})
export type LipRangeField = typeof LipRangeField.Type

export const LipParams = Schema.Struct({
  map: Schema.Boolean.annotate({description: 'Whether the lips have a photo-fitted map (lipMapStrength applies)'}),
  controls: Schema.Array(Schema.Union([LipColorField, LipRangeField])),
})
export type LipParams = typeof LipParams.Type

export const LookParams = Schema.Struct({
  skin: Schema.optionalKey(SkinParams),
  eyes: Schema.optionalKey(EyeParams),
  lips: Schema.optionalKey(LipParams),
  makeup: Schema.optionalKey(MakeupParams),
})
export type LookParams = typeof LookParams.Type

export const lookParams = defineCommand({
  name: 'look.params',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  summary:
    'Skin, eye, lip and makeup controls with ranges and current values (colors as #hex), plus the tone, finish and type choices.',
  description:
    "Everything skin.set, eyes.set, lips.set and makeup.set accept. Skin controls are grouped by what they change; makeup colors are converted from the editor's linear values to #hex.",
  input: Schema.Struct({
    section: Schema.Literals(['skin', 'eyes', 'lips', 'makeup', 'all'])
      .annotate({description: 'One section keeps the answer short'})
      .pipe(withDefault('all')),
  }),
  output: LookParams,
  positional: ['section'],
  examples: [{cli: '--session hero look.params'}, {cli: '--session hero look.params makeup'}],
})

export const eyesSet = defineCommand({
  name: 'eyes.set',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Procedural eye look: eyeColor (#hex), iris/pupil size, ring, veins, wetness, ... per side.',
  description:
    'Keys: eyeColor, eyeInnerColor (#hex); eyeInnerMix, eyeIris, eyePupil, eyeRing, eyeRotation, eyeFibres, eyeFractal, eyeCrypts, eyeFurrows, eyeRelief, eyeSeed, eyeVeins, eyeVesselReach, eyeIrisDepth, eyeWetness (numbers). Switches the eyes to the procedural (studio) source.',
  input: Schema.Struct({
    values: Schema.Record(Schema.String, Schema.Union([Schema.Finite, HexColor])),
    side: Side.pipe(withDefault('both')),
  }),
  output: Schema.Struct({
    eyes: Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.String])),
  }),
  assignments: 'values',
  examples: [{cli: '--session hero eyes.set eyeColor=#3b6a8a eyePupil=35'}],
})

export const eyesPreset = defineCommand({
  name: 'eyes.preset',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Apply one of the MetaHuman Creator eye presets (1-based index; catalog.list eyes names each colour).',
  input: Schema.Struct({index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))}),
  output: Schema.Struct({index: Schema.Int, name: Schema.NullOr(Schema.String)}),
  positional: ['index'],
  examples: [{cli: '--session hero eyes.preset 3'}],
})

export const skinSet = defineCommand({
  name: 'skin.set',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Skin color as seen in a picture (#hex), marks, finish preset and the skin shader controls (freckles, pores, oil, ...).',
  description:
    'color: the #hex the lit face should show; use it for a color picked from a reference. It also turns on skinUndertone, skinVariation and skinPores where they are unset. tone: the raw pigment, #hex or 0–15 from catalog.list tones; it renders warmer than its #hex. marks: up to 16 moles, replaces the list ([] removes them). finish: Natural, Soft matte, Dewy, Oily, After exercise, Freckled, Weathered. library: procedural (others need optional content). values: skin control key → number (look.params skin lists them).',
  input: Schema.Struct({
    tone: Schema.optionalKey(
      Schema.Union([HexColor, Schema.Int.check(Schema.isBetween({minimum: 0, maximum: 15}))]).annotate({
        description: '#hex, or 0 (light) to 15 (dark) from catalog.list tones',
      }),
    ),
    color: Schema.optionalKey(HexColor.annotate({description: '#hex the lit face shows in neutral light'})),
    marks: Schema.optionalKey(
      Schema.Array(SkinMark).annotate({description: 'Moles: [{"x":-38,"y":-32,"size":2.5,"depth":70}], mm'}),
    ),
    finish: Schema.optionalKey(Schema.String),
    library: Schema.optionalKey(Schema.String),
    values: Schema.optionalKey(Schema.Record(Schema.String, Schema.Finite)),
  }),
  output: Schema.Struct({
    skin: Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.String])).annotate({
      description: 'tone, library and each control that was set',
    }),
  }),
  assignments: 'values',
  examples: [
    {cli: '--session hero skin.set --color #80503e'},
    {cli: '--session hero skin.set --tone #c68e6e --finish Dewy'},
    {cli: '--session hero skin.set skinFreckles=40 skinOil=35'},
  ],
})

export const lipsSet = defineCommand({
  name: 'lips.set',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    'Base lip look (not makeup): lipColor, lipLowerColor (#hex); lipTint, lipGloss, lipCorners, lipDefinition, ... (0..100).',
  description: [
    "The Face → Lips panel's surface controls; makeup.set Lips paints a makeup layer on top of these.",
    'Colors (#hex): lipColor, lipLowerColor. Ranges 0..100: lipLowerMix (how much the lower lip takes lipLowerColor),',
    'lipTint (saturation of the lip color), lipGloss, lipGradient, lipFeather (edge softness), lipScattering,',
    'lipDefinition (fold definition), lipCorners (corner fade), lipFine (relief), lipMapStrength (photo-fitted lips only),',
    'lipBounce, lipDepth (inner lip shading), lowerLipShade (shadow below the lip),',
    'lipPale (takes out the natural pink: 100 leaves the skin color and lipColor by lipTint). Current values: look.params lips.',
  ].join('\n'),
  input: Schema.Struct({
    values: Schema.Record(Schema.String, Schema.Union([Schema.Finite, HexColor])),
  }),
  output: Schema.Struct({
    lips: Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.String])),
  }),
  assignments: 'values',
  examples: [
    {cli: '--session hero lips.set lipTint=4 lipGloss=12', input: {values: {lipTint: 4, lipGloss: 12}}},
    {cli: '--session hero lips.set lipColor=#a0675f lipLowerColor=#a86f66 lipCorners=70'},
  ],
})

export const MakeupLayer = Schema.Literals(['Foundation', 'Eyes', 'Blush', 'Lips'])
export type MakeupLayer = typeof MakeupLayer.Type

export const makeupSet = defineCommand({
  name: 'makeup.set',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    'Creator makeup: Foundation, Eyes, Blush, Lips layers (type, #hex colors, intensity/roughness/opacity 0..1).',
  description: [
    'Types — Eyes: None, ThinLiner, SoftSmokey, FullThinLiner, CatEye, PandaSmudge, DramaticSmudge, DoubleMod, ClassicBar;',
    'Blush: None, Angled, Apple, LowSweep, HighCurve; Lips: None, Natural, Hollywood, Cupid.',
    'Fields — Foundation: bApplyFoundation, PresetIndex (0–34 shade), Intensity, Roughness, Concealer;',
    'Eyes: Type, PrimaryColor, SecondaryColor, Roughness, Opacity, Edge, SecondaryStrength, Metalness; LeftPrimaryColor and LeftSecondaryColor paint the left eye differently (none = as the right);',
    'Blush: Type, Color, Intensity, Roughness; Lips: Type, Color, Roughness, Opacity, Metalness. Colors as #hex.',
  ].join('\n'),
  input: Schema.Struct({
    layer: MakeupLayer,
    values: Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.String, Schema.Boolean])),
  }),
  output: Schema.Struct({
    makeup: Schema.Record(
      Schema.String,
      Schema.Union([Schema.Finite, Schema.String, Schema.Boolean, Schema.Array(Schema.Finite)]),
    ).annotate({description: 'The layer as stored; colors are linear [r, g, b, a]'}),
  }),
  positional: ['layer'],
  assignments: 'values',
  examples: [
    {cli: '--session hero makeup.set Lips Type=Natural Color=#8a2b35 Opacity=0.6'},
    {cli: '--session hero makeup.set Eyes Type=CatEye'},
    {cli: '--session hero makeup.set Eyes Type=SoftSmokey PrimaryColor=#e8882a LeftPrimaryColor=#6f9fd8'},
  ],
})

export const faceCommands = [
  faceParams,
  faceSet,
  faceExpression,
  faceSmooth,
  faceAge,
  lookParams,
  eyesSet,
  eyesPreset,
  skinSet,
  lipsSet,
  makeupSet,
] as const
