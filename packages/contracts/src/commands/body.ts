import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {FilePath, Side, withDefault} from '../primitives.ts'

const KeyList = Schema.Array(Schema.String).annotate({
  description: 'Control keys (label slug like "waist", "high-hip", or numeric id)',
})

export const BodyControl = Schema.Struct({
  key: Schema.String,
  id: Schema.Int,
  label: Schema.String,
  group: Schema.String,
  unit: Schema.String,
  value: Schema.Finite.annotate({description: 'The pinned target, or the solved value'}),
  fitted: Schema.Finite.annotate({description: 'What the solver reached'}),
  withSculpt: Schema.Finite.annotate({description: 'Measured with sculpting applied'}),
  min: Schema.Finite,
  max: Schema.Finite,
  pinned: Schema.Boolean,
  estimated: Schema.Boolean,
  readOnly: Schema.Boolean,
})
export type BodyControl = typeof BodyControl.Type

export const DetailControl = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  unit: Schema.String,
  left: Schema.NullOr(Schema.Finite),
  right: Schema.NullOr(Schema.Finite),
})
export type DetailControl = typeof DetailControl.Type

export const DetailRegion = Schema.Struct({
  side: Schema.String,
  controls: Schema.Array(DetailControl),
})
export type DetailRegion = typeof DetailRegion.Type

export const MuscleDefinition = Schema.Struct({
  available: Schema.Boolean,
  value: Schema.Finite,
  min: Schema.Finite,
  max: Schema.Finite,
  reason: Schema.optionalKey(Schema.String.annotate({description: 'Why it is unavailable on this machine'})),
})
export type MuscleDefinition = typeof MuscleDefinition.Type

export const BodyDetail = Schema.Struct({
  muscleDefinition: MuscleDefinition,
  breasts: DetailRegion,
  glutes: DetailRegion,
})
export type BodyDetail = typeof BodyDetail.Type

export const BodyParams = Schema.Struct({
  controls: Schema.Array(BodyControl),
  detail: Schema.optionalKey(BodyDetail),
  pinnedCount: Schema.Int,
})
export type BodyParams = typeof BodyParams.Type

export const bodyParams = defineCommand({
  name: 'body.params',
  group: 'body',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  mcp: true,
  summary: 'Every body control: key, label, group, unit, live range, current value, pinned or solved.',
  description: [
    'Controls are the MetaHuman body solver contours: Global (Masculine/Feminine, Muscularity, Fat, Height),',
    'Upper/Lower Torso, Neck, Arms, Legs (circumferences and lengths in cm) and two read-only Diagnostics.',
    '"pinned" means the value is a solver target you (or the preset) set; other values are solved from the pins.',
    'min/max are the live ranges the editor allows for this body (they move with height). Detail controls',
    '(breasts, glutes, muscle definition) are listed under detail.',
  ].join('\n'),
  input: Schema.Struct({
    group: Schema.optionalKey(
      Schema.String.annotate({
        description: 'Only this group (Global, Upper Torso, Lower Torso, Neck, Arms, Legs, Diagnostics)',
      }),
    ),
    detail: Schema.Boolean.annotate({
      description: 'Include breast/glute/definition detail controls',
    }).pipe(withDefault(true)),
  }),
  output: BodyParams,
  positional: ['group'],
  examples: [{cli: '--session hero body.params'}, {cli: '--session hero body.params Arms'}],
})

export const FittedTarget = Schema.Struct({
  target: Schema.Finite,
  fitted: Schema.Finite,
  unit: Schema.String,
  pinned: Schema.Boolean,
})
export type FittedTarget = typeof FittedTarget.Type

export const bodySet = defineCommand({
  name: 'body.set',
  group: 'body',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: 'Set body measurements (key=value, cm for lengths); each set value becomes a pinned solver target.',
  description: [
    'Same path as dragging a Body → Params slider: the value becomes a solver target (pinned) and the body re-solves.',
    'Pin other measurements first (body.pin or --pin) to keep them fixed while this one changes,',
    'e.g. `body.set waist=66 --pin height` keeps the height while slimming the waist.',
    'Values outside the live range are rejected unless --force true. Returns target vs fitted values.',
    'fat and muscularity also widen the neck, unless you set or pin neck.',
    'masculine-feminine runs from -2 (masculine) to 2 (feminine); set it before the measurements it shapes.',
  ].join('\n'),
  input: Schema.Struct({
    values: Schema.Record(Schema.String, Schema.Finite).annotate({
      description: 'Control key → value, e.g. {"height":172,"waist":66}',
    }),
    pin: Schema.optionalKey(
      KeyList.annotate({
        description: 'Also pin these controls at their current values (same edit)',
      }),
    ),
    force: Schema.Boolean.annotate({description: 'Allow values outside the live range'}).pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    values: Schema.Record(Schema.String, FittedTarget),
    height: Schema.optionalKey(Schema.Finite),
    missed: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
      description: 'Values the body could not reach together with everything else that is pinned',
    }),
  }),
  assignments: 'values',
  examples: [
    {
      cli: '--session hero body.set height=172 waist=66',
      input: {values: {height: 172, waist: 66}},
    },
    {cli: '--session hero body.set chest=92 --pin height,waist'},
    {cli: '--session hero body.set fat=0.8 muscularity=1.2'},
  ],
})

