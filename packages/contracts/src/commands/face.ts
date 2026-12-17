import * as Schema from "effect/Schema";
import { defineCommand } from "../command.ts";
import { HexColor, Side, withDefault } from "../primitives.ts";

const Bounded = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.isBetween({ minimum, maximum }));

export const faceParams = defineCommand({
  name: "face.params",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: true,
  mcp: true,
  summary:
    "Face controls with current values: shape sliders, anatomy rows, expression channels, presets.",
  input: Schema.Struct({
    section: Schema.Literals(["shape", "anatomy", "expression", "all"]).pipe(withDefault("all")),
    group: Schema.optionalKey(
      Schema.String.annotate({ description: "Filter by group, e.g. Nose, Mouth, Eyes, Brows" }),
    ),
  }),
  output: Schema.Struct({
    shape: Schema.optionalKey(Schema.Array(Schema.Unknown)),
    anatomy: Schema.optionalKey(Schema.Unknown),
    expression: Schema.optionalKey(Schema.Unknown),
  }),
  positional: ["section"],
  examples: [
    { cli: "--session hero face.params shape --group Nose" },
    { cli: "--session hero face.params expression" },
  ],
});

export const faceSet = defineCommand({
  name: "face.set",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  mcp: true,
  summary:
    "Set face shape sliders (−100..100), e.g. noseLength=30 jawWidth=-20; or anatomy rows with --anatomy.",
  description:
    "Same as Face → Shape sliders (head.values). With --anatomy true the keys are anatomy rows (head.anatomy) applied to --side.",
  input: Schema.Struct({
    values: Schema.Record(Schema.String, Bounded(-100, 100)),
    anatomy: Schema.Boolean.pipe(withDefault(false)),
    side: Side.pipe(withDefault("both")),
  }),
  output: Schema.Struct({ values: Schema.Record(Schema.String, Schema.Unknown) }),
  assignments: "values",
  examples: [
    { cli: "--session hero face.set noseLength=25 jawWidth=-15 eyeSize=10" },
    { cli: "--session hero face.set cheekbones=30 --anatomy true" },
  ],
});

export const faceExpression = defineCommand({
  name: "face.expression",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  mcp: true,
  summary:
    "Apply an expression preset (smile, laugh, surprise, ...) and/or set expression channels (0..1) and gaze.",
  input: Schema.Struct({
    preset: Schema.optionalKey(
      Schema.String.annotate({
        description:
          "neutral, smile, laugh, surprise, browFurrow, browQuery, concern, blink, teeth",
      }),
    ),
    values: Schema.optionalKey(
      Schema.Record(Schema.String, Bounded(-1, 1)).annotate({
        description: "Channel key → value, e.g. browRaise=0.4",
      }),
    ),
    gaze: Schema.optionalKey(
      Schema.Tuple([Bounded(-1, 1), Bounded(-1, 1)]).annotate({
        description: "[x, y] eye direction, -1..1",
      }),
    ),
  }),
  output: Schema.Struct({ expression: Schema.Unknown }),
  positional: ["preset"],
  assignments: "values",
  examples: [
    { cli: "--session hero face.expression smile" },
    { cli: "--session hero face.expression browRaise=0.5 --gaze 0.3,0" },
  ],
});

export const lookParams = defineCommand({
  name: "look.params",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: true,
  summary:
    "Skin, eye and makeup controls with ranges and current values (colors as #hex), plus the tone, finish and type choices.",
  description:
    "Everything skin.set, eyes.set and makeup.set accept. Skin controls are grouped as in the editor's Skin panel; makeup colors are converted from the editor's linear values to #hex.",
  input: Schema.Struct({
    section: Schema.Literals(["skin", "eyes", "makeup", "all"]).pipe(withDefault("all")),
  }),
  output: Schema.Struct({
    skin: Schema.optionalKey(Schema.Unknown),
    eyes: Schema.optionalKey(Schema.Unknown),
    makeup: Schema.optionalKey(Schema.Unknown),
  }),
  positional: ["section"],
  examples: [{ cli: "--session hero look.params" }, { cli: "--session hero look.params makeup" }],
});

