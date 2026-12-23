import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {Side, Vec3, withDefault} from '../primitives.ts'

export interface DigitControl {
  readonly key: string
  readonly label: string
  readonly group: string
  readonly min: number
  readonly max: number
  readonly unit: '%' | '°'
}

const digit =
  (unit: DigitControl['unit']) =>
  (group: string, key: string, label: string, min = 0, max = 100): DigitControl => ({
    key,
    label,
    group,
    min,
    max,
    unit,
  })
const action = digit('%')
const angle = digit('°')

const fingerControls = (group: string, id: string, baseMax: number) => [
  angle(group, `${id}Base`, 'Metacarpal', -5, baseMax),
  angle(group, `${id}Mcp`, 'MCP flexion', -35, 52),
  angle(group, `${id}Pip`, 'PIP flexion', -23, 78),
  angle(group, `${id}Dip`, 'DIP flexion', -14, 60),
  angle(group, `${id}Spread`, 'Radial tilt', -12, 12),
  angle(group, `${id}Roll`, 'Axial rotation', -12, 12),
]

const smallToeControls = (group: string, id: string, pipMax: number, dipMax: number) => [
  angle(group, `${id}Mtp`, 'MTP extension', -19, 54),
  angle(group, `${id}Ip`, 'PIP flexion', -20, pipMax),
  angle(group, `${id}Dip`, 'DIP flexion', -12, dipMax),
  angle(group, `${id}Spread`, 'Outward tilt', -7, 9),
  angle(group, `${id}Roll`, 'Axial rotation', -12, 12),
]

export const HAND_CONTROLS: ReadonlyArray<DigitControl> = [
  action('Gesture', 'grip', 'Grip'),
  action('Gesture', 'pinch', 'Precision pinch'),
  action('Gesture', 'fingerSpread', 'Spread', -35, 100),
  action('Gesture', 'palmCup', 'Cup palm'),
  action('Gesture', 'opposition', 'Thumb opposition'),
  angle('Wrist', 'wristFlex', 'Flexion', -55, 55),
  angle('Wrist', 'wristDeviation', 'Radial tilt', -30, 20),
  angle('Wrist', 'wristTurn', 'Roll', -70, 70),
  action('Wrist', 'wristSupport', 'Wrist support'),
  angle('Thumb', 'thumbBase', 'Base flexion', -18, 32),
  angle('Thumb', 'thumbSpread', 'Abduction', -15, 32),
  angle('Thumb', 'thumbRoll', 'Axial rotation', -35, 40),
  angle('Thumb', 'thumbMcp', 'MCP flexion', -20, 46),
  angle('Thumb', 'thumbIp', 'IP flexion', -22, 65),
  ...fingerControls('Index', 'index', 6),
  ...fingerControls('Middle', 'middle', 6),
  ...fingerControls('Ring', 'ring', 15),
  ...fingerControls('Little', 'pinky', 15),
]

export const FOOT_CONTROLS: ReadonlyArray<DigitControl> = [
  action('Action', 'toeCurl', 'Curl toes', -100, 100),
  action('Action', 'toeFan', 'Splay toes', -58, 100),
  action('Sole', 'toeCompliance', 'Contact softness'),
  action('Sole', 'toeSideFill', 'Soft tissue between toes'),
  action('Action', 'toeGather', 'Draw toes together'),
  action('Action', 'toeLift', 'Lift toes'),
  angle('Ankle', 'ankleFlex', 'Dorsiflexion', -48, 27),
  angle('Ankle', 'ankleRoll', 'Inversion', -20, 32),
  angle('Ankle', 'ankleTurn', 'Turn out', -24, 32),
  angle('Sole', 'ballFlex', 'Ball extension', -22, 55),
  angle('Sole', 'ballRoll', 'Ball roll', -10, 10),
  angle('Sole', 'ballTurn', 'Ball turn', -9, 8),
  angle('Sole', 'archFlex', 'Longitudinal arch', -8, 12),
  angle('Sole', 'metatarsalFan', 'Metatarsal fan', -2, 7),
  action('Sole', 'padCompression', 'Pad loading'),
  action('Sole', 'plantarFolds', 'Flexion creases'),
  angle('Big toe', 'bigtoeMtp', 'MTP extension', -19, 54),
  angle('Big toe', 'bigtoeIp', 'IP flexion', -20, 42),
  angle('Big toe', 'bigtoeSpread', 'Outward tilt', -7, 9),
  angle('Big toe', 'bigtoeRoll', 'Axial rotation', -12, 12),
  ...smallToeControls('Second toe', 'indextoe', 42, 34),
  ...smallToeControls('Third toe', 'middletoe', 42, 34),
  ...smallToeControls('Fourth toe', 'ringtoe', 42, 34),
  ...smallToeControls('Little toe', 'littletoe', 37, 26),
]

