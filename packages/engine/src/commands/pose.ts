import {writeJoint} from '../app/joint-edit.ts'
import {epicPoseControls} from '../app/models.ts'
import {digitControls, digitPresets, fingers, toes} from '../extremities/controls.ts'
import {nailPaint} from '../extremities/nail-controls.ts'
import {clips} from '../motion/clip.ts'
import type {CommandInputDecoded} from '@exhuman/contracts'
import type {EngineApi} from '../host/page-api.ts'
import type {EditorState, Vec3} from '../types/state.ts'
import {character, checkRange, findControl, round} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

type Area = 'Hands' | 'Feet'
interface DigitPresetSpec {
  area: string
  label?: string
  values: Record<string, number>
}
const presetsOf = (area: Area): [id: string, preset: DigitPresetSpec][] =>
  Object.entries(digitPresets as Record<string, DigitPresetSpec>).filter(([, preset]) => preset.area === area)
export const clipLengths: Readonly<Record<string, {length?: number}>> = clips

const scaled = ([x, y, z]: readonly [number, number, number], by: number): Vec3 => [x * by, y * by, z * by]
const fourDecimals = (v: number): number => round(v, 4)

/** The value of a digit control: the side's own value, or the one both sides share. */
function digitValue({digits}: EditorState, side: 'left' | 'right', id: string): number {
  const shared = digits[id]
  const own = digits[side]?.[id]
  return typeof own === 'number' ? own : typeof shared === 'number' ? shared : 0
}

/** A full coat that still shows the plate's own shading. */
const coat = 92

/** The nail controls of a polish: one color for the whole hand or foot, five for a nail each, or "none". */
function polishValues(area: Area, polish: string): Record<string, number> {
  const plate = area === 'Hands' ? 'fingerPlate' : 'toePlate',
    ids = area === 'Hands' ? fingers : toes
  const colors = polish === 'none' ? [] : polish.split(','),
    [first, ...rest] = colors
  const channel = (at: number) => (first && !rest.length ? parseInt(first.slice(at, at + 2), 16) : 0)
  return {
    ...(first ? {[plate + 's']: 100} : {}),
    [plate + 'Tint']: first ? coat : 0,
    [plate + 'Red']: channel(1),
    [plate + 'Green']: channel(3),
    [plate + 'Blue']: channel(5),
    ...Object.fromEntries(
      ids.map((id, i) => {
        const own = rest.length ? colors[i] : undefined
        return [id + 'NailPaint', own ? nailPaint(own) : 0]
      }),
    ),
  }
}

async function setDigits(h: EngineApi, area: Area, input: CommandInputDecoded<'hands.set' | 'feet.set'>, kind: string) {
  const {ctx} = h
  const controls = digitControls.filter(c => c.area === area && c.kind === kind)
  let values: Record<string, number> = {...input.values}
  if (input.preset) {
    const preset = presetsOf(area).find(([id]) => id === input.preset)?.[1]
    if (!preset)
      throw Error(
        'Unknown ' +
          area.toLowerCase() +
          ' preset "' +
          input.preset +
          '". Valid: ' +
          presetsOf(area)
            .map(([id]) => id)
            .join(', '),
      )
    values = {...Object.fromEntries(controls.map(c => [c.id, 0])), ...preset.values, ...values}
  }
  const entries = Object.entries(values).map(
    ([k, v]) => [findControl(controls, k, area.toLowerCase() + ' control'), v] as const,
  )
  for (const [c, v] of entries) checkRange(c.label + ' (' + c.id + ')', v, c, c.unit ? ' ' + c.unit : '')
  if (input.polish)
    for (const [id, v] of Object.entries(polishValues(area, input.polish))) {
      const control = digitControls.find(c => c.id === id)
      if (control) entries.push([control, v])
    }
  if (!entries.length) throw Error('Give a --preset, --polish or key=value controls (see describe).')
  const {side} = input
  await h.edit(
    s => {
      const d = s.digits
      for (const [{id}, v] of entries) {
        if (side !== 'both') (d[side] ??= {})[id] = v
        else {
          delete d.left?.[id]
          delete d.right?.[id]
          if (v === 0) delete d[id]
          else d[id] = v
        }
      }
    },
    {panel: true},
  )
  return {
    side,
    ...(input.polish ? {polish: input.polish} : {}),
    values: Object.fromEntries(
      entries
        .filter(([c]) => c.kind !== 'paint')
        .map(([{id}]) => [id, digitValue(ctx.s, side === 'right' ? 'right' : 'left', id)]),
    ),
  }
}

