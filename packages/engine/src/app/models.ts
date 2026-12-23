import type {EditorState, Look} from '../types/state.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {CalculateExtra} from '../types/app.ts'
import {faceSettings} from '../head/catalog.ts'
export {faceSettings}
import {activeDetail} from '../epic/breasts.ts'
import {loadEpic} from '../epic/index.ts'
import {defaultRanges} from '../epic/ranges.ts'
import {studioLook} from '../studio/fabric.ts'

import {names, order} from './studio-presets.ts'
export {names, order} from './studio-presets.ts'
export function lookFor(key: string): Look {
  const petite = key === 'asian'
  const [skin, top, shorts, hairColor] = petite
    ? ['#e7bbaa', '#262527', '#232327', '#201c1b']
    : ['#c89173', '#656477', '#393749', '#4f392c']
  return {
    ...studioLook,
    skin,
    top,
    shorts,
    hairColor,
    shade: 'studio',
    outer: 'none',
    bottom: 'none',
    head: 'none',
    outerFit: 0,
    bottomFit: 0,
    bottomLength: 0,
    scarfColor: '#98766e',
  } as Look
}
export function project(key: string): EditorState {
  // 'neutral' is the unmodified solver state for resets and imported meshes.
  if (key !== 'neutral' && !order.includes(key)) key = order[0] ?? 'neutral'
  return {
    version: 3,
    engine: 'epic',
    preset: key,
    name: names[key] ? names[key] + ' 01' : 'Untitled',
    targets: {},
    prior: null,
    detail: {},
    layers: [],
    parametric: false,
    bodyDelta: 1,
    pose: 'relaxed',
    amount: 100,
    correctives: true,
    angles: {},
    translations: {},
    poseOffsets: null,
    reference: true,
    ranges: {...defaultRanges},
    custom: false,
    clean: false,
    head: faceSettings(),
    digits: {left: {}, right: {}},
    solved: null,
    sourceRaw: null,
    attachments: {},
    material: {},
    blend: {amount: 0, region: 'Whole'},
    look: lookFor(key),
  }
}

let engine: Promise<EpicEngine> | undefined
/** The character engine: loaded once and shared; a failed load is tried again by the next call. */
export function getEngine(onProgress?: (fraction: number) => unknown): Promise<EpicEngine> {
  engine ??= (async () => {
    const b = await loadEpic({native: false, onProgress: f => onProgress?.(f * 0.59)})
    if (typeof window !== 'undefined') {
      await Promise.all([
        b.enableReference(),
        !location.pathname.endsWith('/lab.html') && b.enableHead({onProgress: f => onProgress?.(0.59 + f * 0.39)}),
      ])
    }
    onProgress?.(1)
    return b
  })().catch(e => {
    engine = undefined
    throw e
  })
  return engine
}

// The solver normally puts the lowest vertex on the floor. Lifting both
// feet would therefore pull the pelvis down by the height of the lift.
// Keep the starting ground correction relative to the fitted root. Still
// allow the floor to push up, and preserve explicit root translations.
export function calculate(body: EpicEngine, s: EditorState, extra: CalculateExtra = {}): EpicFrame {
  const m = evaluate(body, s, extra)
  if (s.poseGround != null && !s.keepRootHeight && Object.keys(s.angles).length) {
    const offset = s.poseGround + (s.translations.root?.[1] ?? 0)
    const lift = m.restJoints[1] + offset - m.joints[1]
    if (lift > 1e-7) {
      for (const a of [m.positions, m.joints]) for (let i = 1; i < a.length; i += 3) a[i] += lift
      if (m.localTRS) m.localTRS[1] += lift
    }
  }
  return m
}

function evaluate(body: EpicEngine, s: EditorState, extra: CalculateExtra): EpicFrame {
  // Only the survey's Studio pose was calibrated with the optional
  // contact relaxation. The rest pose, the A-pose and the other poses retain
  // their original skeleton-reproducible surfaces.
  return body.evaluate(s.targets, s.pose, {
    surfaceRelief: s.pose === 'study' && s.custom && s.detail?.survey ? true : undefined,
    reference: s.reference,
    creatorFit: s.ranges?.creatorFit === true,
    source: s.preset,
    blend: s.blend,
    detail: activeDetail(s),
    prior: s.prior,
    clean: s.custom !== false && s.clean,
    bodyDelta: s.bodyDelta ?? 1,
    sourceRaw: s.sourceRaw,
    solved: s.solved,
    digits: s.digits,
    head: s.head,
    ...extra,
    ground: !(s.poseOffsets && s.keepRootHeight === true),
    correctives: s.correctives,
    amount: s.amount / 100,
    poseOffsets: s.poseOffsets,
    translations: s.translations,
    angles: Object.keys(s.angles).length ? s.angles : undefined,
  })
}

// Sitting is still used by saved projects and the seated motion clip.
export {poseChoices} from '../posing/names.ts'

export const epicPoseControls = [
  ['head', 'Head'],
  ['neck_01', 'Neck'],
  ['spine_04', 'Chest'],
  ['spine_02', 'Spine'],
  ['pelvis', 'Pelvis'],
  ...['_l', '_r'].flatMap((s, k) =>
    [
      ['clavicle', 'Collar'],
      ['upperarm', 'Shoulder'],
      ['lowerarm', 'Elbow'],
      ['hand', 'Wrist'],
      ['thigh', 'Hip'],
      ['calf', 'Knee'],
      ['foot', 'Ankle'],
      ['ball', 'Toes'],
    ].map(([key, label]) => [key + s, (k ? 'Right ' : 'Left ') + label.toLowerCase()]),
  ),
]
