import * as Schema from 'effect/Schema'
import * as SchemaTransformation from 'effect/SchemaTransformation'
import {defineCommand} from '../command.ts'
import {StateHash, withDefault} from '../primitives.ts'

export const CATALOG_KINDS = [
  'presets',
  'hairstyles',
  'garments',
  'looks',
  'poses',
  'clips',
  'expressions',
  'eyes',
  'skins',
  'tones',
  'finishes',
  'lights',
  'views',
  'crops',
  'lashes',
  'handPresets',
  'footPresets',
  'fabrics',
  'exports',
] as const
export const CatalogKind = Schema.Literals(CATALOG_KINDS)
export type CatalogKind = typeof CatalogKind.Type

const IdRow = Schema.Struct({id: Schema.String})
const Picture = Schema.NullOr(Schema.String).annotate({
  description:
    'Path of a rendered WebP picture on the daemon, such as /thumbs/garments/boots.webp; null when there is none',
})
const NamedRow = Schema.Struct({id: Schema.String, name: Schema.String})

/** One row per thing you can pick, as `catalog.list <kind>` reports it. */
export const CATALOG_ROWS = {
  presets: NamedRow,
  hairstyles: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    color: Schema.NullOr(Schema.String).annotate({
      description: "The groom's own color; null for cuts that keep the current one",
    }),
    source: Schema.String.annotate({description: '"procedural" or where the groom comes from'}),
  }),
  garments: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    type: Schema.String,
    slot: Schema.NullOr(Schema.String),
    accessory: Schema.Boolean,
    about: Schema.optionalKey(Schema.String.annotate({description: 'What it looks like: length, cut, sleeves'})),
    picture: Picture,
  }),
  looks: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    garments: Schema.Array(Schema.String).annotate({description: 'Garment preset ids'}),
    picture: Picture,
  }),
  poses: NamedRow,
  clips: Schema.Struct({
    id: Schema.String,
    seconds: Schema.NullOr(Schema.Finite),
    source: Schema.optionalKey(
      Schema.Literals(['installed', 'exhuman', 'project']).annotate({description: 'project: made by animation.make'}),
    ),
    loop: Schema.optionalKey(Schema.Boolean),
    about: Schema.optionalKey(Schema.String),
  }),
  expressions: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    values: Schema.optionalKey(
      Schema.Record(Schema.String, Schema.Finite).annotate({description: 'Every other channel goes to 0'}),
    ),
  }),
  eyes: Schema.Struct({
    id: Schema.Int.annotate({description: 'The index `eyes.preset` takes, from 1'}),
    label: Schema.String.annotate({description: "The preset's own label"}),
    name: Schema.String.annotate({description: 'The iris colour in words, such as brown, hazel or grey-blue'}),
    color: Schema.String.annotate({description: 'The iris colour as #hex'}),
    centre: Schema.NullOr(Schema.String).annotate({
      description: 'The colour at the pupil as #hex, for radial irises; null otherwise',
    }),
    primary: Schema.String.annotate({description: "The preset's primary iris colour as #hex"}),
    secondary: Schema.String.annotate({description: "The preset's secondary iris colour as #hex"}),
  }),
  skins: NamedRow,
  tones: Schema.Struct({
    id: Schema.Int.annotate({description: 'The index `skin.set --tone` takes, from 0'}),
    color: Schema.String,
  }),
  finishes: IdRow,
  lights: Schema.Struct({
    id: Schema.String,
    name: Schema.optionalKey(Schema.String),
    gradient: Schema.optionalKey(
      Schema.NullOr(Schema.String).annotate({description: 'CSS background the mood has when no backdrop color is set'}),
    ),
  }),
  views: NamedRow,
  crops: NamedRow,
  lashes: NamedRow,
  handPresets: IdRow,
  footPresets: IdRow,
  fabrics: IdRow,
  exports: NamedRow,
} as const satisfies Readonly<Record<CatalogKind, Schema.Top>>
export type CatalogRow<K extends CatalogKind = CatalogKind> = (typeof CATALOG_ROWS)[K]['Type']

const rowsOrIds = <R extends Schema.Top, I extends Schema.Top>(row: R, id: I) =>
  Schema.optionalKey(Schema.Union([Schema.Array(row), Schema.Array(id)]))

