import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {HexColor, withDefault} from '../primitives.ts'

export const FIT_RANGES = {
  ease: [-50, 100],
  length: [25, 250],
  offset: [0, 50],
  stretch: [25, 200],
  height: [0, 100],
  tilt: [-18, 18],
  around: [0, 180],
  slim: [0, 100],
  scale: [20, 220],
  turn: [-180, 180],
  thickness: [0.5, 4],
  clearance: [0, 5],
  waistHeight: [-90, 80],
  thighEase: [10, 260],
  kneeEase: [10, 260],
  hem: [220, 650],
  break: [0, 25],
  pleat: [0, 32],
  press: [0, 100],
  shoe: [0, 35],
  hipEase: [0, 420],
  turnUp: [0, 60],
  chestEase: [0, 320],
  waistEase: [0, 420],
  sleeve: [0, 106],
  sleeveEase: [0, 220],
  wrist: [130, 460],
  neckWidth: [110, 290],
  neckDrop: [-20, 160],
  flare: [0, 100],
  pleats: [8, 48],
  check: [40, 250],
} as const satisfies Record<string, readonly [number, number]>

type FitRanges = Readonly<Partial<Record<keyof typeof FIT_RANGES, readonly [number, number]>>>

const LEGS: FitRanges = {length: [60, 106], waistHeight: [-60, 80], hipEase: [0, 80]}
const TOPS: FitRanges = {length: [60, 140]}
const SKIRTS: FitRanges = {length: [45, 170], waistHeight: [-90, 60], hipEase: [0, 220]}

/** Garment types that take less than the general range of a key. */
export const TYPE_FIT_RANGES: Readonly<Record<string, FitRanges>> = {
  trousers: {
    length: [84, 106],
    waistHeight: [-35, 60],
    thighEase: [40, 210],
    kneeEase: [30, 210],
    hem: [300, 650],
  },
  jeans: LEGS,
  chinos: LEGS,
  ribSweater: TOPS,
  plainHoodie: TOPS,
  crewTee: TOPS,
  scoopTank: TOPS,
  buttonShirt: TOPS,
  openShirt: TOPS,
  pleatedMidi: SKIRTS,
  satinSlip: {length: [40, 130], hipEase: [0, 220]},
  flareDress: {length: [45, 170], hipEase: [0, 220]},
}

const GarmentRef = Schema.String.annotate({
  description: 'Garment id from clothing.list (or its preset id / name)',
})

const RegionValue = Schema.Union([Schema.Finite, Schema.String, Schema.Boolean])
const RegionValues = Schema.Record(Schema.String, RegionValue)

export const GarmentRegion = Schema.Struct({
  fabric: Schema.String,
  fit: Schema.Record(Schema.String, RegionValue).annotate({
    description: 'Only the keys this region has; clothing.fit writes no others',
  }),
  material: Schema.Record(Schema.String, RegionValue),
})
export type GarmentRegion = typeof GarmentRegion.Type

export const WornGarment = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  preset: Schema.NullOr(Schema.String).annotate({
    description: 'The catalog.list garments id it was made from',
  }),
  visible: Schema.Boolean,
  side: Schema.optionalKey(Schema.String).annotate({description: "A hair clip's side"}),
  color: Schema.NullOr(Schema.String),
  fabric: Schema.NullOr(Schema.String),
  regions: Schema.Array(Schema.String),
  fit: Schema.NullOr(Schema.String).annotate({
    description:
      'Settled: hangs as clothing.settle left it. Outdated: the body, pose or fabric changed since; settle again. Null: the authored fit',
  }),
  loose: Schema.optionalKey(Schema.Boolean).annotate({description: 'True when clothing.settle can let it hang'}),
  detail: Schema.optionalKey(
    Schema.Record(Schema.String, GarmentRegion).annotate({
      description: "Every region's values, with --regions true",
    }),
  ),
})
export type WornGarment = typeof WornGarment.Type

export const clothingList = defineCommand({
  name: 'clothing.list',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  mcp: true,
  summary: 'The worn garments (outermost first): id, name, type, visible, regions, colors, fit status.',
  input: Schema.Struct({
    regions: Schema.Boolean.annotate({
      description: "Include each region's fit/material values",
    }).pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    shown: Schema.Boolean,
    items: Schema.Array(WornGarment),
    fitRanges: Schema.optionalKey(Schema.Record(Schema.String, Schema.Tuple([Schema.Finite, Schema.Finite]))),
  }),
  examples: [{cli: '--session hero clothing.list'}, {cli: '--session hero clothing.list --regions true'}],
})

const RangedValue = Schema.Union([
  Schema.Struct({value: Schema.Finite, min: Schema.Finite, max: Schema.Finite}),
  Schema.Struct({value: Schema.Boolean}),
])

export const GarmentParams = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  regions: Schema.Record(
    Schema.String,
    Schema.Struct({
      fabric: Schema.String,
      color: Schema.NullOr(Schema.String),
      fit: Schema.Record(Schema.String, RangedValue),
      material: Schema.optionalKey(Schema.Record(Schema.String, RangedValue)),
    }),
  ),
})
export type GarmentParams = typeof GarmentParams.Type

