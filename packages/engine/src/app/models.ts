import type {EditorState, Look} from '../types/state.ts'
import type {EngineRoot, EpicEngine, MomentumEngine, MomentumSolveOptions} from '../types/engine.ts'
import type {BodyFrame} from '../types/frame.ts'
import type {CalculateExtra} from '../types/app.ts'
import {faceSettings} from '../head/catalog.ts'
export {faceSettings}
import {activeDetail} from '../epic/breasts.ts'
import {loadEpic} from '../epic/index.ts'
import {defaultRanges} from '../epic/ranges.ts'
import {studioLook} from '../studio/fabric.ts'

import {names, presetsFor, defaultPresetFor} from './studio-presets.ts'
export {names, order, presetsFor, defaultPresetFor, engines} from './studio-presets.ts'
export function lookFor(key: string, engine: string): Look {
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
    shade: engine === 'momentum' ? 'clay' : 'studio',
    outer: 'none',
    bottom: 'none',
    head: 'none',
    outerFit: 0,
    bottomFit: 0,
    bottomLength: 0,
    scarfColor: '#98766e',
  } as Look
}
export function project(key: string, engine = 'epic'): EditorState {
  // 'neutral' is the unmodified solver state for resets and imported meshes.
  if (key !== 'neutral' && !presetsFor(engine).includes(key)) key = defaultPresetFor(engine) ?? 'neutral'
  return {
    version: 3,
    engine,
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
    look: lookFor(key, engine),
  } as EditorState
}

const cache: Record<string, Promise<EngineRoot>> = {}
export function getEngine(key: string, onProgress?: (fraction: number) => unknown): Promise<EngineRoot> {
  if (!cache[key])
    cache[key] = Promise.resolve()
      .then(async () => {
        if (key === 'epic') {
          const b = await loadEpic({native: false, onProgress: f => onProgress?.(f * 0.59)})
          if (typeof window !== 'undefined') {
            await Promise.all([
              b.enableReference(),
              !location.pathname.endsWith('/lab.html') &&
                b.enableHead({onProgress: f => onProgress?.(0.59 + f * 0.39)}),
            ])
          }
          onProgress?.(1)
          return b
        }
        const {loadBody, controls, defaults, presets, poses} = await import('../body/index.ts')
        const data = await loadBody({onProgress})
        return {
          ...data,
          engine: 'momentum',
          controls: controls.map(c => ({
            ...c,
            metric: c.id === 'height',
            group: c.group === 'Body' ? 'Global' : c.group,
          })),
          defaults,
          presets,
          poses,
          triangles: data.indices,
        } as unknown as MomentumEngine
      })
      .catch(e => {
        delete cache[key]
        throw e
      })
  return cache[key]
}

// Both solvers normally put the lowest vertex on the floor. Lifting both
// feet would therefore pull the pelvis down by the height of the lift.
// Keep the starting ground correction relative to the fitted root. Still
// allow the floor to push up, and preserve explicit root translations.
export function calculate(body: EngineRoot, s: EditorState, extra: CalculateExtra = {}): BodyFrame {
  const m: BodyFrame & {localTRS?: Float64Array | null} = evaluate(body, s, extra)
  if (s.poseGround != null && !s.keepRootHeight && Object.keys(s.angles).length) {
    const offset = s.poseGround + (s.translations[s.engine === 'epic' ? 'root' : 'body_world']?.[1] ?? 0)
    const lift = m.restJoints[1] + offset - m.joints[1]
    if (lift > 1e-7) {
      for (const a of [m.positions, m.joints]) for (let i = 1; i < a.length; i += 3) a[i] += lift
      if (m.localTRS) m.localTRS[1] += lift
    }
  }
  return m
}

function evaluate(body: EngineRoot, s: EditorState, extra: CalculateExtra): BodyFrame {
  // Only the survey's Studio pose was calibrated with the optional
  // contact relaxation. The rest pose, the A-pose and the other poses retain
  // their original skeleton-reproducible surfaces.
  if (s.engine === 'epic')
    return (body as EpicEngine).evaluate(s.targets, s.pose, {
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
  const values = {...(body as MomentumEngine).defaults, ...s.targets}
  const poseDeltas = new Float32Array(130)
  for (const [key, v] of Object.entries(s.angles))
    if (+key >= 0 && +key < 130) poseDeltas[+key] = (Number(v) * Math.PI) / 180
  const m = (body as MomentumEngine).evaluate(values, s.pose, {
    correctives: s.correctives,
    poseDeltas,
    angles: s.angles,
    translations: s.translations,
    posePreview: extra.posePreview as MomentumSolveOptions['posePreview'],
  })
  return {...m, values, stature: values.height}
}

// Sitting is still used by saved projects and the seated motion clip.
export const poseChoices = (poses: Record<string, string>) => Object.entries(poses).filter(([id]) => id !== 'sitting')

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
export const momentumPoseControls = [
  [7, 'Spine twist'],
  [9, 'Spine lean'],
  [11, 'Spine bend'],
  [34, 'Right shoulder'],
  [35, 'Right upper arm'],
  [36, 'Right elbow'],
  [44, 'Left shoulder'],
  [45, 'Left upper arm'],
  [46, 'Left elbow'],
  [51, 'Right thigh'],
  [52, 'Right hip'],
  [53, 'Right knee'],
  [55, 'Right ankle'],
  [58, 'Right toe'],
  [60, 'Left thigh'],
  [61, 'Left hip'],
  [62, 'Left knee'],
  [64, 'Left ankle'],
  [67, 'Left toe'],
]
export function poseLabels(engine: string) {
  return engine === 'epic' ? epicPoseControls : momentumPoseControls
}