export const eyesSet = defineCommand({
  name: "eyes.set",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary:
    "Procedural eye look: eyeColor (#hex), iris/pupil size, ring, veins, wetness, ... per side.",
  description:
    "Keys: eyeColor, eyeInnerColor (#hex); eyeInnerMix, eyeIris, eyePupil, eyeRing, eyeRotation, eyeFibres, eyeFractal, eyeCrypts, eyeFurrows, eyeRelief, eyeSeed, eyeVeins, eyeVesselReach, eyeIrisDepth, eyeWetness (numbers). Switches the eyes to the procedural (studio) source.",
  input: Schema.Struct({
    values: Schema.Record(Schema.String, Schema.Union([Schema.Finite, HexColor])),
    side: Side.pipe(withDefault("both")),
  }),
  output: Schema.Struct({ eyes: Schema.Unknown }),
  assignments: "values",
  examples: [{ cli: "--session hero eyes.set eyeColor=#3b6a8a eyePupil=35" }],
});

export const eyesPreset = defineCommand({
  name: "eyes.preset",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary: "Apply one of the MetaHuman Creator eye presets (1-based index from catalog.list eyes).",
  input: Schema.Struct({ index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)) }),
  output: Schema.Struct({ index: Schema.Int, name: Schema.NullOr(Schema.String) }),
  positional: ["index"],
  examples: [{ cli: "--session hero eyes.preset 3" }],
});

export const skinSet = defineCommand({
  name: "skin.set",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  mcp: true,
  summary:
    "Skin tone (#hex or tone index), finish preset, library map and the 66 skin shader controls.",
  description:
    "tone: #hex or 0–15 from catalog.list tones. finish: Natural, Soft matte, Dewy, Oily, After exercise, Freckled, Weathered. library: procedural (others need optional content). values: skin control key → number (see state.get look).",
  input: Schema.Struct({
    tone: Schema.optionalKey(
      Schema.Union([HexColor, Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 15 }))]),
    ),
    finish: Schema.optionalKey(Schema.String),
    library: Schema.optionalKey(Schema.String),
    values: Schema.optionalKey(Schema.Record(Schema.String, Schema.Finite)),
  }),
  output: Schema.Struct({ skin: Schema.Unknown }),
  assignments: "values",
  examples: [
    { cli: "--session hero skin.set --tone #c68e6e --finish Dewy" },
    { cli: "--session hero skin.set skinFreckles=40 skinOil=35" },
  ],
});

export const MakeupLayer = Schema.Literals(["Foundation", "Eyes", "Blush", "Lips"]);

export const makeupSet = defineCommand({
  name: "makeup.set",
  group: "face",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary:
    "Creator makeup: Foundation, Eyes, Blush, Lips layers (type, #hex colors, intensity/roughness/opacity 0..1).",
  description: [
    "Types — Eyes: None, ThinLiner, SoftSmokey, FullThinLiner, CatEye, PandaSmudge, DramaticSmudge, DoubleMod, ClassicBar;",
    "Blush: None, Angled, Apple, LowSweep, HighCurve; Lips: None, Natural, Hollywood, Cupid.",
    "Fields — Foundation: bApplyFoundation, PresetIndex (0–34 shade), Intensity, Roughness, Concealer;",
    "Eyes: Type, PrimaryColor, SecondaryColor, Roughness, Opacity, Edge, SecondaryStrength, Metalness;",
    "Blush: Type, Color, Intensity, Roughness; Lips: Type, Color, Roughness, Opacity, Metalness. Colors as #hex.",
  ].join("\n"),
  input: Schema.Struct({
    layer: MakeupLayer,
    values: Schema.Record(
      Schema.String,
      Schema.Union([Schema.Finite, Schema.String, Schema.Boolean]),
    ),
  }),
  output: Schema.Struct({ makeup: Schema.Unknown }),
  positional: ["layer"],
  assignments: "values",
  examples: [
    { cli: "--session hero makeup.set Lips Type=Natural Color=#8a2b35 Opacity=0.6" },
    { cli: "--session hero makeup.set Eyes Type=CatEye" },
  ],
});

export const faceCommands = [
  faceParams,
  faceSet,
  faceExpression,
  lookParams,
  eyesSet,
  eyesPreset,
  skinSet,
  makeupSet,
] as const;
