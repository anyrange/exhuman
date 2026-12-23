import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {FilePath, withDefault} from '../primitives.ts'
import {EPIC_NOTICE} from './output.ts'

/** Which side of a person a picture shows. `side` is a profile, whichever way it faces. */
export const MATCH_VIEWS = ['front', 'three-quarter', 'side', 'left', 'right', 'back', 'face'] as const
export const MatchView = Schema.Literals(MATCH_VIEWS)
export type MatchView = typeof MatchView.Type

export const MATCH_PARTS = ['body', 'pose', 'face', 'colors'] as const
export const MatchPart = Schema.Literals(MATCH_PARTS)
export type MatchPart = typeof MatchPart.Type

const Fraction = Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 1}))
const picture = (shows: string) =>
  Schema.optionalKey(FilePath.annotate({description: `Picture of ${shows}; add @left,top,width,height to use a part`}))

/** A value before and after the match. */
const Change = Schema.Tuple([Schema.Finite, Schema.Finite])
const ColorChange = Schema.Struct({
  wanted: Schema.String.annotate({description: '#rrggbb in the picture'}),
  off: Change.annotate({description: 'Perceived difference before and after: 2 is just visible, 10 another colour'}),
})

export const match = defineCommand({
  name: 'match',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  mcp: true,
  summary:
    'Fit the character to reference pictures by itself: body, pose, face and colours. Takes a turnaround sheet and a portrait.',
  description: [
    'Finds the people in each picture and which side they show, then changes measurements, arms and legs, face sliders and',
    'colours until outline, face points and colours agree. One undo step; it never leaves the character worse than before.',
    'Dress and style the hair first where you can: outlines are compared with what the character wears. Measurements that',
    'cloth or long hair hides stay as they are and are listed in leftAlone. Colours are fitted in the light of the scene.',
    'Pictures need a plain or simple background. --height sets the height in cm; a picture alone only shows proportions.',
  ].join('\n'),
  input: Schema.Struct({
    reference: Schema.optionalKey(FilePath.annotate({description: 'Turnaround sheet, whole person or portrait'})),
    face: picture('the face'),
    front: picture('the front'),
    side: picture('a profile'),
    left: picture("the character's left side (it looks to the left)"),
    right: picture("the character's right side (it looks to the right)"),
    back: picture('the back'),
    view: Schema.optionalKey(MatchView.annotate({description: 'What reference shows, when match gets it wrong'})),
    area: Schema.optionalKey(
      Schema.Tuple([Fraction, Fraction, Fraction, Fraction]).annotate({
        description: 'Part of reference to use, as fractions of its size: left,top,width,height',
      }),
    ),
    only: Schema.optionalKey(Schema.Array(MatchPart).annotate({description: 'Fit only these, e.g. face,colors'})),
    rounds: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 6}))
      .annotate({description: 'More rounds take longer and fit a little closer'})
      .pipe(withDefault(2)),
    height: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: 135, maximum: 220})).annotate({description: 'Known height in cm'}),
    ),
    out: Schema.optionalKey(FilePath.annotate({description: 'Where to write the comparison picture'})),
  }),
  output: Schema.Struct({
    path: Schema.String.annotate({description: 'Comparison picture: reference, character, outlines'}),
    score: Change.annotate({description: '0..1 over all parts, before and after'}),
    outline: Schema.Record(Schema.String, Change).annotate({description: 'Shared area of the outlines per view, 0..1'}),
    face: Schema.optionalKey(
      Schema.Record(Schema.String, Change).annotate({
        description: 'How far each feature is off, in % of the length from brows to chin',
      }),
    ),
    colors: Schema.optionalKey(Schema.Record(Schema.String, ColorChange)),
    set: Schema.Struct({
      body: Schema.optionalKey(Schema.Record(Schema.String, Change)),
      pose: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.Finite))),
      face: Schema.optionalKey(
        Schema.Record(Schema.String, Change).annotate({description: 'The 12 that changed most; face.params lists all'}),
      ),
      look: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    }),
    leftAlone: Schema.Array(Schema.String).annotate({description: 'Measurements the pictures do not show, and why'}),
    wears: Schema.optionalKey(
      Schema.Record(Schema.String, Schema.String).annotate({description: 'What the person wears, for dressing'}),
    ),
    remains: Schema.Array(Schema.Struct({what: Schema.String, next: Schema.optionalKey(Schema.String)})).annotate({
      description: 'What is still off, worst first, and the call that helps',
    }),
    seconds: Schema.Finite,
    notice: Schema.String,
  }),
  positional: ['reference', 'face'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero match turnaround.png face.png'},
    {cli: '--session hero match front.png --only body,pose --height 172'},
    {cli: '--session hero match --front sheet.png@0,0,0.25,1 --side sheet.png@0.5,0,0.25,1'},
  ],
})

export const matchCommands = [match] as const