export const clothingParams = defineCommand({
  name: 'clothing.params',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  summary: 'What a library garment can be set to, worn or not: its regions, fabrics, colors and fit keys with ranges.',
  description:
    'The values are those the garment starts with. clothing.fit and the outfit of `character` take these keys.',
  input: Schema.Struct({
    garment: Schema.String.annotate({description: 'Preset id from catalog.list garments'}),
    material: Schema.Boolean.annotate({description: 'Also the material values'}).pipe(withDefault(false)),
  }),
  output: GarmentParams,
  positional: ['garment'],
  examples: [{cli: '--session hero clothing.params hoodie'}],
})

export const clothingAdd = defineCommand({
  name: 'clothing.add',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Add a garment, shoe or accessory from the library (catalog.list garments); conflicting pieces are hidden.',
  description:
    'Same as clicking a card in Clothing → Library. Garments are fitted to the current body and pose. clothing.settle then lets loose ones hang.',
  input: Schema.Struct({
    garment: Schema.String.annotate({
      description:
        'Preset id, e.g. jeans, chinos, crewTee, buttonShirt, openShirt, ribSweater, plainHoodie, flareDress, satinSlip, pleatedMidi, trousers, hoodie, leatherJacket, motoJacket, boots, combatBoots, loafers, lowSneakers, tights, buttonClip (a hair clip; add several)',
    }),
    color: Schema.optionalKey(HexColor.annotate({description: 'Dye the whole garment'})),
  }),
  output: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    type: Schema.String,
    hidden: Schema.Array(Schema.String),
    color: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
  positional: ['garment'],
  examples: [
    {cli: '--session hero clothing.add hoodie --color #3d5a80'},
    {cli: '--session hero clothing.add canvasLow', note: 'low canvas sneakers with a white sole'},
    {cli: '--session hero clothing.add slimJeans --color #1f2a3d'},
    {cli: '--session hero clothing.add buttonClip --color #f2b632', note: 'each one more takes the next free place'},
  ],
})

export const clothingLook = defineCommand({
  name: 'clothing.look',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Wear a complete After Hours look (heather, plum, washed, bias, tour, midnight), replacing the clothing stack.',
  input: Schema.Struct({look: Schema.String}),
  output: Schema.Struct({look: Schema.String, items: Schema.Array(Schema.String)}),
  positional: ['look'],
  examples: [{cli: '--session hero clothing.look heather'}],
})

export const clothingRemove = defineCommand({
  name: 'clothing.remove',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Remove a garment from the outfit (use "all" to remove everything).',
  input: Schema.Struct({garment: GarmentRef}),
  output: Schema.Struct({removed: Schema.Array(Schema.String), remaining: Schema.Int}),
  positional: ['garment'],
  examples: [{cli: '--session hero clothing.remove 3f2a...'}, {cli: '--session hero clothing.remove all'}],
})