export const bodyPin = defineCommand({
  name: 'body.pin',
  group: 'body',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Pin controls at their current values (or unpin with --off), so other edits keep them fixed.',
  input: Schema.Struct({
    keys: KeyList.check(Schema.isMinLength(1)),
    off: Schema.Boolean.annotate({
      description: 'Unpin instead (the solver may move them again)',
    }).pipe(withDefault(false)),
  }),
  output: Schema.Struct({pinned: Schema.Array(Schema.String)}),
  positional: ['keys'],
  examples: [{cli: '--session hero body.pin height,hip'}, {cli: '--session hero body.pin waist --off'}],
})

export const bodyUnpinAll = defineCommand({
  name: 'body.unpin-all',
  group: 'body',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Clear every pinned measurement (the Body panel\'s "Clear pins").',
  input: Schema.Struct({}),
  output: Schema.Struct({cleared: Schema.Int}),
  examples: [{cli: '--session hero body.unpin-all'}],
})

export const BodyDetailRegion = Schema.Literals([
  'breasts',
  'glutes',
  'physics-breasts',
  'physics-glutes',
  'muscleDefinition',
])

const DetailValues = Schema.Record(Schema.String, Schema.Finite)

export const RegionShape = Schema.Struct({
  left: Schema.optionalKey(DetailValues),
  right: Schema.optionalKey(DetailValues),
  physics: Schema.optionalKey(
    Schema.Union([
      Schema.Boolean,
      Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.Boolean])),
    ]).annotate({description: 'Soft-tissue settings; false when switched off'}),
  ),
})
export type RegionShape = typeof RegionShape.Type

export const BodyDetailValues = Schema.NullOr(
  Schema.Union([Schema.Struct({value: Schema.Finite}), RegionShape]),
).annotate({
  description: 'The region after the edit: { value } for muscleDefinition, null when it is neutral',
})
export type BodyDetailValues = typeof BodyDetailValues.Type

export const bodyDetail = defineCommand({
  name: 'body.detail',
  group: 'body',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Shape breasts or glutes (size, projection, lift, ...), their soft-tissue physics, or muscle definition.',
  description:
    "Keys come from body.params → detail. Values are percentages in each control's range. --side left|right|both (default both).",
  input: Schema.Struct({
    region: BodyDetailRegion,
    values: Schema.Record(Schema.String, Schema.Finite).annotate({
      description: 'Control key → value (for muscleDefinition use {"value": 0..100})',
    }),
    side: Side.pipe(withDefault('both')),
  }),
  output: Schema.Struct({region: Schema.String, values: BodyDetailValues}),
  positional: ['region'],
  assignments: 'values',
  examples: [
    {cli: '--session hero body.detail breasts size=20 lift=10'},
    {cli: '--session hero body.detail glutes projection=15 --side both'},
  ],
})

export const MeasuredControl = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  group: Schema.String,
  unit: Schema.String,
  target: Schema.NullOr(Schema.Finite).annotate({description: 'null when the value is solved'}),
  fitted: Schema.Finite,
  withSculpt: Schema.Finite,
  min: Schema.Finite,
  max: Schema.Finite,
  readOnly: Schema.Boolean,
})
export type MeasuredControl = typeof MeasuredControl.Type

export const FaceDistance = Schema.Struct({
  label: Schema.String,
  unit: Schema.String,
  value: Schema.Finite,
})
export type FaceDistance = typeof FaceDistance.Type

export const SurveyRow = Schema.Struct({
  id: Schema.Int,
  label: Schema.String,
  status: Schema.Literals(['direct', 'proxy', 'unsupported']),
  unit: Schema.String,
  value: Schema.NullOr(Schema.Finite),
  target: Schema.NullOr(Schema.Finite),
  delta: Schema.NullOr(Schema.Finite),
  method: Schema.String,
})
export type SurveyRow = typeof SurveyRow.Type

export const bodyMeasure = defineCommand({
  name: 'body.measure',
  group: 'body',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  mcp: true,
  summary:
    'The measurement report: every control (target/fitted/with sculpt), face distances and the anthropometric survey.',
  description:
    "JSON by default. --format csv returns (and with --out writes) the same CSV as the editor's Measurements export.",
  input: Schema.Struct({
    format: Schema.Literals(['json', 'csv']).pipe(withDefault('json')),
    out: Schema.optionalKey(FilePath.annotate({description: 'Write the CSV here'})),
    survey: Schema.Boolean.annotate({description: 'Include the survey rows (JSON)'}).pipe(withDefault(true)),
  }),
  output: Schema.Struct({
    controls: Schema.optionalKey(Schema.Array(MeasuredControl)),
    face: Schema.optionalKey(Schema.Array(FaceDistance)),
    survey: Schema.optionalKey(Schema.Array(SurveyRow)),
    csv: Schema.optionalKey(Schema.String),
    path: Schema.optionalKey(Schema.String),
    rows: Schema.optionalKey(Schema.Int),
  }),
  examples: [{cli: '--session hero body.measure'}, {cli: '--session hero body.measure --format csv --out hero.csv'}],
})

export const bodyCommands = [bodyParams, bodySet, bodyPin, bodyUnpinAll, bodyDetail, bodyMeasure] as const
