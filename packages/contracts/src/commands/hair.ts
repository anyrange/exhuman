import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {FilePath, HexColor, withDefault} from '../primitives.ts'
import {Beard, beardSet} from './beard.ts'

export const GROOM_RANGES = {
  length: [35, 160],
  volume: [-30, 100],
  curl: [0, 100],
  part: [-100, 100],
  density: [1000, 20000],
  width: [30, 210],
  coverage: [0, 150],
  clump: [0, 100],
  frizz: [0, 100],
  gloss: [0, 100],
  roots: [0, 100],
  tips: [0, 100],
  hold: [0, 98],
  stiffness: [0, 100],
  damping: [1, 100],
  wind: [-100, 100],
  friction: [0, 150],
  taper: [0, 100],
  bangs: [0, 100],
  fade: [0, 100],
  fadeHeight: [0, 100],
  lineUp: [0, 100],
  flyaway: [0, 100],
  waveSize: [4, 200],
  tuckLeft: [0, 100],
  tuckRight: [0, 100],
  gray: [0, 100],
  crown: [-60, 100],
  hairline: [-100, 100],
} as const satisfies Record<string, readonly [number, number]>

export const GROOM_ZONE_KEYS = ['length', 'curl', 'part', 'volume', 'hold'] as const
export const GROOM_ZONE_IDS = {fringe: '1', sides: '2', back: '3'} as const

export const LASH_SHAPES = [
  'none',
  'ShortSparse',
  'ShortFine',
  'ShortThin',
  'LongSlightCurl',
  'LongCurl',
  'LongThickCurl',
  'default',
] as const

export const LASH_DEFAULTS = {
  UpperLength: 0.5,
  LowerLength: 0.5,
  FibreWidth: 0.5,
  Curl: 0.5,
  Fan: 0.5,
  Clumping: 0,
  Melanin: 0.3,
  Redness: 0.28,
  Roughness: 0.25,
} as const

const Range = Schema.Tuple([Schema.Finite, Schema.Finite])

export const HairStyle = Schema.Struct({
  id: Schema.NullOr(Schema.String).annotate({
    description: 'Cut id, or "none" when the character has no hair',
  }),
  name: Schema.NullOr(Schema.String),
  libraryId: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type HairStyle = typeof HairStyle.Type

export const GroomControl = Schema.Struct({
  key: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  value: Schema.NullOr(Schema.Finite),
  zoned: Schema.Boolean.annotate({description: 'Can also be set per zone'}),
})
export type GroomControl = typeof GroomControl.Type

export const GroomZoneValues = Schema.Struct({
  length: Schema.NullOr(Schema.Finite),
  curl: Schema.NullOr(Schema.Finite),
  part: Schema.NullOr(Schema.Finite),
  volume: Schema.NullOr(Schema.Finite),
  hold: Schema.NullOr(Schema.Finite),
}).annotate({description: "The zone's own values; null follows the whole head"})
export type GroomZoneValues = typeof GroomZoneValues.Type

export const GroomZones = Schema.Struct({
  fringe: GroomZoneValues,
  sides: GroomZoneValues,
  back: GroomZoneValues,
})
export type GroomZones = typeof GroomZones.Type

export const Brows = Schema.Struct({
  color: Schema.NullOr(Schema.String),
  density: Schema.NullOr(Schema.Finite),
  length: Schema.NullOr(Schema.Finite),
  softness: Schema.NullOr(Schema.Finite),
  lift: Schema.optionalKey(Schema.Finite),
  thickness: Schema.optionalKey(Schema.Finite),
  arch: Schema.optionalKey(Schema.Finite),
  ranges: Schema.Struct({
    density: Range,
    length: Range,
    softness: Range,
    lift: Schema.optionalKey(Range),
    thickness: Schema.optionalKey(Range),
    arch: Schema.optionalKey(Range),
  }),
})
export type Brows = typeof Brows.Type

const StubbleColor = Schema.String.annotate({description: '#hex, or "hair" when it follows the hair colour'})

export const Stubble = Schema.Struct({
  amount: Schema.Finite,
  color: StubbleColor,
  scalp: Schema.Finite.annotate({description: 'Hair shade on the scalp under short hair'}),
  zones: Schema.Struct({
    mustache: Schema.Finite,
    chin: Schema.Finite,
    jaw: Schema.Finite,
    cheeks: Schema.Finite,
    neck: Schema.Finite,
    soul: Schema.optionalKey(Schema.Finite),
  }),
  range: Range,
})
export type Stubble = typeof Stubble.Type

export const Lashes = Schema.Struct({
  shape: Schema.String,
  shapes: Schema.Array(Schema.String),
  values: Schema.Record(Schema.String, Schema.Finite),
  defaults: Schema.Record(Schema.String, Schema.Finite),
  dye: Schema.NullOr(Schema.String).annotate({description: '#rrggbb; null when the lashes were never dyed'}),
  range: Range,
})
export type Lashes = typeof Lashes.Type

const groomResult = Object.fromEntries(Object.keys(GROOM_RANGES).map(key => [key, Schema.optional(Schema.Finite)])) as {
  readonly [K in keyof typeof GROOM_RANGES]: Schema.optional<typeof Schema.Finite>
}

const lashResult = Object.fromEntries(Object.keys(LASH_DEFAULTS).map(key => [key, Schema.optional(Schema.Finite)])) as {
  readonly [K in keyof typeof LASH_DEFAULTS]: Schema.optional<typeof Schema.Finite>
}

const Percent = Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100}))