export type DigitPresetValues = Readonly<Record<string, number>>

export const HAND_PRESETS: Readonly<Record<string, DigitPresetValues>> = {
  open: {
    indexMcp: -12,
    indexPip: -10,
    indexDip: -3,
    middleMcp: -15,
    middlePip: -19,
    middleDip: -4,
    ringMcp: -17,
    ringPip: -22,
    ringDip: -5,
    pinkyMcp: -13,
    pinkyPip: -18,
    pinkyDip: -4,
    fingerSpread: 34,
    thumbBase: -4,
  },
  fist: {grip: 100, opposition: 90, palmCup: 30},
  pinch: {pinch: 100},
  point: {
    middleMcp: 40,
    middlePip: 50,
    middleDip: 34,
    ringMcp: 39,
    ringPip: 48,
    ringDip: 34,
    pinkyMcp: 38,
    pinkyPip: 48,
    pinkyDip: 36,
    fingerSpread: 36,
    indexMcp: -10,
    indexPip: -9,
    opposition: 37,
    palmCup: 38,
  },
  hold: {grip: 58, opposition: 52, palmCup: 34},
  fan: {fingerSpread: 90, thumbSpread: 13},
}

export const FOOT_PRESETS: Readonly<Record<string, DigitPresetValues>> = {
  splayed: {toeFan: 86},
  toesUp: {toeLift: 72},
  curled: {toeCurl: 70},
  tiptoe: {ankleFlex: -29, ballFlex: 26, toeLift: 12},
  pointed: {ankleFlex: -35, ballFlex: -6, toeCurl: 14},
  ballet: {ankleTurn: 21, ankleFlex: -6, ballFlex: 8},
}

const CENTER_JOINTS = [
  ['head', 'Head'],
  ['neck_01', 'Neck'],
  ['spine_04', 'Chest'],
  ['spine_02', 'Spine'],
  ['pelvis', 'Pelvis'],
] as const

const SIDE_JOINTS = [
  ['clavicle', 'collar'],
  ['upperarm', 'shoulder'],
  ['lowerarm', 'elbow'],
  ['hand', 'wrist'],
  ['thigh', 'hip'],
  ['calf', 'knee'],
  ['foot', 'ankle'],
  ['ball', 'toes'],
] as const

export interface PoseJoint {
  readonly id: string
  readonly label: string
  readonly side: 'center' | 'left' | 'right'
}

export const POSE_JOINTS: ReadonlyArray<PoseJoint> = [
  ...CENTER_JOINTS.map(([id, label]) => ({id, label, side: 'center' as const})),
  ...SIDE_JOINTS.map(([id, label]) => ({
    id: `${id}_l`,
    label: `Left ${label}`,
    side: 'left' as const,
  })),
  ...SIDE_JOINTS.map(([id, label]) => ({
    id: `${id}_r`,
    label: `Right ${label}`,
    side: 'right' as const,
  })),
]

const Degrees = Schema.Finite.check(Schema.isBetween({minimum: -180, maximum: 180}))

const DigitsInput = Schema.Struct({
  preset: Schema.optionalKey(Schema.String),
  values: Schema.optionalKey(Schema.Record(Schema.String, Schema.Finite)),
  side: Side.pipe(withDefault('both')),
  kind: Schema.Literals(['pose', 'shape']).pipe(withDefault('pose')),
  polish: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(/^(none|#[0-9a-fA-F]{6}(,#[0-9a-fA-F]{6}){4}|#[0-9a-fA-F]{6})$/u, {
        message: 'Use one #RRGGBB color, five separated by commas (thumb or big toe first), or "none"',
      }),
    ).annotate({
      description:
        'Nail polish: one #RRGGBB for every nail, or five separated by commas, from the thumb or big toe to the little one; "none" takes it off',
    }),
  ),
})