export const clothingDye = defineCommand({
  name: 'clothing.dye',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Dye a garment (#hex). --region whole (default) dyes every region; or a named region from clothing.list.',
  input: Schema.Struct({
    garment: GarmentRef,
    color: HexColor,
    region: Schema.String.pipe(withDefault('whole')),
  }),
  output: Schema.Struct({id: Schema.String, region: Schema.String, color: Schema.String}),
  positional: ['garment', 'color'],
  examples: [
    {cli: '--session hero clothing.dye hoodie #3d5a80'},
    {cli: '--session hero clothing.dye sandTop #222222 --region sleeves'},
  ],
})

export const clothingFit = defineCommand({
  name: 'clothing.fit',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    'Garment fit/material/fabric values per region: ease, length, offset, stretch, height (tuck), tilt, scale, ...',
  description:
    'group fit keys: ease -50..100, length 25..250, offset 0..50, stretch 25..200, height 0..100, tilt -18..18, scale 20..220, turn -180..180, thickness .5..4, clearance 0..5. trousers are drafted from the body, in mm around one leg: thighEase 40..210, kneeEase 30..210, hem 300..650 (opening), waistHeight -35..60, break 0..25, pleat 0..32, shoe 0..35 (room for the shoe; 24 clears boots, less keeps a narrow leg), press 0..100 (crease, %), length 84..106 (% of the inseam). jeans and chinos: the same keys, wider (thighEase and kneeEase 10..260, hem 220..650, waistHeight -60..80, length 60..106), and hipEase 0..80, turnUp 0..60 (turned hem, mm). ribSweater, plainHoodie, crewTee, scoopTank, buttonShirt, openShirt, mm around: chestEase 0..320, waistEase and hipEase 0..420, sleeveEase 0..220, wrist 130..460 (sleeve opening), neckWidth 110..290, neckDrop -20..160 (lower neckline), sleeve 0..106 (% of the arm), length 60..140 (%); buttonShirt tucked=true or false; openShirt check 40..250 (size of the plaid, %). motoJacket belted=true or false (belt ends, epaulets and coin pocket); leatherJacket is its close, plain cut. pleatedMidi and flareDress: length 45..170 (100 ends at the knee), hipEase 0..220, flare 0..100; pleatedMidi pleats 8..48 (count). satinSlip: chestEase, waistEase, hipEase, flare and neckDrop as above, length 40..130 (100 ends at mid-calf). buttonClip sits on the hair: --side, around 0..180 (° from the face to the back of the head), height 0..100 (ears to crown), scale 20..220 (size, %), turn (rotation), offset (mm off the hair); a dye colors its button, --region thread or clip the rest. highTops and canvasLow: slim 0..100 (0 roomy, 100 close to the foot). Only keys the region already has are written (see clothing.list --regions true). --fabric switches the fabric (catalog.list fabrics).',
  input: Schema.Struct({
    garment: GarmentRef,
    region: Schema.String.pipe(withDefault('whole')),
    group: Schema.Literals(['fit', 'material', 'physical', 'contact']).pipe(withDefault('fit')),
    values: RegionValues.pipe(withDefault({})),
    fabric: Schema.optionalKey(Schema.String),
    side: Schema.optionalKey(
      Schema.Literals(['left', 'right']).annotate({description: "The character's side, for a hair clip"}),
    ),
  }),
  output: Schema.Struct({
    id: Schema.String,
    region: Schema.String,
    values: RegionValues,
    side: Schema.optionalKey(Schema.String),
    fabric: Schema.optionalKey(Schema.String),
    notes: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  positional: ['garment'],
  assignments: 'values',
  examples: [
    {cli: '--session hero clothing.fit knitCrew height=100', note: 'front tuck'},
    {cli: '--session hero clothing.fit plaidMini length=80'},
    {
      cli: '--session hero clothing.fit trousers thighEase=55 kneeEase=45 hem=370 shoe=8',
      note: 'slim cut, for low shoes',
    },
    {cli: '--session hero clothing.fit trousers thighEase=145 kneeEase=140 hem=485 pleat=18', note: 'relaxed, pleated'},
    {cli: '--session hero clothing.fit jeans thighEase=60 kneeEase=60 hem=380', note: 'a closer leg'},
    {cli: '--session hero clothing.fit buttonShirt tucked=false', note: 'worn over the waistband'},
    {cli: '--session hero clothing.fit pleatedMidi length=120 pleats=24'},
    {cli: '--session hero clothing.fit buttonClip around=80 height=55 scale=130 turn=20 --side right'},
    {cli: '--session hero clothing.fit highTops slim=70', note: 'closer to the foot'},
  ],
})

export const clothingSettle = defineCommand({
  name: 'clothing.settle',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Let loose clothes hang: weight, folds and contact with the body and the clothes beneath, for this pose.',
  description:
    'Simulates each garment in the current pose, from the inside out, and keeps the result with the project. Settle last: after the body, the pose, the fit and the fabric. A later change keeps the folds and carries them along, but clothing.list then says Outdated. "all" takes every worn garment that can settle; tight ones, shoes and jewelry stay as they are.',
  input: Schema.Struct({
    garment: GarmentRef.pipe(withDefault('all')),
    amount: Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100})).pipe(
      Schema.annotate({description: 'How far to go from the authored fit to the settled cloth, in %'}),
      withDefault(100),
    ),
    clear: Schema.Boolean.annotate({description: 'Take the settled folds off again'}).pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    settled: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        seconds: Schema.Finite,
        movedMm: Schema.Finite.annotate({description: 'Mean movement of the cloth from its authored fit'}),
        maxMm: Schema.Finite,
        gapMm: Schema.Finite.annotate({description: 'Smallest distance to the skin; below 0 it shows through'}),
      }),
    ),
    cleared: Schema.optionalKey(Schema.Array(Schema.String)),
    notes: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  positional: ['garment'],
  examples: [
    {cli: '--session hero clothing.settle', note: 'everything that is worn loose'},
    {cli: '--session hero clothing.settle hoodie --amount 60', note: 'calmer folds'},
    {cli: '--session hero clothing.settle all --clear true'},
  ],
})

export const clothingVisible = defineCommand({
  name: 'clothing.visible',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Show or hide one garment, or all clothing (garment "all").',
  input: Schema.Struct({garment: GarmentRef, visible: Schema.Boolean}),
  output: Schema.Struct({
    shown: Schema.Boolean,
    items: Schema.Array(Schema.Struct({id: Schema.String, name: Schema.String, visible: Schema.Boolean})),
  }),
  positional: ['garment', 'visible'],
  examples: [{cli: '--session hero clothing.visible all false'}, {cli: '--session hero clothing.visible sandTop true'}],
})

export const clothingCommands = [
  clothingList,
  clothingParams,
  clothingAdd,
  clothingLook,
  clothingRemove,
  clothingDye,
  clothingFit,
  clothingSettle,
  clothingVisible,
] as const
