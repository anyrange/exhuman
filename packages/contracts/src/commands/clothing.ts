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
  scale: [20, 220],
  turn: [-180, 180],
  thickness: [0.5, 4],
  clearance: [0, 5],
  waistHeight: [-35, 60],
  thighEase: [40, 210],
  kneeEase: [30, 210],
  hem: [300, 650],
  break: [0, 25],
  pleat: [0, 32],
  press: [0, 100],
  shoe: [0, 35],
} as const satisfies Record<string, readonly [number, number]>

/** Garment types that take less than the general range of a key. */
export const TYPE_FIT_RANGES: Readonly<
  Record<string, Readonly<Partial<Record<keyof typeof FIT_RANGES, readonly [number, number]>>>>
> = {trousers: {length: [84, 106]}}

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
  color: Schema.NullOr(Schema.String),
  fabric: Schema.NullOr(Schema.String),
  regions: Schema.Array(Schema.String),
  fit: Schema.NullOr(Schema.String).annotate({
    description: 'Fit status, e.g. Settled, Waiting or Pinned',
  }),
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

export const clothingAdd = defineCommand({
  name: 'clothing.add',
  group: 'clothing',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Add a garment, shoe or accessory from the library (catalog.list garments); conflicting pieces are hidden.',
  description:
    'Same as clicking a card in Clothing → Library. Garments are fitted to the current body and pose in the browser. Settling loose cloth over lower layers needs the optional native cloth solver (not installed by exhuman); without it the authored tailored fit is used. motoJacket, trousers, halterTop and capri are cut to the body and never need it.',
  input: Schema.Struct({
    garment: Schema.String.annotate({
      description:
        'Preset id, e.g. knitCrew, plaidMini, trousers, capri, halterTop, motoJacket, boots, hoodie, sweater, pleats, tights',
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
  examples: [{cli: '--session hero clothing.add hoodie --color #3d5a80'}, {cli: '--session hero clothing.add boots'}],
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
    'group fit keys: ease -50..100, length 25..250, offset 0..50, stretch 25..200, height 0..100, tilt -18..18, scale 20..220, turn -180..180, thickness .5..4, clearance 0..5. trousers are drafted from the body, in mm around one leg: thighEase 40..210, kneeEase 30..210, hem 300..650 (opening), waistHeight -35..60, break 0..25, pleat 0..32, shoe 0..35 (room for the shoe; 24 clears boots, less keeps a narrow leg), press 0..100 (crease, %), length 84..106 (% of the inseam). Only keys the region already has are written (see clothing.list --regions true). --fabric switches the fabric (catalog.list fabrics).',
  input: Schema.Struct({
    garment: GarmentRef,
    region: Schema.String.pipe(withDefault('whole')),
    group: Schema.Literals(['fit', 'material', 'physical', 'contact']).pipe(withDefault('fit')),
    values: RegionValues.pipe(withDefault({})),
    fabric: Schema.optionalKey(Schema.String),
  }),
  output: Schema.Struct({
    id: Schema.String,
    region: Schema.String,
    values: RegionValues,
    fabric: Schema.optionalKey(Schema.String),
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
  clothingAdd,
  clothingLook,
  clothingRemove,
  clothingDye,
  clothingFit,
  clothingVisible,
] as const