const DigitsOutput = Schema.Struct({
  side: Schema.String,
  polish: Schema.optionalKey(Schema.String),
  values: Schema.Record(Schema.String, Schema.Finite).annotate({
    description: 'The controls this call set, as they are now (left side for both)',
  }),
})

export const JointState = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  side: Schema.NullOr(Schema.Literals(['left', 'right'])),
  common: Schema.Boolean.annotate({description: 'One of the joints the editor offers by name'}),
  rotation: Vec3.annotate({description: '[x,y,z] degrees on top of the pose'}),
  translation: Vec3.annotate({description: '[x,y,z] cm on top of the pose'}),
})
export type JointState = typeof JointState.Type

export const DigitState = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  group: Schema.String,
  unit: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  step: Schema.Finite,
  left: Schema.Finite,
  right: Schema.Finite,
})
export type DigitState = typeof DigitState.Type

export const DigitPreset = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  values: Schema.Record(Schema.String, Schema.Finite).annotate({description: 'Every other control goes to 0'}),
})
export type DigitPreset = typeof DigitPreset.Type

export const DigitParams = Schema.Struct({
  controls: Schema.Array(DigitState),
  presets: Schema.Array(DigitPreset),
})
export type DigitParams = typeof DigitParams.Type

export const ClipState = Schema.Struct({
  id: Schema.String,
  time: Schema.Finite,
  seconds: Schema.NullOr(Schema.Finite).annotate({description: 'Length of the clip'}),
  playing: Schema.Boolean,
})
export type ClipState = typeof ClipState.Type

export const poseParams = defineCommand({
  name: 'pose.params',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  summary: 'The pose with its strength, the adjusted joints, every hand and foot control, and the clip on show.',
  description:
    'Everything pose.set, pose.joint, hands.set, feet.set and animation.play accept, with current values. joints has the common joints and any other that was adjusted: rotation in degrees, translation in cm.',
  input: Schema.Struct({}),
  output: Schema.Struct({
    pose: Schema.String,
    amount: Schema.Finite,
    correctives: Schema.Boolean,
    offsets: Schema.Boolean.annotate({description: 'The pose carries offsets of its own, which pose.clear removes'}),
    joints: Schema.Array(JointState),
    hands: DigitParams,
    feet: DigitParams,
    clip: Schema.NullOr(ClipState).annotate({description: 'What animation.play put up; null shows the pose'}),
  }),
  examples: [{cli: '--session hero pose.params'}],
})

export const poseSet = defineCommand({
  name: 'pose.set',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Set the body pose (study, relaxed, a, t, contrapposto, stride, squat, reach, kawaii, ...), strength and correctives.',
  input: Schema.Struct({
    pose: Schema.optionalKey(Schema.String.annotate({description: 'Pose id from catalog.list poses'})),
    amount: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100})).annotate({
        description: 'Pose strength %',
      }),
    ),
    correctives: Schema.optionalKey(Schema.Boolean),
  }),
  output: Schema.Struct({
    pose: Schema.String,
    amount: Schema.Finite,
    correctives: Schema.optionalKey(Schema.Boolean),
  }),
  positional: ['pose'],
  examples: [{cli: '--session hero pose.set contrapposto'}, {cli: '--session hero pose.set relaxed --amount 70'}],
})

export const poseJoint = defineCommand({
  name: 'pose.joint',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Set the rotation of a joint (degrees, local XYZ) on top of the pose; optionally mirror to the other side.',
  description: [
    'Joints: head, neck_01, spine_04 (chest), spine_02, pelvis, and clavicle/upperarm/lowerarm/hand/thigh/calf/foot/ball with _l/_r, plus any rig joint name. --translation (cm) moves a joint. --mirror copies the rotation to the other side, not the translation.',
    'It replaces what this joint had before (pose.params lists it); it does not add to it.',
    'Axes: x twists the bone around its own length.',
    'y+ brings the arm, forearm, thigh and shin in toward the middle, lowers the clavicle, and leans spine, neck and head to the character\u2019s left.',
    'z+ moves the arm, forearm, spine and head back, and the thigh and shin forward: elbows and knees bend with z-.',
  ].join('\n'),
  input: Schema.Struct({
    joint: Schema.String,
    rotation: Schema.optionalKey(Schema.Tuple([Degrees, Degrees, Degrees]).annotate({description: '[x,y,z] degrees'})),
    translation: Schema.optionalKey(
      Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]).annotate({
        description: '[x,y,z] cm',
      }),
    ),
    mirror: Schema.Boolean.pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    joint: Schema.String,
    rotation: Vec3.annotate({description: '[x,y,z] degrees on top of the pose'}),
    translation: Vec3.annotate({description: '[x,y,z] cm on top of the pose'}),
  }),
  positional: ['joint'],
  examples: [
    {cli: '--session hero pose.joint head --rotation 0,15,0'},
    {cli: '--session hero pose.joint upperarm_l --rotation 0,10,-40 --mirror true', note: 'guard: arms forward'},
    {cli: '--session hero pose.joint lowerarm_l --rotation 0,-5,-115 --mirror true', note: 'guard: fists up'},
  ],
})

