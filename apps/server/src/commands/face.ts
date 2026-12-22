// Face shape, expressions, gaze, eyes, skin and makeup.
import {z} from 'zod'
import {command, hexColor} from '../spec.ts'

const sideEnum = z.enum(['both', 'left', 'right'])

export const faceCommands = [
  command({
    name: 'face.params',
    group: 'face',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Face controls with current values: shape sliders, anatomy rows, expression channels, presets.',
    input: z.object({
      section: z.enum(['shape', 'anatomy', 'expression', 'all']).default('all'),
      group: z.string().optional().describe('Filter by group, e.g. Nose, Mouth, Eyes, Brows'),
    }),
    output: z.object({shape: z.array(z.any()).optional(), anatomy: z.any().optional(), expression: z.any().optional()}),
    positional: ['section'],
    examples: [{cli: '--session hero face.params shape --group Nose'}, {cli: '--session hero face.params expression'}],
    engine: true,
  }),
  command({
    name: 'face.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Set face shape sliders (−100..100), e.g. noseLength=30 jawWidth=-20; or anatomy rows with --anatomy.',
    description:
      'Same as Face → Shape sliders (head.values). With --anatomy true the keys are anatomy rows (head.anatomy) applied to --side.',
    input: z.object({
      values: z.record(z.string(), z.number().min(-100).max(100)),
      anatomy: z.boolean().default(false),
      side: sideEnum.default('both'),
    }),
    output: z.object({values: z.record(z.string(), z.any())}),
    assignments: 'values',
    examples: [
      {cli: '--session hero face.set noseLength=25 jawWidth=-15 eyeSize=10'},
      {cli: '--session hero face.set cheekbones=30 --anatomy true'},
    ],
    engine: true,
  }),
  command({
    name: 'face.expression',
    group: 'face',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Apply an expression preset (smile, laugh, surprise, ...) and/or set expression channels (0..1) and gaze.',
    input: z.object({
      preset: z
        .string()
        .optional()
        .describe('neutral, smile, laugh, surprise, browFurrow, browQuery, concern, blink, teeth'),
      values: z
        .record(z.string(), z.number().min(-1).max(1))
        .optional()
        .describe('Channel key → value, e.g. browRaise=0.4'),
      gaze: z.array(z.number().min(-1).max(1)).length(2).optional().describe('[x, y] eye direction, -1..1'),
    }),
    output: z.object({expression: z.any()}),
    positional: ['preset'],
    assignments: 'values',
    examples: [
      {cli: '--session hero face.expression smile'},
      {cli: '--session hero face.expression browRaise=0.5 --gaze 0.3,0'},
    ],
    engine: true,
  }),
  command({
    name: 'look.params',
    group: 'face',
    scope: 'session',
    readOnly: true,
    summary:
      'Skin, eye, lip and makeup controls with ranges and current values (colors as #hex), plus the tone, finish and type choices.',
    description:
      "Everything skin.set, eyes.set, lips.set and makeup.set accept. Skin controls are grouped as in the editor's Skin panel; makeup colors are converted from the editor's linear values to #hex.",
    input: z.object({section: z.enum(['skin', 'eyes', 'lips', 'makeup', 'all']).default('all')}),
    output: z.object({
      skin: z.any().optional(),
      eyes: z.any().optional(),
      lips: z.any().optional(),
      makeup: z.any().optional(),
    }),
    positional: ['section'],
    examples: [{cli: '--session hero look.params'}, {cli: '--session hero look.params makeup'}],
    engine: true,
  }),
  command({
    name: 'eyes.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary: 'Procedural eye look: eyeColor (#hex), iris/pupil size, ring, veins, wetness, ... per side.',
    description:
      'Keys: eyeColor, eyeInnerColor (#hex); eyeInnerMix, eyeIris, eyePupil, eyeRing, eyeRotation, eyeFibres, eyeFractal, eyeCrypts, eyeFurrows, eyeRelief, eyeSeed, eyeVeins, eyeVesselReach, eyeIrisDepth, eyeWetness (numbers). Switches the eyes to the procedural (studio) source.',
    input: z.object({
      values: z.record(z.string(), z.union([z.number(), hexColor])),
      side: sideEnum.default('both'),
    }),
    output: z.object({eyes: z.any()}),
    assignments: 'values',
    examples: [{cli: '--session hero eyes.set eyeColor=#3b6a8a eyePupil=35'}],
    engine: true,
  }),
  command({
    name: 'eyes.preset',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary: 'Apply one of the MetaHuman Creator eye presets (1-based index; catalog.list eyes names each colour).',
    input: z.object({index: z.number().int().min(1)}),
    output: z.object({index: z.number(), name: z.string().nullable()}),
    positional: ['index'],
    examples: [{cli: '--session hero eyes.preset 3'}],
    engine: true,
  }),
  command({
    name: 'skin.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary: 'Skin tone (#hex or tone index), finish preset, library map and the 66 skin shader controls.',
    description:
      'tone: #hex or 0–15 from catalog.list tones. finish: Natural, Soft matte, Dewy, Oily, After exercise, Freckled, Weathered. library: procedural (others need optional content). values: skin control key → number (see state.get look).',
    input: z.object({
      tone: z.union([hexColor, z.number().int().min(0).max(15)]).optional(),
      finish: z.string().optional(),
      library: z.string().optional(),
      values: z.record(z.string(), z.number()).optional(),
    }),
    output: z.object({skin: z.any()}),
    assignments: 'values',
    examples: [
      {cli: '--session hero skin.set --tone #c68e6e --finish Dewy'},
      {cli: '--session hero skin.set skinFreckles=40 skinOil=35'},
    ],
    engine: true,
  }),
  command({
    name: 'lips.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary:
      'Base lip look (not makeup): lipColor, lipLowerColor (#hex); lipTint, lipGloss, lipCorners, lipDefinition, ... (0..100).',
    description: [
      "The Face → Lips panel's surface controls; makeup.set Lips paints a makeup layer on top of these.",
      'Colors (#hex): lipColor, lipLowerColor. Ranges 0..100: lipLowerMix (how much the lower lip takes lipLowerColor),',
      'lipTint (saturation of the lip color), lipGloss, lipGradient, lipFeather (edge softness), lipScattering,',
      'lipDefinition (fold definition), lipCorners (corner fade), lipFine (relief), lipMapStrength (photo-fitted lips only),',
      'lipBounce, lipDepth (inner lip shading), lowerLipShade (shadow below the lip). Current values: look.params lips.',
    ].join('\n'),
    input: z.object({values: z.record(z.string(), z.union([z.number(), hexColor]))}),
    output: z.object({lips: z.record(z.string(), z.union([z.number(), z.string()]))}),
    assignments: 'values',
    examples: [
      {cli: '--session hero lips.set lipTint=4 lipGloss=12', input: {values: {lipTint: 4, lipGloss: 12}}},
      {cli: '--session hero lips.set lipColor=#a0675f lipLowerColor=#a86f66 lipCorners=70'},
    ],
    engine: true,
  }),
  command({
    name: 'makeup.set',
    group: 'face',
    scope: 'session',
    readOnly: false,
    summary:
      'Creator makeup: Foundation, Eyes, Blush, Lips layers (type, #hex colors, intensity/roughness/opacity 0..1).',
    description: [
      'Types — Eyes: None, ThinLiner, SoftSmokey, FullThinLiner, CatEye, PandaSmudge, DramaticSmudge, DoubleMod, ClassicBar;',
      'Blush: None, Angled, Apple, LowSweep, HighCurve; Lips: None, Natural, Hollywood, Cupid.',
      'Fields — Foundation: bApplyFoundation, PresetIndex (0–34 shade), Intensity, Roughness, Concealer;',
      'Eyes: Type, PrimaryColor, SecondaryColor, Roughness, Opacity, Edge, SecondaryStrength, Metalness;',
      'Blush: Type, Color, Intensity, Roughness; Lips: Type, Color, Roughness, Opacity, Metalness. Colors as #hex.',
    ].join('\n'),
    input: z.object({
      layer: z.enum(['Foundation', 'Eyes', 'Blush', 'Lips']),
      values: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
    }),
    output: z.object({makeup: z.any()}),
    positional: ['layer'],
    assignments: 'values',
    examples: [
      {cli: '--session hero makeup.set Lips Type=Natural Color=#8a2b35 Opacity=0.6'},
      {cli: '--session hero makeup.set Eyes Type=CatEye'},
    ],
    engine: true,
  }),
]