const Catalogs = Schema.Struct({
  presets: rowsOrIds(CATALOG_ROWS.presets, Schema.String),
  hairstyles: rowsOrIds(CATALOG_ROWS.hairstyles, Schema.String),
  garments: rowsOrIds(CATALOG_ROWS.garments, Schema.String),
  looks: rowsOrIds(CATALOG_ROWS.looks, Schema.String),
  poses: rowsOrIds(CATALOG_ROWS.poses, Schema.String),
  clips: rowsOrIds(CATALOG_ROWS.clips, Schema.String),
  expressions: rowsOrIds(CATALOG_ROWS.expressions, Schema.String),
  eyes: rowsOrIds(CATALOG_ROWS.eyes, Schema.Int),
  skins: rowsOrIds(CATALOG_ROWS.skins, Schema.String),
  tones: rowsOrIds(CATALOG_ROWS.tones, Schema.Int),
  finishes: rowsOrIds(CATALOG_ROWS.finishes, Schema.String),
  lights: rowsOrIds(CATALOG_ROWS.lights, Schema.String),
  views: rowsOrIds(CATALOG_ROWS.views, Schema.String),
  crops: rowsOrIds(CATALOG_ROWS.crops, Schema.String),
  lashes: rowsOrIds(CATALOG_ROWS.lashes, Schema.String),
  handPresets: rowsOrIds(CATALOG_ROWS.handPresets, Schema.String),
  footPresets: rowsOrIds(CATALOG_ROWS.footPresets, Schema.String),
  fabrics: rowsOrIds(CATALOG_ROWS.fabrics, Schema.String),
  exports: rowsOrIds(CATALOG_ROWS.exports, Schema.String),
})

// On the wire this stays the open record, so a daemon may add a catalog that this
// contract does not know yet.
const CatalogOutput = Schema.Record(Schema.String, Schema.Unknown).pipe(
  Schema.decodeTo(
    Schema.StructWithRest(Catalogs, [Schema.Record(Schema.String, Schema.Unknown)]),
    SchemaTransformation.passthroughSubtype(),
  ),
)

export const stateGet = defineCommand({
  name: 'state.get',
  group: 'state',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'Read the editor state (the project JSON), optionally one dotted path, pruned to a depth.',
  description: [
    'The state is the same JSON a .exhuman project stores (ctx.s). Top-level keys include:',
    'targets (pinned body measurements by control id), detail, pose, angles, head (face values, expression),',
    'digits, look (skin, hair, eyes, lighting...), wardrobe (garments), camera, attachments.',
    'Use --path look.hairColor or --path wardrobe.items.0 and --depth to keep responses small.',
  ].join('\n'),
  input: Schema.Struct({
    path: Schema.optionalKey(
      Schema.String.annotate({
        description: 'Dotted path, e.g. "look.groom" or "wardrobe.items.0.regions.whole"',
      }),
    ),
    depth: Schema.Int.check(Schema.isBetween({minimum: 0, maximum: 12}))
      .annotate({description: 'Collapse objects deeper than this'})
      .pipe(withDefault(2)),
    keys: Schema.Boolean.annotate({description: 'Only list the keys at this path'}).pipe(withDefault(false)),
  }),
  output: Schema.Struct({path: Schema.String, value: Schema.Unknown, stateHash: StateHash}),
  positional: ['path'],
  examples: [
    {cli: '--session hero state.get', note: 'top-level overview'},
    {cli: '--session hero state.get look.groom --depth 3'},
    {cli: '--session hero state.get wardrobe.items --depth 1'},
  ],
})

export const stateSet = defineCommand({
  name: 'state.set',
  group: 'state',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Low-level: set one state path through the same checks as every edit (prefer the typed commands).',
  description: [
    'Writes value at a dotted path inside ctx.edit(), so the scene re-solves and the step is journaled like any panel edit.',
    'Use this for controls that have no dedicated command (e.g. look.keyWarmth, head.detailScale).',
    'Set --measure true for body measurement targets (re-runs the body solver) and --remove true to delete the key.',
    'The editor validates nothing here beyond what its own draw does; invalid values are rolled back if the redraw throws.',
  ].join('\n'),
  input: Schema.Struct({
    path: Schema.String.check(Schema.isMinLength(1)).annotate({
      description: 'Dotted path under the state, e.g. "look.exposure"',
    }),
    value: Schema.optionalKey(Schema.Json.annotate({description: 'JSON value (CLI: parsed as JSON when possible)'})),
    remove: Schema.Boolean.pipe(withDefault(false)),
    measure: Schema.Boolean.annotate({
      description: 'Re-solve body measurements (for targets/detail paths)',
    }).pipe(withDefault(false)),
  }),
  output: Schema.Struct({path: Schema.String, value: Schema.Unknown}),
  positional: ['path', 'value'],
  examples: [
    {cli: '--session hero state.set look.exposure 0.5'},
    {cli: '--session hero state.set look.backdrop \'"#202020"\''},
  ],
})

export const catalogList = defineCommand({
  name: 'catalog.list',
  group: 'state',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  mcp: true,
  summary:
    'Everything you can pick: presets, hairstyles, garments, looks, poses, clips, expressions, eyes, skins, lights, views.',
  input: Schema.Struct({
    kind: Schema.optionalKey(CatalogKind.annotate({description: 'One catalog (default: all, names only)'})),
  }),
  output: CatalogOutput,
  positional: ['kind'],
  examples: [{cli: '--session hero catalog.list'}, {cli: '--session hero catalog.list garments'}],
})

export const stateCommands = [stateGet, stateSet, catalogList] as const
