// Pose, joints, hands/feet (digits) and animation clips.
import {z} from 'zod'
import {command} from '../spec.ts'

const side = z.enum(['both', 'left', 'right']).default('both')

const digitsPage = async (h: any, input: any) => {
  await h.idle()
  const {ctx, modules: m, findControl} = h
  const area = input.area
  const subset = m.digitControls.filter((c: any) => c.area === area && c.kind === input.kind)
  let values: Record<string, number> = {...input.values}
  if (input.preset) {
    const p = m.digitPresets[input.preset]
    if (!p || p.area !== area)
      throw Error(
        'Unknown ' +
          area.toLowerCase() +
          ' preset "' +
          input.preset +
          '". Valid: ' +
          Object.entries(m.digitPresets)
            .filter(([, v]: any) => v.area === area)
            .map(([k]) => k)
            .join(', '),
      )
    values = {...Object.fromEntries(subset.map((c: any) => [c.id, 0])), ...p.values, ...values}
  }
  const entries = Object.entries(values).map(
    ([k, v]) => [findControl(subset, k, area.toLowerCase() + ' control'), v] as [any, number],
  )
  for (const [c, v] of entries)
    if (v < c.min || v > c.max)
      throw Error(
        c.label + ' (' + c.id + ') must be within ' + c.min + '–' + c.max + (c.unit ? ' ' + c.unit : '') + '.',
      )
  if (!entries.length) throw Error('Give a --preset or key=value controls (see describe).')
  await h.edit(
    (s: any) => {
      const d = s.digits
      for (const [c, v] of entries) {
        if (input.side === 'both') {
          delete d.left?.[c.id]
          delete d.right?.[c.id]
          if (v === 0) delete d[c.id]
          else d[c.id] = v
        } else (d[input.side] ??= {})[c.id] = v
      }
    },
    {panel: true},
  )
  const read = (sd: string, id: string) => ctx.s.digits[sd]?.[id] ?? ctx.s.digits[id] ?? 0
  return {
    side: input.side,
    values: Object.fromEntries(
      entries.map(([c]) => [c.id, input.side === 'both' ? read('left', c.id) : read(input.side, c.id)]),
    ),
  }
}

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
    page: async (h: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const s = ctx.s
      const round = (v: number) => Math.round(v * 1e4) / 1e4
      const common = new Map<string, string>(m.epicPoseControls)
      const ids = new Set([...common.keys(), ...Object.keys(s.angles), ...Object.keys(s.translations)])
      const digits = (area: string) => ({
        controls: m.digitControls
          .filter((c: any) => c.area === area && c.kind === 'pose')
          .map((c: any) => ({
            key: c.id,
            label: c.label,
            group: c.group,
            unit: c.unit,
            min: c.min,
            max: c.max,
            step: c.step,
            left: s.digits.left?.[c.id] ?? s.digits[c.id] ?? 0,
            right: s.digits.right?.[c.id] ?? s.digits[c.id] ?? 0,
          })),
        presets: Object.entries(m.digitPresets)
          .filter(([, p]: any) => p.area === area)
          .map(([id, p]: any) => ({id, label: p.label ?? id, values: p.values})),
      })
      const {motion} = ctx
      return {
        pose: s.pose,
        amount: s.amount,
        correctives: s.correctives,
        offsets: !!s.poseOffsets,
        joints: [...ids].map(id => ({
          id,
          label: common.get(id) ?? id,
          side: id.endsWith('_l') ? 'left' : id.endsWith('_r') ? 'right' : null,
          common: common.has(id),
          rotation: (s.angles[id] ?? [0, 0, 0]).map(round),
          translation: (s.translations[id] ?? [0, 0, 0]).map((v: number) => round(v * 100)),
        })),
        hands: digits('Hands'),
        feet: digits('Feet'),
        clip:
          motion?.active && !motion.dynamic
            ? {
                id: motion.id,
                time: round(motion.time),
                seconds: m.clips[motion.id]?.length ?? null,
                playing: !!motion.playing,
              }
            : null,
      }
    },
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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx} = h
      if (input.pose) {
        const poses = ctx.body.poses
        const id =
          Object.keys(poses).find(k => k === input.pose) ??
          Object.keys(poses).find(
            k =>
              k.toLowerCase() === input.pose.toLowerCase() ||
              String(poses[k]).toLowerCase() === input.pose.toLowerCase(),
          )
        if (!id) throw Error('Unknown pose "' + input.pose + '". Valid: ' + Object.keys(poses).join(', '))
        await h.guard(() => ctx.setPose(id))
      }
      if (input.amount != null || input.correctives != null) {
        await h.edit((s: any) => {
          if (input.amount != null) s.amount = input.amount
          if (input.correctives != null) s.correctives = input.correctives
        })
      }
      return {pose: ctx.s.pose, amount: ctx.s.amount, correctives: ctx.s.correctives}
    },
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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const names = new Set([...(ctx.body.jointNames ?? []), ...m.epicPoseControls.map((c: any) => c[0])])
      if (!names.has(input.joint))
        throw Error(
          'Unknown joint "' + input.joint + '". Common: ' + m.epicPoseControls.map((c: any) => c[0]).join(', '),
        )
      if (!input.rotation && !input.translation) throw Error('Give --rotation and/or --translation.')
      await h.edit((s: any) => {
        if (input.rotation) m.writeJoint(ctx, s, input.joint, 'angles', input.rotation.slice(), input.mirror)
        if (input.translation)
          m.writeJoint(
            ctx,
            s,
            input.joint,
            'translations',
            input.translation.map((v: number) => v / 100),
            input.mirror,
          )
      })
      return {
        joint: input.joint,
        rotation: ctx.s.angles[input.joint] ?? [0, 0, 0],
        translation: (ctx.s.translations[input.joint] ?? [0, 0, 0]).map((v: number) => v * 100),
      }
    },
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
    page: async (h: any) => {
      await h.edit(
        (s: any) => {
          s.angles = {}
          s.translations = {}
          s.poseOffsets = null
          delete s.poseGround
          delete s.keepRootHeight
        },
        {panel: true},
      )
      return {cleared: true}
    },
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
    page: async (h: any, input: any) => {
      const run = (0, eval)('(' + input.__digits + ')')
      return run(h, {...input, area: 'Hands'})
    },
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
    page: async (h: any, input: any) => {
      const run = (0, eval)('(' + input.__digits + ')')
      return run(h, {...input, area: 'Feet'})
    },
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
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      if (!Object.hasOwn(m.clips, input.clip) && !ctx.motion.hasClip?.(input.clip))
        throw Error('Unknown clip "' + input.clip + '". Valid: ' + Object.keys(m.clips).join(', '))
      await h.guard(() => ctx.motion.start(input.clip, input.play ? 1 : 0, input.time))
      if (!input.play) ctx.motion.pause?.()
      return {clip: ctx.motion.id ?? input.clip, time: ctx.motion.time, playing: !!ctx.motion.playing}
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
    page: async (h: any) => {
      await h.idle()
      h.ctx.motion.stop()
      await h.idle()
      return {stopped: true}
    },
  }),
]

// hands.set / feet.set share one in-page implementation, passed along with the input.
for (const def of poseCommands) {
  if (def.name === 'hands.set' || def.name === 'feet.set') {
    const page = def.page!
    def.run = async (env: any, input: any) =>
      env.page(page as any, {...(input as object), __digits: digitsPage.toString()}) as any
  }
}

// Playback is view state, so no journal step announces it.
for (const def of poseCommands) {
  if (def.name === 'animation.play' || def.name === 'animation.stop') {
    const page = def.page!
    def.run = async (env: any, input: any) => {
      const result: any = await env.page(page as any, input)
      const clip = def.name === 'animation.play' ? {id: result.clip, time: result.time, playing: result.playing} : null
      env.session.emit('playback.changed', {clip})
      return result
    }
  }
}