export const poseClear = defineCommand({
  name: 'pose.clear',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Remove all joint rotations/translations added on top of the pose.',
  input: Schema.Struct({}),
  output: Schema.Struct({cleared: Schema.Boolean}),
  examples: [{cli: '--session hero pose.clear'}],
})

export const handsSet = defineCommand({
  name: 'hands.set',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Hand pose: preset (open, fist, pinch, point, hold, fan) and/or controls (grip, pinch, fingerSpread, indexMcp, thumbIp, wristFlex, ...), and nail color (polish).',
  description:
    'Gesture %: grip, pinch, palmCup, opposition 0..100, fingerSpread -35..100. Wrist °: wristFlex, wristDeviation, wristTurn. Thumb °: thumbBase, thumbSpread, thumbRoll, thumbMcp, thumbIp. Fingers (index/middle/ring/pinky) °: Base, Mcp, Pip, Dip, Spread, Roll (e.g. indexPip). --kind shape edits hand shape/nail controls instead, e.g. fingerPlateEdge 0..15 (nail length, mm), fingerPlateTint 0..100 (how opaque the polish is) and fingerPlateGloss -50..50.',
  input: DigitsInput,
  output: DigitsOutput,
  positional: ['preset'],
  assignments: 'values',
  examples: [
    {cli: '--session hero hands.set fist --side right'},
    {cli: '--session hero hands.set grip=40 fingerSpread=20'},
    {cli: "--session hero hands.set --polish '#b3123a'", note: 'red nails'},
    {
      cli: "--session hero hands.set --side left --polish '#f28fb0,#ffd166,#7bdcb5,#8ecae6,#c8a2e8'",
      note: 'one color per finger, thumb first',
    },
  ],
})

export const feetSet = defineCommand({
  name: 'feet.set',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    'Foot pose: preset (splayed, toesUp, curled, tiptoe, pointed, ballet) and/or controls (toeCurl, toeFan, ankleFlex, ballFlex, ...), and nail color (polish; bare feet only).',
  input: DigitsInput,
  output: DigitsOutput,
  positional: ['preset'],
  assignments: 'values',
  examples: [{cli: '--session hero feet.set tiptoe'}, {cli: "--session hero feet.set --polish '#b3123a'"}],
})

export const animationPlay = defineCommand({
  name: 'animation.play',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  journal: false,
  summary: 'Show an animation clip at a given time (paused by default) so renders capture that frame.',
  description:
    'Clips come from catalog.list clips; animation.make adds your own. Playback is view state, not saved in the project; use animation.stop to return to the authored pose.',
  input: Schema.Struct({
    clip: Schema.String.pipe(withDefault('Idle')),
    time: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({description: 'Seconds'}).pipe(withDefault(0)),
    play: Schema.Boolean.pipe(withDefault(false)),
  }),
  output: Schema.Struct({clip: Schema.String, time: Schema.Finite, playing: Schema.Boolean}),
  positional: ['clip'],
  examples: [{cli: '--session hero animation.play Idle --time 1.5'}],
})

export const animationStop = defineCommand({
  name: 'animation.stop',
  group: 'pose',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  journal: false,
  summary: 'Stop clip playback and return to the authored pose.',
  input: Schema.Struct({}),
  output: Schema.Struct({stopped: Schema.Boolean}),
  examples: [{cli: '--session hero animation.stop'}],
})

export const poseCommands = [
  poseParams,
  poseSet,
  poseJoint,
  poseClear,
  handsSet,
  feetSet,
  animationPlay,
  animationStop,
] as const