export const hairParams = defineCommand({
  name: 'hair.params',
  group: 'hair',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Current hairstyle, color and every groom control with its range (also per zone), plus brows and lashes.',
  description:
    'Everything hair.groom, hair.color, brows.set and lashes.set accept, with current values. style is "none" when the character has no hair.',
  input: Schema.Struct({}),
  output: Schema.Struct({
    style: HairStyle,
    color: Schema.NullOr(Schema.String),
    rootColor: Schema.NullOr(Schema.String),
    rootLength: Schema.NullOr(Schema.Finite).annotate({description: 'mm; null without a root color'}),
    rootFeather: Schema.NullOr(Schema.Finite).annotate({description: 'mm; null without a root color'}),
    accent: Schema.NullOr(Schema.String).annotate({description: 'Color of the streaks'}),
    streaks: Schema.Finite.annotate({description: 'Share of the locks in the accent color, %'}),
    renderMode: Schema.NullOr(Schema.String),
    groom: Schema.Array(GroomControl),
    zones: Schema.NullOr(GroomZones),
    brows: Brows,
    stubble: Schema.optionalKey(Stubble),
    beard: Schema.optionalKey(Beard),
    lashes: Lashes,
  }),
  examples: [{cli: '--session hero hair.params'}],
})

export const hairSet = defineCommand({
  name: 'hair.set',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Apply a hairstyle (Epic studio grooms like Hair_S_Casual / Hair_M_BobStraight, or procedural cuts), optionally with a color.',
  description: [
    'Same as clicking a card in Hair → Hairstyle → Library: the cut is fitted to the head and replaces any headwear.',
    'Studio grooms (20,000 strands, from setup): Hair_M_BobStraight ("Bob Straight"), Hair_S_Casual ("Short Casual").',
    'Procedural cuts (no download, editable): silk, bob, shag (short, layered, ends flicked out), pixie (short, side-swept), lob (long bob to the collarbone), waves, coils, tail, braid, cascade.',
    'Rooted cuts (procedural, a root for every hair, the most natural): tousled (loose waves to the shoulders, side part), softBob (chin length, ends turned in), long (straight to the waist, with bangs), swept (short, combed over the forehead), sidePart (short, parted, combed to the side and off the forehead), curlyCrop (short curls with a skin fade), coily (very short coils). hair.groom has part, bangs, fade, fadeHeight, lineUp, flyaway, waveSize, tuckLeft/tuckRight and gray for them.',
    'Use "none" to remove hair. Color defaults to the style\'s own color.',
  ].join('\n'),
  input: Schema.Struct({
    style: Schema.String.annotate({
      description: 'Cut id or name (catalog.list hairstyles), procedural cut, or "none"',
    }),
    color: Schema.optionalKey(HexColor),
  }),
  output: Schema.Struct({
    style: Schema.String,
    name: Schema.NullOr(Schema.String),
    color: Schema.NullOr(Schema.String),
  }),
  positional: ['style'],
  examples: [
    {cli: '--session hero hair.set Hair_S_Casual --color #7b4731'},
    {cli: '--session hero hair.set waves'},
    {cli: '--session hero hair.set tousled --color #84471f'},
    {cli: '--session hero hair.set none'},
  ],
})

