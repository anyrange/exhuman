import * as Schema from "effect/Schema";
import { defineCommand } from "../command.ts";
import { Side, withDefault } from "../primitives.ts";

const Degrees = Schema.Finite.check(Schema.isBetween({ minimum: -180, maximum: 180 }));

const DigitsInput = Schema.Struct({
  preset: Schema.optionalKey(Schema.String),
  values: Schema.optionalKey(Schema.Record(Schema.String, Schema.Finite)),
  side: Side.pipe(withDefault("both")),
  kind: Schema.Literals(["pose", "shape"]).pipe(withDefault("pose")),
});

const DigitsOutput = Schema.Struct({
  side: Schema.String,
  values: Schema.Record(Schema.String, Schema.Unknown),
});

export const poseSet = defineCommand({
  name: "pose.set",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  mcp: true,
  summary:
    "Set the body pose (study, relaxed, a, t, contrapposto, stride, squat, reach, kawaii, ...), strength and correctives.",
  input: Schema.Struct({
    pose: Schema.optionalKey(
      Schema.String.annotate({ description: "Pose id from catalog.list poses" }),
    ),
    amount: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })).annotate({
        description: "Pose strength %",
      }),
    ),
    correctives: Schema.optionalKey(Schema.Boolean),
  }),
  output: Schema.Struct({
    pose: Schema.String,
    amount: Schema.Finite,
    correctives: Schema.optionalKey(Schema.Unknown),
  }),
  positional: ["pose"],
  examples: [
    { cli: "--session hero pose.set contrapposto" },
    { cli: "--session hero pose.set relaxed --amount 70" },
  ],
});

export const poseJoint = defineCommand({
  name: "pose.joint",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary:
    "Rotate a joint (degrees, local XYZ) on top of the pose; optionally mirror to the other side.",
  description:
    "Joints: head, neck_01, spine_04 (chest), spine_02, pelvis, and clavicle/upperarm/lowerarm/hand/thigh/calf/foot/ball with _l/_r, plus any rig joint name. --translation (cm) moves a joint.",
  input: Schema.Struct({
    joint: Schema.String,
    rotation: Schema.optionalKey(
      Schema.Tuple([Degrees, Degrees, Degrees]).annotate({ description: "[x,y,z] degrees" }),
    ),
    translation: Schema.optionalKey(
      Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]).annotate({
        description: "[x,y,z] cm",
      }),
    ),
    mirror: Schema.Boolean.pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    joint: Schema.String,
    rotation: Schema.Unknown,
    translation: Schema.Unknown,
  }),
  positional: ["joint"],
  examples: [
    { cli: "--session hero pose.joint head --rotation 0,15,0" },
    { cli: "--session hero pose.joint upperarm_l --rotation 0,0,-40 --mirror true" },
  ],
});

export const poseClear = defineCommand({
  name: "pose.clear",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary: "Remove all joint rotations/translations added on top of the pose.",
  input: Schema.Struct({}),
  output: Schema.Struct({ cleared: Schema.Boolean }),
  examples: [{ cli: "--session hero pose.clear" }],
});

export const handsSet = defineCommand({
  name: "hands.set",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  mcp: true,
  summary:
    "Hand pose: preset (open, fist, pinch, point, hold, fan) and/or controls (grip, pinch, fingerSpread, indexMcp, thumbIp, wristFlex, ...).",
  description:
    "Gesture %: grip, pinch, palmCup, opposition 0..100, fingerSpread -35..100. Wrist °: wristFlex, wristDeviation, wristTurn. Thumb °: thumbBase, thumbSpread, thumbRoll, thumbMcp, thumbIp. Fingers (index/middle/ring/pinky) °: Base, Mcp, Pip, Dip, Spread, Roll (e.g. indexPip). --kind shape edits hand shape/nail controls instead.",
  input: DigitsInput,
  output: DigitsOutput,
  positional: ["preset"],
  assignments: "values",
  examples: [
    { cli: "--session hero hands.set fist --side right" },
    { cli: "--session hero hands.set grip=40 fingerSpread=20" },
  ],
});

export const feetSet = defineCommand({
  name: "feet.set",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  summary:
    "Foot pose: preset (splayed, toesUp, curled, tiptoe, pointed, ballet) and/or controls (toeCurl, toeFan, ankleFlex, ballFlex, ...).",
  input: DigitsInput,
  output: DigitsOutput,
  positional: ["preset"],
  assignments: "values",
  examples: [{ cli: "--session hero feet.set tiptoe" }],
});

export const animationPlay = defineCommand({
  name: "animation.play",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  journal: false,
  summary:
    "Show an animation clip at a given time (paused by default) so renders capture that frame.",
  description:
    "Clips come from catalog.list clips (Idle is installed by setup). Playback is view state, not saved in the project; use animation.stop to return to the authored pose.",
  input: Schema.Struct({
    clip: Schema.String.pipe(withDefault("Idle")),
    time: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
      .annotate({ description: "Seconds" })
      .pipe(withDefault(0)),
    play: Schema.Boolean.pipe(withDefault(false)),
  }),
  output: Schema.Struct({ clip: Schema.String, time: Schema.Finite, playing: Schema.Boolean }),
  positional: ["clip"],
  examples: [{ cli: "--session hero animation.play Idle --time 1.5" }],
});

export const animationStop = defineCommand({
  name: "animation.stop",
  group: "pose",
  scope: "session",
  runsIn: "page",
  readOnly: false,
  journal: false,
  summary: "Stop clip playback and return to the authored pose.",
  input: Schema.Struct({}),
  output: Schema.Struct({ stopped: Schema.Boolean }),
  examples: [{ cli: "--session hero animation.stop" }],
});

export const poseCommands = [
  poseSet,
  poseJoint,
  poseClear,
  handsSet,
  feetSet,
  animationPlay,
  animationStop,
] as const;
