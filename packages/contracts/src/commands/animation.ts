import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {FilePath, HexColor, Vec3, withDefault} from '../primitives.ts'
import {EPIC_NOTICE, renderViewFields} from './output.ts'

const Degrees = Schema.Finite.check(Schema.isBetween({minimum: -180, maximum: 180}))
const Look = Schema.Finite.check(Schema.isBetween({minimum: -1, maximum: 1}))
const Centimetres = Schema.Finite.check(Schema.isBetween({minimum: -200, maximum: 200}))
const Hand = Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.Finite)])
const HeelAngle = Schema.Finite.check(Schema.isBetween({minimum: -35, maximum: 60}))

export const CLIP_NAME_PATTERN = /^[A-Za-z][\w-]{0,39}$/u
export const MAX_CLIP_SECONDS = 60

export const ClipKey = Schema.Struct({
  time: Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: MAX_CLIP_SECONDS})).annotate({
    description: 'Seconds. The first key is at 0',
  }),
  pose: Schema.optionalKey(
    Schema.String.annotate({description: 'Pose preset. Clears joints, hands, move, lift and heel of earlier keys'}),
  ),
  amount: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100}))),
  joints: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Tuple([Degrees, Degrees, Degrees])).annotate({
      description: 'Joint → [x,y,z] degrees on top of the pose, axes as in pose.joint',
    }),
  ),
  hands: Schema.optionalKey(
    Schema.Struct({
      left: Schema.optionalKey(Hand),
      right: Schema.optionalKey(Hand),
      both: Schema.optionalKey(Hand),
    }).annotate({description: 'Hand preset or controls, as in hands.set'}),
  ),
  expression: Schema.optionalKey(
    Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.Finite)]).annotate({
      description: 'Expression preset, or channels as in face.expression',
    }),
  ),
  gaze: Schema.optionalKey(Schema.Tuple([Look, Look]).annotate({description: '[x,y] from -1 to 1'})),
  move: Schema.optionalKey(
    Schema.Tuple([Centimetres, Centimetres, Centimetres]).annotate({
      description: '[x,y,z] cm the hips move; standing feet stay and the knees give',
    }),
  ),
  lift: Schema.optionalKey(
    Schema.Literals(['none', 'left', 'right', 'both']).annotate({
      description: 'Which foot is off the floor. Every other foot stays where it stands',
    }),
  ),
  heel: Schema.optionalKey(
    Schema.Struct({left: Schema.optionalKey(HeelAngle), right: Schema.optionalKey(HeelAngle)}).annotate({
      description: 'Degrees a standing foot rolls: up on its toes, or back on its heel when negative',
    }),
  ),
})
export type ClipKey = typeof ClipKey.Type

/** A made clip as the project keeps it. */
export const ClipRecipe = Schema.Struct({
  keys: Schema.Array(ClipKey).check(Schema.isBetweenLength(2, 64)),
  loop: Schema.Boolean,
  seconds: Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(MAX_CLIP_SECONDS)),
  life: Schema.optionalKey(Schema.Boolean),
  about: Schema.optionalKey(Schema.String),
})
export type ClipRecipe = typeof ClipRecipe.Type

export const animationMake = defineCommand({
  name: 'animation.make',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Make an animation clip from poses. It is saved in the project, plays in renders and goes into exports.',
  description: [
    'A key keeps everything the key before it set, so it only lists what changes. The first one starts from the pose of the character.',
    'Curves between keys are smooth: motion slows down where it turns around and flows through keys on the way.',
    'Feet stay planted where they stand unless `lift` names them; when a foot comes down in a new place the body follows, so steps do not slide.',
    'A loop returns to its first key after --seconds (default: the time of the last key when it has nothing else in it, or else one more step). A looped walk stays on the spot; `speed` says how fast to move it.',
    'Look at the result with render.frames. The same name again replaces the clip.',
  ].join('\n'),
  input: Schema.Struct({
    name: Schema.String.check(
      Schema.isPattern(CLIP_NAME_PATTERN, {message: 'Letters, digits, "-" or "_", starting with a letter (max 40)'}),
    ),
    keys: Schema.Array(ClipKey).check(Schema.isBetweenLength(2, 64)),
    loop: Schema.Boolean.pipe(withDefault(false)),
    seconds: Schema.optionalKey(
      Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(MAX_CLIP_SECONDS)).annotate({
        description: 'Length of the clip',
      }),
    ),
    life: Schema.Boolean.annotate({description: 'Add breathing, blinks and small eye movements'}).pipe(
      withDefault(true),
    ),
  }),
  output: Schema.Struct({
    name: Schema.String,
    seconds: Schema.Finite,
    loop: Schema.Boolean,
    keys: Schema.Int,
    speed: Schema.optionalKey(Vec3.annotate({description: 'Metres per second a looped walk covers, [x,y,z]'})),
  }),
  positional: ['name'],
  examples: [
    {
      cli: `--session hero animation.make nod --keys '[{"time":0},{"time":0.3,"joints":{"head":[0,0,-14]}},{"time":0.6,"joints":{"head":[0,0,3]}},{"time":1,"joints":{"head":[0,0,0]}}]'`,
    },
    {
      cli: `--session hero animation.make bounce --loop true --keys '[{"time":0,"pose":"relaxed"},{"time":0.4,"move":[0,-6,0]},{"time":0.8}]'`,
      note: 'the last key has nothing but its time: the loop ends there',
    },
  ],
})

export const animationRemove = defineCommand({
  name: 'animation.remove',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Remove a clip that animation.make saved in the project.',
  input: Schema.Struct({name: Schema.String}),
  output: Schema.Struct({removed: Schema.String}),
  positional: ['name'],
  examples: [{cli: '--session hero animation.remove nod'}],
})

export const renderFrames = defineCommand({
  name: 'render.frames',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Render moments of an animation clip into one contact sheet PNG, labelled with their time.',
  description:
    'The frames are spread evenly over the clip, or over --from and --to. A loop leaves out its end, which is its start again. The pose of the character is back afterwards.',
  input: Schema.Struct({
    clip: Schema.String.annotate({description: 'Clip id from catalog.list clips'}),
    count: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 16})).pipe(withDefault(6)),
    from: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({description: 'Seconds'})),
    to: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThan(0)).annotate({description: 'Seconds'})),
    ...renderViewFields,
    tileWidth: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})).pipe(withDefault(320)),
    tileHeight: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})).pipe(withDefault(560)),
    columns: Schema.optionalKey(Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 8}))),
    background: Schema.optionalKey(HexColor),
    out: Schema.optionalKey(FilePath),
  }),
  output: Schema.Struct({
    path: Schema.String,
    clip: Schema.String,
    seconds: Schema.Finite,
    times: Schema.Array(Schema.Finite),
    width: Schema.Int,
    height: Schema.Int,
    bytes: Schema.Int,
    notice: Schema.String,
  }),
  positional: ['clip', 'view'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero render.frames wave --count 6'},
    {cli: '--session hero render.frames walk left --count 8 --out walk.png'},
  ],
})

export const animationCommands = [animationMake, animationRemove, renderFrames] as const