export const hairColor = defineCommand({
  name: 'hair.color',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Tint the current hairstyle (#hex). Optional root color for dark roots or an ombré ("none" removes it).',
  description:
    'The roots reach rootLength mm along each hair (0..120, default 20) and fade into the color over rootFeather mm (1..80, default 14).\nA long, soft root on short hair colors only the ends.\nstreaks (0..100) dyes that share of the locks in the accent color, below the roots. 0 removes them.',
  input: Schema.Struct({
    color: HexColor,
    rootColor: Schema.optionalKey(Schema.Union([HexColor, Schema.Literal('none')])),
    rootLength: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 120}))),
    rootFeather: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({minimum: 1, maximum: 80}))),
    accent: Schema.optionalKey(HexColor.annotate({description: 'Color of the streaks'})),
    streaks: Schema.optionalKey(Percent.annotate({description: 'Share of the locks in the accent color'})),
  }),
  output: Schema.Struct({color: Schema.String}),
  positional: ['color'],
  examples: [
    {cli: '--session hero hair.color #975b3d'},
    {cli: '--session hero hair.color #c08a4e --root-color #3b2417 --root-length 60 --root-feather 50'},
    {cli: '--session hero hair.color #6b4327 --accent #d9a860 --streaks 40'},
  ],
})

export const hairGroom = defineCommand({
  name: 'hair.groom',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Groom parameters: length, volume, curl, part, density, width, clump, frizz, gloss, roots, tips, hold, stiffness, ...',
  description: `Ranges: ${Object.entries(GROOM_RANGES)
    .map(([key, [min, max]]) => `${key} ${min}..${max}`)
    .join(
      ', ',
    )}. With --zone fringe|sides|back only ${GROOM_ZONE_KEYS.join('/')} apply to that zone. renderMode: strands|hybrid.
taper (0 = off) shortens the hair at the nape and above the ears toward a fade; the crown and the fringe keep their length.
bangs lays a fringe over the forehead on any loose cut, brow length at length=100. waveSize is the length of one wave in mm (curl sets its height). gray turns that share of the hairs gray (any cut).
fade cuts the sides and the nape down to the skin (rooted cuts and studio grooms); fadeHeight is how high it reaches: 50 is normal, 75 a high fade. tuckLeft and tuckRight comb a side behind the ear, 90 shows the ear; lineUp cuts the hairline to a clean, square line; flyaway loosens single hairs; crown lifts the hair at the top and hairline moves the line over the forehead up (+) or down (-), up to 13 mm (rooted cuts only).
On rooted cuts part moves the parting toward the character's left (+) or right (-); 0 is the middle.`,
  input: Schema.Struct({
    values: Schema.Record(Schema.String, Schema.Finite).pipe(withDefault({})),
    zone: Schema.Literals(['all', 'fringe', 'sides', 'back']).pipe(withDefault('all')),
    clear: Schema.optionalKey(
      Schema.Array(Schema.Literals(GROOM_ZONE_KEYS)).annotate({
        description: 'Zone values to drop, so that the zone follows the whole head again',
      }),
    ),
    renderMode: Schema.optionalKey(Schema.Literals(['strands', 'hybrid'])),
  }),
  output: Schema.Struct({
    groom: Schema.Struct({
      ...groomResult,
      cut: Schema.optional(Schema.String),
      renderMode: Schema.optional(Schema.String),
      zones: Schema.optional(
        Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Finite)).annotate({
          description: 'Per-zone overrides keyed by zone number (1 fringe, 2 sides, 3 back)',
        }),
      ),
    }),
  }),
  assignments: 'values',
  examples: [
    {cli: '--session hero hair.groom length=120 curl=40 volume=20'},
    {cli: '--session hero hair.groom length=70 --zone fringe'},
    {cli: '--session hero hair.groom taper=70'},
    {cli: '--session hero hair.groom part=-55 bangs=50 gray=30'},
    {cli: '--session hero hair.groom --zone fringe --clear length'},
  ],
})

