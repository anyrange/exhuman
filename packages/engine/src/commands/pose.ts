import {writeJoint} from '../app/joint-edit.ts'
import {epicPoseControls} from '../app/models.ts'
import {digitControls, digitPresets, fingers, toes} from '../extremities/controls.ts'
import {nailPaint} from '../extremities/nail-controls.ts'
import {InvalidInput, type ClipKey, type ClipRecipe, type CommandInputDecoded} from '@exhuman/contracts'
import {expressionPresets} from '../head/catalog.ts'
import {motionBudget, readMotion} from '../motion/external.ts'
import {animateIdentity} from '../motion/frame.ts'
import {clipEntries, knownEntry, openClip} from '../motion/library.ts'
import {madeClip} from '../motion/made.ts'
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

/** What each key refers to, by its exact name. The first unknown name fails with where it is. */
function checkKeys(h: EngineApi, keys: readonly ClipKey[]): ClipKey[] {
  const {body} = character(h),
    {head} = character(h)
  const poses = Object.keys(body.poses).filter(id => id !== 'sitting')
  const joints = new Set<string>(body.jointNames)
  const hands = digitControls.filter(({area, kind}) => area === 'Hands' && kind === 'pose')
  return keys.map((key, i) => {
    const at = 'keys[' + i + ']'
    const fail = (text: string): never => {
      throw Error(at + text)
    }
    if (i === 0 ? key.time !== 0 : key.time <= keys[i - 1]!.time + 0.03)
      fail(i ? '.time must be at least 0.04 s after the key before it.' : '.time must be 0.')
    if (key.pose !== undefined && !poses.includes(key.pose))
      fail('.pose: unknown pose "' + key.pose + '". Valid: ' + poses.join(', '))
    for (const id of Object.keys(key.joints ?? {}))
      if (!joints.has(id))
        fail('.joints: unknown joint "' + id + '". Common: ' + jointLabels.map(([id]) => id).join(', '))
    const checkHand = (hand: string | Readonly<Record<string, number>>) => {
      if (typeof hand === 'string') {
        const valid = presetsOf('Hands').map(([id]) => id)
        if (!valid.includes(hand)) fail('.hands: unknown preset "' + hand + '". Valid: ' + valid.join(', '))
        return hand
      }
      return Object.fromEntries(
        Object.entries(hand).map(([id, value]) => {
          const control = findControl(hands, id, 'hand control')
          checkRange(at + ' ' + control.id, value, control)
          return [control.id, value]
        }),
      )
    }
    const {expression} = key
    if (typeof expression === 'string' && !Object.hasOwn(expressionPresets, expression))
      fail('.expression: unknown preset "' + expression + '". Valid: ' + Object.keys(expressionPresets).join(', '))
    return {
      ...key,
      ...(key.hands
        ? {hands: Object.fromEntries(Object.entries(key.hands).map(([side, hand]) => [side, checkHand(hand)]))}
        : {}),
      ...(expression && typeof expression === 'object'
        ? {
            expression: Object.fromEntries(
              Object.entries(expression).map(([id, value]) => {
                const control = findControl(head.expressions, id, 'expression channel')
                checkRange(at + ' ' + control.id, value, control)
                return [control.id, value]
              }),
            ),
          }
        : {}),
    }
  })
}

/** How long a clip is, and how many of its keys count: a last key that only closes a loop does not. */
function clipLength(keys: readonly ClipKey[], loop: boolean, wanted?: number): {seconds: number; last: number} {
  const end = keys.at(-1)!,
    contents = (key: ClipKey) => JSON.stringify({...key, time: undefined})
  const closes = loop && keys.length > 2 && (contents(end) === '{}' || contents(end) === contents(keys[0]!))
  const last = keys.length - (closes ? 1 : 0)
  const seconds = wanted ?? (loop && !closes ? end.time + end.time / (keys.length - 1) : end.time)
  if (seconds < end.time || (loop && !closes && seconds <= end.time))
    throw Error(
      'seconds (' + seconds + ') must be ' + (loop ? 'after' : 'at or after') + ' the last key (' + end.time + ' s).',
    )
  return {seconds: round(seconds, 3), last}
}

/** A project cannot name a clip like a built-in one. */
function ownName(name: string) {
  if (clipEntries(undefined).some(({id}) => id.toLowerCase() === name.toLowerCase()))
    throw Error('"' + name + '" is a built-in clip. Choose another name.')
}

