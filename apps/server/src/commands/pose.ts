// Pose, joints, hands/feet (digits) and animation clips.
import {z} from 'zod'
import {command} from '../spec.ts'

const side = z.enum(['both', 'left', 'right']).default('both')

export const poseCommands = [
  command({
    name: 'pose.params',
    group: 'pose',
    scope: 'session',
    readOnly: true,
    summary: 'The pose with its strength, the adjusted joints, every hand and foot control, and the clip on show.',
    description:
      'Everything pose.set, pose.joint, hands.set, feet.set and animation.play accept, with current values. joints has the common joints and any other that was adjusted: rotation in degrees, translation in cm.',
    input: z.object({}),
    output: z.object({
      pose: z.string(),
      amount: z.number(),
      correctives: z.boolean(),
      offsets: z.boolean(),
      joints: z.array(z.any()),
      hands: z.any(),
      feet: z.any(),
      clip: z.any(),
    }),
    examples: [{cli: '--session hero pose.params'}],
    engine: true,
  }),
  command({
    name: 'pose.set',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary:
      'Set the body pose (study, relaxed, a, t, contrapposto, stride, squat, reach, kawaii, ...), strength and correctives.',
    input: z.object({
      pose: z.string().optional().describe('Pose id from catalog.list poses'),
      amount: z.number().min(0).max(100).optional().describe('Pose strength %'),
      correctives: z.boolean().optional(),
    }),
    output: z.object({pose: z.string(), amount: z.number()}),
    positional: ['pose'],
    examples: [{cli: '--session hero pose.set contrapposto'}, {cli: '--session hero pose.set relaxed --amount 70'}],
    engine: true,
  }),
  command({
    name: 'pose.joint',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    summary: 'Rotate a joint (degrees, local XYZ) on top of the pose; optionally mirror to the other side.',
    description:
      'Joints: head, neck_01, spine_04 (chest), spine_02, pelvis, and clavicle/upperarm/lowerarm/hand/thigh/calf/foot/ball with _l/_r, plus any rig joint name. --translation (cm) moves a joint. --mirror copies the rotation to the other side, not the translation.',
    input: z.object({
      joint: z.string(),
      rotation: z.array(z.number().min(-180).max(180)).length(3).optional().describe('[x,y,z] degrees'),
      translation: z.array(z.number()).length(3).optional().describe('[x,y,z] cm'),
      mirror: z.boolean().default(false),
    }),
    output: z.object({joint: z.string(), rotation: z.any(), translation: z.any()}),
    positional: ['joint'],
    examples: [
      {cli: '--session hero pose.joint head --rotation 0,15,0'},
      {cli: '--session hero pose.joint upperarm_l --rotation 0,0,-40 --mirror true'},
    ],
    engine: true,
  }),
  command({
    name: 'pose.clear',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    summary: 'Remove all joint rotations/translations added on top of the pose.',
    input: z.object({}),
    output: z.object({cleared: z.boolean()}),
    examples: [{cli: '--session hero pose.clear'}],
    engine: true,
  }),
  command({
    name: 'hands.set',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    mcp: true,
    summary:
      'Hand pose: preset (open, fist, pinch, point, hold, fan) and/or controls (grip, pinch, fingerSpread, indexMcp, thumbIp, wristFlex, ...).',
    description:
      'Gesture %: grip, pinch, palmCup, opposition 0..100, fingerSpread -35..100. Wrist °: wristFlex, wristDeviation, wristTurn. Thumb °: thumbBase, thumbSpread, thumbRoll, thumbMcp, thumbIp. Fingers (index/middle/ring/pinky) °: Base, Mcp, Pip, Dip, Spread, Roll (e.g. indexPip). --kind shape edits hand shape/nail controls instead.',
    input: z.object({
      preset: z.string().optional(),
      values: z.record(z.string(), z.number()).optional(),
      side,
      kind: z.enum(['pose', 'shape']).default('pose'),
    }),
    output: z.object({side: z.string(), values: z.any()}),
    positional: ['preset'],
    assignments: 'values',
    examples: [
      {cli: '--session hero hands.set fist --side right'},
      {cli: '--session hero hands.set grip=40 fingerSpread=20'},
    ],
    engine: true,
  }),
  command({
    name: 'feet.set',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    summary:
      'Foot pose: preset (splayed, toesUp, curled, tiptoe, pointed, ballet) and/or controls (toeCurl, toeFan, ankleFlex, ballFlex, ...).',
    input: z.object({
      preset: z.string().optional(),
      values: z.record(z.string(), z.number()).optional(),
      side,
      kind: z.enum(['pose', 'shape']).default('pose'),
    }),
    output: z.object({side: z.string(), values: z.any()}),
    positional: ['preset'],
    assignments: 'values',
    examples: [{cli: '--session hero feet.set tiptoe'}],
    engine: true,
  }),
  command({
    name: 'animation.play',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    journal: false,
    summary: 'Show an animation clip at a given time (paused by default) so renders capture that frame.',
    description:
      'Clips come from catalog.list clips (Idle is installed by setup). Playback is view state, not saved in the project; use animation.stop to return to the authored pose.',
    input: z.object({
      clip: z.string().default('Idle'),
      time: z.number().min(0).default(0).describe('Seconds'),
      play: z.boolean().default(false),
    }),
    output: z.object({clip: z.string(), time: z.number(), playing: z.boolean()}),
    positional: ['clip'],
    examples: [{cli: '--session hero animation.play Idle --time 1.5'}],
    engine: true,
    // Playback is view state, so no journal step announces it.
    async run(env, input) {
      const result = await env.engine(input)
      const {clip: id, time, playing} = result
      env.session.emit('playback.changed', {clip: {id, time, playing}})
      return result
    },
  }),
  command({
    name: 'animation.stop',
    group: 'pose',
    scope: 'session',
    readOnly: false,
    journal: false,
    summary: 'Stop clip playback and return to the authored pose.',
    input: z.object({}),
    output: z.object({stopped: z.boolean()}),
    examples: [{cli: '--session hero animation.stop'}],
    engine: true,
    async run(env, input) {
      const result = await env.engine(input)
      env.session.emit('playback.changed', {clip: null})
      return result
    },
  }),
]