export const hairMatch = defineCommand({
  name: 'hair.match',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Fit the hair to a portrait by itself: the cut, its length, volume, parting and tucks, and the color.',
  description: [
    'Finds the hair in the picture, looks at the character from where it was taken, and tries cuts and groom values until',
    'both outlines agree. It takes a minute or two and is one undo step. Fit the face first (match), and put on the top.',
    'The outline says nothing about curl, wave size, strand width or gloss: set those by eye afterwards (hair.groom).',
    '--style keeps to one cut. The picture it writes shows the reference, the character, and both outlines: red is only',
    'in the reference, blue only on the character.',
  ].join('\n'),
  input: Schema.Struct({
    picture: FilePath.annotate({
      description: 'Portrait from the front with all of the hair; add @left,top,width,height to use a part',
    }),
    style: Schema.optionalKey(Schema.String.annotate({description: 'Fit only this cut (catalog.list hairstyles)'})),
    rounds: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 5}))
      .annotate({description: 'More rounds take longer and fit a little closer'})
      .pipe(withDefault(3)),
    out: Schema.optionalKey(FilePath.annotate({description: 'Where to write the comparison picture'})),
  }),
  output: Schema.Struct({
    path: Schema.String,
    style: Schema.String,
    groom: Schema.Record(Schema.String, Schema.Finite).annotate({
      description: 'The values it set; fringe.volume is the volume of that zone',
    }),
    color: Schema.String,
    colorOff: Schema.Finite.annotate({description: 'Perceived difference that is left: 2 is just visible'}),
    overlap: Schema.Finite.annotate({description: 'How much of both outlines is the same, 0..1'}),
    next: Schema.Array(Schema.String).annotate({description: 'The cuts that came nearest after it'}),
    notes: Schema.Array(Schema.String),
  }),
  positional: ['picture'],
  examples: [{cli: '--session hero hair.match face.png'}, {cli: '--session hero hair.match face.png --style tousled'}],
})

