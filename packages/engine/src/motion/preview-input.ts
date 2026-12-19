import {motionToeInputs} from '../dynamics/air-toes.ts'
import {surfaceFamily, isPullover} from '../clothing/definitions.ts'
import {packVersion} from '../platform/host.ts'
import {samePose} from '../clothing/rest-fit.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame, HeadFrame} from '../types/frame.ts'
import type {EditorState} from '../types/state.ts'
import type {EditorContext} from '../types/context.ts'
import type {BaseDocument, PreviewBodyInput, PreviewFit, PreviewModelInput, PreviewState} from '../types/B12.ts'

declare const document: BaseDocument

// Show clothing masks the animated group in the viewport. Keep the worn
// layers in the loop even when the first frame is baked with it hidden.
export function previewOutfit({look, wardrobe}: Pick<EditorState, 'look' | 'wardrobe'>, fits: PreviewFit[] = []) {
  // Jewelry follows the decoded joints directly. Its placement and finish
  // do not change the cloth solve or require a new body bake.
  const items = (wardrobe?.items.filter(i => i.visible && surfaceFamily(i) !== 'jewelry') ?? []).map(item => {
    if (!isPullover(item.type)) return item
    // Keep the authored input alongside a validated automatic fit. The
    // latter can seed a cold solve but may be absent on immediate reload.
    const fit = fits.find(r => r.id === item.id)
    return fit?.preview &&
      fit.preview.key === fit.key &&
      samePose(fit.preview.rotations as Parameters<typeof samePose>[0], fit.pose as Parameters<typeof samePose>[1])
      ? {...item, authoredDrape: item.drape, drape: fit.preview}
      : item
  })
  // Include the equipped legacy cuff even while the viewport hides it.
  const cuff =
    look.stockings > 0 && !items.some(i => i.type === 'stocking') ? 0.497 + 0.00128 * look.stockTop - 0.0125 : null
  return {items, cuff}
}

// Transfer only fitted data. In particular, don't clone the large shared
// archive buffers behind the face layout, skin tables and template indices.
export function previewInput(
  ctx: Pick<EditorContext, 's' | 'model' | 'runtime' | 'clothing' | 'stage'>,
  template: string,
  faceOnly = false,
) {
  const {s, model: m} = ctx as Pick<EditorContext, 's'> & {model: EpicFrame & {head: HeadFrame}},
    root = ctx.runtime.root as EpicEngine
  const {jointNames, parents, topology, anchor, triangles, engine} = root
  const regions: Record<string, Float32Array> = {}
  for (const k of ['thigh', 'calf', 'gluteus', 'bicep', 'forearm', 'hand', 'arms']) regions[k] = root.regions[k]
  const body: PreviewBodyInput = {jointNames, parents: parents.slice(), topology, anchor, triangles, engine, regions}
  const {positions, joints, rotations, values, skin, restPositions, restJoints, restRotations} = m
  const {globals, headProjection, attachmentTransform, breastCages, gluteCages} = m.rest
  const {anchor: face, raw, teeth, eyeLeft, eyeRight, lashes} = m.head
  const head = {
    anchor: face,
    raw,
    teeth,
    eyeLeft,
    eyeRight,
    lashes,
    brows: m.head.brows,
    lashStyle: m.head.lashStyle,
    scale: m.head.scale,
  }
  const rest = {
    positions: restPositions,
    joints: restJoints,
    rotations: restRotations,
    globals,
    headProjection,
    attachmentTransform,
    breastCages,
    gluteCages,
    head,
  }
  // The cutter measures the waist in the fitting pose. Without the tape
  // it falls back to a generic height and rescales the entire garment.
  const model: PreviewModelInput = {
    positions,
    joints,
    rotations,
    values,
    skin,
    restPositions,
    restJoints,
    restRotations,
    rest,
    head,
    stature: m.stature,
    samples: {4: m.samples?.[4]},
  }
  const {correctives, detail, custom, dynamics} = s
  const state: PreviewState = {correctives, detail, custom, dynamics, head: s.head}
  if (packVersion) state.packVersion = packVersion
  if (template === 'Take') {
    model.skinMatrices = m.skinMatrices
    model.normals = m.normals
    // The state participates in the persistent body key. Only opt-in takes
    // depend on rest targets and toe locks. Standing loops stay reusable.
    const digits = motionToeInputs(s.digits)
    if (digits) state.digits = model.digits = digits
  }
  if (template === 'Sitting') {
    // The foot solver needs the neutral DNA axes and the reference weights.
    // Slice the tables because they can share an entire archive buffer.
    for (const k of ['jointBase', 'jointRotation', 'offsets', 'jointIds', 'weights'] as const)
      (body as Record<string, unknown>)[k] = root[k].slice()
    state.digits = s.digits
    model.seated = !!m.seated
    model.digits = s.digits
  }
  const fit = root.head!.previewState(s.head)
  if (faceOnly) return {model, state, fit}
  const {items, cuff} = previewOutfit(s, ctx.clothing?.previewSnapshot())
  const settings = s.look.groom
  let groom
  if (s.look.hair === 'studio' && settings && !settings.pending) {
    groom = ctx.stage.figure.studio!.bakeInput(m, settings)
  }
  const base = new URL(import.meta.env?.BASE_URL || './', document.baseURI).href
  return {body, model, state, items, template, fit, base, cuff, groom, db: root.head!.motionTables()}
}
