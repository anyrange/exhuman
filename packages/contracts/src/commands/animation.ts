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

/** A clip from a file as the project keeps it: rest pose and samples of the joints the engine knows. */
export const ImportedClip = Schema.Struct({
  from: Schema.String.annotate({description: 'Name of the file'}),
  seconds: Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(MAX_CLIP_SECONDS)),
  frames: Schema.Int.check(Schema.isBetween({minimum: 2, maximum: 30 * MAX_CLIP_SECONDS + 1})),
  joints: Schema.Array(Schema.String).check(Schema.isBetweenLength(8, 80)),
  rest: Schema.Array(Schema.Finite).annotate({
    description: 'Place [x,y,z] and turn [x,y,z,w] of each joint in the rest pose',
  }),
  standing: Schema.Boolean.annotate({description: 'The rest pose stands, so the feet can follow their own path'}),
  loop: Schema.optionalKey(Schema.Boolean),
  data: Schema.String.check(Schema.isMaxLength(4_000_000)).annotate({
    description: 'Deflated samples: paths of hips and toes, then the turn of every joint',
  }),
})
export type ImportedClip = typeof ImportedClip.Type

const ClipName = Schema.String.check(
  Schema.isPattern(CLIP_NAME_PATTERN, {message: 'Letters, digits, "-" or "_", starting with a letter (max 40)'}),
)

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
    name: ClipName,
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

export const animationImport = defineCommand({
  name: 'animation.import',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Take an animation clip from a .glb or .fbx file, such as one from Mixamo, and fit it to the character.',
  description: [
    'Reads MetaHuman, Unreal, Mixamo and SOMA skeletons. The body and fingers move; the face stays as it is.',
    'The motion is fitted to the proportions of the character, and planted feet stay in place when the skeleton of the',
    'file has toes and a standing rest pose (from Mixamo: FBX with skin). `feet` says whether they do.',
    'The clip is saved in the project, so the file is not needed again. The same name again replaces it.',
    'Then: render.frames to look, pose.from-clip to keep a moment as the pose, export game --clips to ship it.',
  ].join('\n'),
  input: Schema.Struct({
    file: FilePath.annotate({description: '.glb or .fbx with everything inside, up to 100 MB'}),
    name: Schema.optionalKey(ClipName.annotate({description: 'Name of the clip (default: the name of the file)'})),
    take: Schema.optionalKey(Schema.String.annotate({description: 'Which animation, when the file has several'})),
    from: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({description: 'Seconds'})),
    to: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThan(0)).annotate({description: 'Seconds'})),
    loop: Schema.Boolean.annotate({description: 'The clip ends where it starts'}).pipe(withDefault(false)),
    inPlace: Schema.Boolean.annotate({description: 'Take the way it walks out, for a walk cycle on the spot'}).pipe(
      withDefault(false),
    ),
  }),
  output: Schema.Struct({
    name: Schema.String,
    seconds: Schema.Finite,
    joints: Schema.Int.annotate({description: 'Joints of the character that the file moves'}),
    feet: Schema.Literals(['planted', 'copied']).annotate({
      description: 'planted: feet follow the path of the file. copied: only the angles, so they may slide',
    }),
  }),
  positional: ['file', 'name'],
  examples: [
    {cli: '--session hero animation.import Capoeira.fbx'},
    {cli: '--session hero animation.import walk.glb stroll --loop true --in-place true'},
  ],
})

export const poseFromClip = defineCommand({
  name: 'pose.from-clip',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Make one moment of an animation clip the pose of the character.',
  description:
    'Replaces the pose with editable joints: pose.joint and hands.set work on top, pose.set starts over. The face stays as it is.',
  input: Schema.Struct({
    clip: Schema.String.annotate({description: 'Clip id from catalog.list clips'}),
    time: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({description: 'Seconds'}).pipe(withDefault(0)),
  }),
  output: Schema.Struct({clip: Schema.String, time: Schema.Finite, joints: Schema.Int}),
  positional: ['clip'],
  examples: [{cli: '--session hero pose.from-clip Capoeira --time 1.2'}],
})

export const animationRemove = defineCommand({
  name: 'animation.remove',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Remove a clip that animation.make or animation.import saved in the project.',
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

export const animationCommands = [animationMake, animationImport, animationRemove, poseFromClip, renderFrames] as const