const jointLabels = epicPoseControls as [id: string, label: string][]

export const poseHandlers = {
  'pose.params': async h => {
    const {ctx} = h
    const s = ctx.s
    const common = new Map(jointLabels)
    const ids = new Set([...common.keys(), ...Object.keys(s.angles), ...Object.keys(s.translations)])
    const digits = (area: Area) => ({
      controls: digitControls
        .filter(c => c.area === area && c.kind === 'pose')
        .map(c => ({
          key: c.id,
          label: c.label,
          group: c.group,
          unit: c.unit,
          min: c.min,
          max: c.max,
          step: c.step,
          left: digitValue(s, 'left', c.id),
          right: digitValue(s, 'right', c.id),
        })),
      presets: presetsOf(area).map(([id, p]) => ({id, label: p.label ?? id, values: p.values})),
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
        rotation: ((s.angles[id] as Vec3 | undefined) ?? [0, 0, 0]).map(fourDecimals),
        translation: scaled((s.translations[id] as Vec3 | undefined) ?? [0, 0, 0], 100).map(fourDecimals),
      })),
      hands: digits('Hands'),
      feet: digits('Feet'),
      clip:
        motion.active && !motion.dynamic
          ? {
              id: motion.id,
              time: fourDecimals(motion.time),
              seconds: clipLengths[motion.id]?.length ?? null,
              playing: motion.playing,
            }
          : null,
    }
  },

  'pose.set': async (h, input) => {
    const {ctx} = h
    const wanted = input.pose
    if (wanted) {
      const poses: Record<string, string> = ctx.body.poses
      const id =
        Object.keys(poses).find(k => k === wanted) ??
        Object.keys(poses).find(
          k => k.toLowerCase() === wanted.toLowerCase() || String(poses[k]).toLowerCase() === wanted.toLowerCase(),
        )
      if (!id) throw Error('Unknown pose "' + wanted + '". Valid: ' + Object.keys(poses).join(', '))
      await h.guard(() => ctx.setPose(id))
    }
    if (input.amount != null || input.correctives != null) {
      await h.edit(s => {
        if (input.amount != null) s.amount = input.amount
        if (input.correctives != null) s.correctives = input.correctives
      })
    }
    return {pose: ctx.s.pose, amount: ctx.s.amount, correctives: ctx.s.correctives}
  },

  'pose.joint': async (h, input) => {
    const {ctx} = h
    const {body, model} = character(h)
    const names = new Set<string>([...(body.jointNames ?? []), ...jointLabels.map(([id]) => id)])
    if (!names.has(input.joint))
      throw Error('Unknown joint "' + input.joint + '". Common: ' + jointLabels.map(([id]) => id).join(', '))
    if (!input.rotation && !input.translation) throw Error('Give --rotation and/or --translation.')
    await h.edit(s => {
      const pose = {body, model, s: ctx.s}
      if (input.rotation) writeJoint(pose, s, input.joint, 'angles', [...input.rotation], input.mirror)
      if (input.translation)
        writeJoint(pose, s, input.joint, 'translations', scaled(input.translation, 0.01), input.mirror)
    })
    return {
      joint: input.joint,
      rotation: ctx.s.angles[input.joint] ?? [0, 0, 0],
      translation: scaled(ctx.s.translations[input.joint] ?? [0, 0, 0], 100),
    }
  },

  'pose.clear': async h => {
    await h.edit(
      s => {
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

  'hands.set': (h, input) => setDigits(h, 'Hands', input, input.kind),

  'feet.set': (h, input) => setDigits(h, 'Feet', input, input.kind),

  'animation.play': async (h, input) => {
    const {ctx} = h
    if (!Object.hasOwn(clips, input.clip) && !ctx.motion.hasClip(input.clip))
      throw Error('Unknown clip "' + input.clip + '". Valid: ' + Object.keys(clips).join(', '))
    await h.guard(() => ctx.motion.start(input.clip, input.play ? 1 : 0, input.time))
    if (!input.play) ctx.motion.pause()
    return {clip: ctx.motion.id, time: ctx.motion.time, playing: ctx.motion.playing}
  },

  'animation.stop': async h => {
    h.ctx.motion.stop()
    await h.idle()
    return {stopped: true}
  },
} satisfies CommandHandlers