export const browsSet = defineCommand({
  name: 'brows.set',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Eyebrows: color (#hex), density, thickness, arch, length, softness and lift (0..100).',
  description:
    'thickness is the height of the brow and arch its bow: 50 is normal, thickness 85 and arch 10 are heavy, straight brows.\nlift raises the hairs off the skin in layers, for bushy brows. The finer shape is in the anatomy rows: face.params anatomy --group Brows.',
  input: Schema.Struct({
    color: Schema.optionalKey(HexColor),
    density: Schema.optionalKey(Percent),
    length: Schema.optionalKey(Percent),
    softness: Schema.optionalKey(Percent),
    lift: Schema.optionalKey(Percent),
    thickness: Schema.optionalKey(Percent.annotate({description: 'Height of the brow; 50 is normal'})),
    arch: Schema.optionalKey(Percent.annotate({description: '50 is normal, 0 a straight brow'})),
  }),
  output: Schema.Struct({
    brows: Schema.Struct({
      color: Schema.optional(Schema.String),
      density: Schema.optional(Schema.Finite),
      length: Schema.optional(Schema.Finite),
      softness: Schema.optional(Schema.Finite),
      lift: Schema.optional(Schema.Finite),
      thickness: Schema.optional(Schema.Finite),
      arch: Schema.optional(Schema.Finite),
    }),
  }),
  examples: [
    {cli: '--session hero brows.set --color #2a1d18 --density 80'},
    {cli: '--session hero brows.set --density 95 --thickness 85 --arch 15'},
  ],
})

export const stubbleSet = defineCommand({
  name: 'stubble.set',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    'Stubble and beard shadow: --amount 0..100, --color #hex or hair, zones mustache, soul, chin, jaw, cheeks, neck (0..100), and --scalp shade under short hair.',
  description: [
    'A procedural layer on the skin (no grooms or extra assets): amount is the overall density, from a',
    'five-o-clock shadow (~25) through stubble (~50) to a dense short beard (~85). The colour follows the',
    'scalp hair unless set. Zone values scale each area; defaults mustache 100, chin 100, jaw 100, cheeks 70,',
    'neck 45; soul, the patch under the lower lip, follows the chin until set. --amount 0 removes it.',
    '--scalp 0..100 (independent of amount) tints the scalp inside the hairline with the hair colour: the',
    'skin under a fade, a buzz cut or a sparse short groom (pair it with hair.groom taper).',
  ].join('\n'),
  input: Schema.Struct({
    amount: Schema.optionalKey(Percent),
    scalp: Schema.optionalKey(Percent.annotate({description: 'Hair shade on the scalp under short hair'})),
    color: Schema.optionalKey(
      Schema.Union([HexColor, Schema.Literal('hair')]).annotate({
        description: '#hex, or "hair" to follow the hair colour',
      }),
    ),
    values: Schema.Record(Schema.String, Percent).pipe(withDefault({})),
  }),
  output: Schema.Struct({
    stubble: Schema.Struct({
      amount: Schema.Finite,
      color: StubbleColor,
      scalp: Schema.Finite,
      mustache: Schema.NullOr(Schema.Finite),
      chin: Schema.NullOr(Schema.Finite),
      jaw: Schema.NullOr(Schema.Finite),
      cheeks: Schema.NullOr(Schema.Finite),
      neck: Schema.NullOr(Schema.Finite),
      soul: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    }).annotate({description: 'Zone values are null until set'}),
  }),
  assignments: 'values',
  examples: [
    {cli: '--session hero stubble.set --amount 45', input: {amount: 45}},
    {cli: '--session hero stubble.set --amount 60 --color #2a2019 cheeks=40 neck=20'},
    {cli: '--session hero stubble.set --scalp 60'},
  ],
})

export const lashesSet = defineCommand({
  name: 'lashes.set',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    'Eyelashes: shape (none, ShortSparse, ShortFine, ShortThin, LongSlightCurl, LongCurl, LongThickCurl, default) and groom values.',
  description:
    'values (0..1): UpperLength, LowerLength, FibreWidth, Curl, Fan, Clumping, Melanin, Redness, Roughness; color: dye #hex.',
  input: Schema.Struct({
    shape: Schema.optionalKey(Schema.String),
    values: Schema.optionalKey(
      Schema.Record(Schema.String, Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 1}))),
    ),
    color: Schema.optionalKey(HexColor),
  }),
  output: Schema.Struct({
    lashes: Schema.Struct({
      shape: Schema.optional(Schema.String),
      ...lashResult,
      DyeColor: Schema.optional(Schema.Array(Schema.Finite).annotate({description: 'Linear RGBA, 0..1'})),
      SaltAndPepper: Schema.optional(Schema.Finite),
      Lightness: Schema.optional(Schema.Finite),
      bEnableGrooms: Schema.optional(Schema.Boolean),
    }),
  }),
  positional: ['shape'],
  assignments: 'values',
  examples: [{cli: '--session hero lashes.set LongCurl Curl=0.7'}],
})

export const hairCommands = [
  hairParams,
  hairSet,
  hairColor,
  hairGroom,
  hairMatch,
  browsSet,
  stubbleSet,
  beardSet,
  lashesSet,
] as const