function dropClip(s: EditorState, kind: 'animations' | 'motions', name: string) {
  const own = s[kind]
  if (!own || !Object.hasOwn(own, name)) return
  delete own[name]
  if (!Object.keys(own).length) delete s[kind]
}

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
              seconds: clipEntries(s).find(({id}) => id === motion.id)?.seconds ?? null,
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
    const {id} = knownEntry(ctx.s, input.clip)
    await h.guard(() => ctx.motion.start(id, input.play ? 1 : 0, input.time))
    if (!input.play) ctx.motion.pause()
    return {clip: ctx.motion.id, time: ctx.motion.time, playing: ctx.motion.playing}
  },

  'animation.make': async (h, input) => {
    const {ctx} = h
    const {body, model} = character(h)
    const {name, loop, life} = input
    ownName(name)
    const keys = checkKeys(h, input.keys)
    const {seconds, last} = clipLength(keys, loop, input.seconds)
    const recipe: ClipRecipe = {keys: keys.slice(0, last), loop, seconds, ...(life ? {} : {life})}
    const speed = loop
      ? madeClip(name, recipe, ctx.s, body)
          .bind(body, model.rest)
          .travel.map(metres => round(metres / seconds, 3))
      : []
    if (ctx.motion.active) ctx.motion.stop()
    await h.edit(s => {
      s.animations = {...s.animations, [name]: recipe}
      dropClip(s, 'motions', name)
    })
    return {
      name,
      seconds,
      loop,
      keys: recipe.keys.length,
      ...(speed.some(v => Math.abs(v) > 0.02) ? {speed} : {}),
    }
  },

  'animation.import': async (h, input) => {
    const {ctx} = h
    character(h)
    const {file, take, from, to, inPlace, loop} = input
    // The daemon has read the file: the page gets its bytes beside the input.
    const {base64} = input as typeof input & {base64: string}
    const base = file.replace(/^.*[\\/]/, '')
    const name =
      input.name ??
      base
        .replace(/\.[^.]+$/, '')
        .replace(/[^\w-]+/g, '-')
        .replace(/^[^A-Za-z]+|-+$/g, '')
        .slice(0, 40)
    if (!name) throw Error('Give the clip a name: animation.import ' + base + ' dance.')
    ownName(name)
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
    const read = await readMotion(bytes.buffer, base, {take, from, to, inPlace}).catch((error: unknown) => {
      throw new InvalidInput({
        reason:
          'Cannot take a clip from ' + base + ': ' + (error instanceof Error ? error.message : String(error)) + '.',
        hint: 'Give a .glb or .fbx with a MetaHuman, Mixamo or SOMA skeleton and everything inside.',
      })
    })
    const clip = loop ? {...read, loop} : read
    if (JSON.stringify({...ctx.s.motions, [name]: clip}).length > motionBudget)
      throw Error(
        'The imported clips of this project get too long. Remove one with animation.remove, or take less of this.',
      )
    if (ctx.motion.active) ctx.motion.stop()
    await h.edit(s => {
      s.motions = {...s.motions, [name]: clip}
      dropClip(s, 'animations', name)
    })
    return {
      name,
      seconds: round(clip.seconds, 3),
      joints: clip.joints.length,
      feet: clip.standing ? 'planted' : 'copied',
    }
  },

  'pose.from-clip': async (h, input) => {
    const {ctx} = h
    const {model} = character(h)
    const {id, seconds} = knownEntry(ctx.s, input.clip)
    if (input.time > seconds + 0.001) throw Error('"' + id + '" is ' + round(seconds, 3) + ' s long.')
    const {root} = ctx.runtime
    const clip = await openClip(ctx.s, id, root)
    if (!clip.body) throw Error('"' + id + '" moves only the face.')
    if (ctx.motion.active) ctx.motion.stop()
    const actor = animateIdentity(root, model, ctx.s, clip, {faceTrack: false})
    actor.pose(input.time, true)
    await h.edit(s => actor.apply(s), {panel: true})
    return {clip: id, time: input.time, joints: Object.keys(ctx.s.angles).length}
  },

  'animation.remove': async (h, {name}) => {
    const {ctx} = h
    const own = {...ctx.s.animations, ...ctx.s.motions}
    if (!Object.hasOwn(own, name))
      throw Error('This project has no clip "' + name + '". It has: ' + (Object.keys(own).join(', ') || 'none') + '.')
    if (ctx.motion.active) ctx.motion.stop()
    await h.edit(s => {
      dropClip(s, 'animations', name)
      dropClip(s, 'motions', name)
    })
    return {removed: name}
  },

  'animation.stop': async h => {
    h.ctx.motion.stop()
    await h.idle()
    return {stopped: true}
  },
} satisfies CommandHandlers
