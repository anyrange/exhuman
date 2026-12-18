import {displacement, poseTorso, shapeTorso} from './torso.ts'
import {updateHelpers} from './bind.ts'
import {fitSections} from '../survey/sections.ts'
import {applySurveyCorrection} from '../survey/correct.ts'
import {createExtremities} from '../extremities/index.ts'
import {controlsFor} from '../extremities/controls.ts'
import {createRanges, bodyGroups} from './ranges.ts'
import {identityMixer} from './blend.ts'
import {readEpic} from './archive.ts'
import {shinGain} from './shin.ts'
import {createSculptor} from './sculpt.ts'
import {createShape} from './shape.ts'
import {createPoser, loadPoseSkin, createBindCleanup} from '../posing/index.ts'
import {normals} from '../math/mesh.ts'
import type {BodyTargets, EpicEngine, HeadRuntime, NativeBody, PoseId, ProgressCallback} from '../types/engine.ts'
import type {RestShape} from '../types/frame.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {EpicEvaluateOptions, LoadEpicOptions, SculptedRest} from '../types/B01.ts'

import {asianPreset} from '../survey/asian.ts'
export const presets = Object.freeze({asian: asianPreset})
export {referenceAngles} from './stance.ts'
import {stanceSolver} from './stance.ts'
import {templates} from '../posing/templates.ts'
export const poses = {
  study: 'Studio',
  relaxed: 'Relaxed',
  a: 'A-pose',
  t: 'T-pose',
  contrapposto: 'Contrapposto',
  stride: 'Stride',
  squat: 'Squat',
  reach: 'Reach',
  ...Object.fromEntries(Object.entries(templates).map(([id, v]) => [id, v.label])),
}
export const groups = bodyGroups
export async function loadEpic(options: LoadEpicOptions = {}): Promise<EpicEngine> {
  const [data, poseSkin] = await Promise.all([
    readEpic({...options, onProgress: f => options.onProgress?.(f * 0.8)}),
    options.poseSkin || (!options.bytes ? loadPoseSkin() : null),
  ])
  data.poseSkin = poseSkin
  const fitter = createShape(data),
    // @ts-expect-error posing/index.ts (B04) is untyped: its inferred createPoser requires `corrections` and returns a narrower frame
    pose = stanceSolver(data, createPoser(data)),
    refine = createSculptor(data),
    clean = createBindCleanup(data)
  const {ranges, controls, rangeTable} = createRanges(data, fitter)
  const digits = createExtremities(data)
  const solve = identityMixer(data, fitter, presets)
  const normal = new Float32Array(data.base.length)
  let key = '',
    rest!: SculptedRest,
    head: HeadRuntime | undefined,
    loadingHead: Promise<HeadRuntime> | null | undefined,
    fitKey = '',
    base!: RestShape,
    anatomyKey = '',
    anatomy!: SculptedRest,
    digitKey: string | undefined,
    digitRest!: SculptedRest
  let native: NativeBody | undefined, loadingNative: Promise<NativeBody> | null | undefined
  async function enableReference(): Promise<NativeBody> {
    if (native) return native
    loadingNative ??= import('./native.ts')
      .then(mod => mod.createNativeBody(data, {shape: fitter, rangeFor: ranges}))
      .then(mod => {
        native = mod
        key = fitKey = anatomyKey = digitKey = ''
        return mod
      })
      .catch(err => {
        loadingNative = null
        throw err
      })
    return loadingNative
  }
  async function enableHead(config: {onProgress?: ProgressCallback} = {}): Promise<HeadRuntime> {
    if (head) return head
    loadingHead ??= import('../head/index.ts')
      .then(mod => mod.loadHead(data, config))
      .then(h => {
        head = h
        key = ''
        return h
      })
      .catch(err => {
        loadingHead = null
        throw err
      })
    return loadingHead
  }
  // Blending only needs the neutral fields of a Studio design. In particular
  // don't pose a donor into the live editor's reusable skin and vertex arrays.
  function designRest(source: string, sourceRaw?: NumericArray | null): RestShape {
    return solve({}, {source, sourceRaw, reference: true, native})
  }
  function evaluate(values: BodyTargets, poseId: PoseId = 'relaxed', options: EpicEvaluateOptions = {}) {
    const {reference = false} = options
    const identity = JSON.stringify([
      values,
      reference,
      options.source,
      options.prior,
      options.sourceRaw,
      options.blend,
      options.solved,
      options.creatorFit === true,
    ])
    if (fitKey !== identity) {
      base = solve(values, {...options, native})
      fitKey = identity
    }
    // Release may repeat the last target. Reuse its exact native solve,
    // but rebuild the sculpt and pose without the temporary equilibrium.
    const preview = options.measurementPreview
    const neckFit = options.head?.neckFit
    const shapeKey = JSON.stringify([identity, options.detail, options.clean, !!preview, neckFit])
    if (anatomyKey !== shapeKey) {
      const {breasts, glutes, ...detail} = options.detail ?? {}
      // A measurement changes the native shape under a fixed sculpt. Keep
      // offsets relative to that shape, never to the previous drag sample.
      const direct = preview && !detail.sections && !(options.clean ?? !reference) && (breasts || glutes)
      if (direct && preview.sculpt) {
        const positions = base.positions.slice(),
          joints = base.joints.slice()
        preview.sculpt.surface(positions)
        preview.sculpt.skeleton(joints)
        anatomy = {...base, positions, joints, surveyCorrection: preview.sculpt.surveyCorrection}
      } else {
        anatomy = refine(base, detail, null, !direct)
        if (detail.survey || neckFit) anatomy = applySurveyCorrection(data, anatomy, detail, !direct, neckFit)
        if (direct && preview.fixedSculpt)
          preview.sculpt = {
            surface: displacement(base.positions, anatomy.positions),
            skeleton: displacement(base.joints, anatomy.joints),
            surveyCorrection: anatomy.surveyCorrection,
          }
      }
      if (options.detail?.sections) anatomy = fitSections(data, anatomy, options.detail)
      if (options.clean ?? !reference) anatomy = clean(anatomy, {sectionFolds: !!options.detail?.sections})
      // Section edits move surface anchors. The survey's profile pass
      // preserves them and only core-driven twist joints need updating.
      if (options.detail?.sections || anatomy.surveyCorrection) {
        const {positions, joints} = anatomy
        const solved = options.detail?.sections ? joints : joints.slice()
        if (reference && native?.updateBind) native.updateBind(positions, solved)
        else updateHelpers(data, positions, solved)
        if (solved !== joints)
          for (const [id] of data.dependent) joints.set(solved.subarray(id * 3, id * 3 + 3), id * 3)
      }
      anatomy = shapeTorso(data, anatomy, breasts, glutes, native, preview)
      anatomyKey = shapeKey
    }
    // Match the effective controls read by the rest sculpt, including local
    // overrides of mirrored values. Gestures and raised nail plates use the
    // current settings below without invalidating the fitted skin.
    const digitShape = ['left', 'right'].map(side => controlsFor(options.digits, side, 'shape'))
    const sculptKey = JSON.stringify([shapeKey, digitShape])
    if (sculptKey !== digitKey) {
      digitRest = options.digits ? digits.sculpt(anatomy, options.digits) : anatomy
      digitKey = sculptKey
    }
    const facePreview = options.posePreview?.face
    const cache = JSON.stringify([sculptKey, options.head, !!options.inspectTeeth, !!facePreview])
    if (cache !== key) {
      rest = digitRest
      if (head && options.head) rest = head.apply(rest, options.head, !!options.inspectTeeth, facePreview)
      key = cache
    }
    const opts = options.digits
      ? {...options, angles: digits.angles(options.digits, options.angles, poseId, options.amount)}
      : options
    if (preview?.skin) opts.previewSkin = preview.skin
    const out = digits.finish(pose(rest, poseId, opts), options.digits, {rest, ground: options.ground !== false})
    if (preview) preview.skin = out.skin
    poseTorso(data, rest, out, preview ?? options.posePreview)
    const n = normals(out.positions, data.triangles, normal)
    return {
      ...out,
      seated: poseId === 'sitting' && (options.amount ?? 1) > 0.99,
      digits: options.digits,
      head: rest.head,
      normals: n,
      restPositions: rest.positions,
      restJoints: rest.joints,
      restRotations: rest.rotations,
      shinDefinition: shinGain(options.detail),
      creatorValues: base.values,
      creatorSamples: base.samples,
      values: rest.values,
      samples: rest.samples,
      stature: rest.stature,
      raw: rest.raw,
      globals: rest.globals,
      rest,
    }
  }
  if (options.native ?? (!options.bytes && typeof window !== 'undefined')) await enableReference()
  options.onProgress?.(1)
  return {
    ...data,
    engine: 'epic',
    presets,
    poses,
    controls,
    evaluate,
    designRest,
    fitter,
    ranges,
    rangeTable,
    enableHead,
    enableReference,
    get native() {
      return native
    },
    get nailMask() {
      return digits.nailMask
    },
    get head() {
      return head
    },
  }
}
