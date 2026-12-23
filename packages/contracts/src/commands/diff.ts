import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {DiffEntry, FilePath, withDefault} from '../primitives.ts'
import {EPIC_NOTICE, renderViewFields} from './output.ts'

export const AreaChange = Schema.Struct({
  area: Schema.String.annotate({description: 'face, hair, torso, hips, arms, hands, legs, feet or background'}),
  changedPercent: Schema.Finite,
})
export type AreaChange = typeof AreaChange.Type

export const renderDiff = defineCommand({
  name: 'render.diff',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'What an edit changed: before, after and the change marked in one PNG, with percent per body area.',
  description: [
    'a and b are a snapshot name or a revision (exh history); b defaults to the character as it is now.',
    'Both are drawn with the same camera. Clothes count for the body area they cover. The session keeps its state and history.',
  ].join('\n'),
  input: Schema.Struct({
    a: Schema.String.check(Schema.isMinLength(1)).annotate({description: 'Before: snapshot name or revision'}),
    b: Schema.optionalKey(
      Schema.String.check(Schema.isMinLength(1)).annotate({description: 'After: snapshot name or revision'}),
    ),
    ...renderViewFields,
    width: Schema.Int.check(Schema.isBetween({minimum: 128, maximum: 1024})).pipe(withDefault(480)),
    height: Schema.Int.check(Schema.isBetween({minimum: 128, maximum: 1024})).pipe(withDefault(640)),
    out: Schema.optionalKey(FilePath),
  }),
  output: Schema.Struct({
    path: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
    view: Schema.String,
    changedPercent: Schema.Finite.annotate({description: 'Share of the character in the picture that changed'}),
    areas: Schema.Array(AreaChange).annotate({description: 'Largest change first; unchanged areas are left out'}),
    diff: Schema.Array(DiffEntry).annotate({description: 'Values that differ, the first 20'}),
    notice: Schema.String,
    bytes: Schema.optionalKey(Schema.Int),
  }),
  positional: ['a', 'b'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero render.diff before-hair', input: {a: 'before-hair'}},
    {cli: '--session hero render.diff 12 15 --view face', input: {a: '12', b: '15', view: 'face'}},
  ],
})

export const diffCommands = [renderDiff] as const
