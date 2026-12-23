import type {DigitSide, Digits, EditorState, RigSettings} from '../types/state.ts'
import type {AssetReader, DigitControl, RigDocument} from '../types/rig.ts'
// The generated rig owns its DNA and optional expression archive. Source
// files from the user are kept separately and survive removing the rig.
import {clips} from '../motion/clip.ts'
import {digitControls} from '../extremities/controls.ts'
export const rigSlots = ['rigBody', 'rigFace', 'rigShapes']
export const modes = ['joints', 'shapes']
export const rigTypes = [
  ['joints', 'Joints only'],
  ['shapes', 'Joints and shapes'],
]
const hex = /^[0-9a-f]{64}$/
export const isRigged = (s: Pick<EditorState, 'rig'> | null | undefined): s is {rig: RigSettings} =>
  s?.rig?.version === 1 && modes.includes(s.rig.mode)
export function validateRig(s: EditorState): void {
  if (s.rig == null) {
    if (rigSlots.some(k => s.attachments[k])) throw Error('Unexpected generated rig attachment.')
    return
  }
  if (s.engine !== 'epic' || !isRigged(s) || !hex.test(s.rig.signature)) throw Error('Unsupported local rig settings.')
  for (const k of rigSlots) {
    const expected = k !== 'rigShapes' || s.rig.mode === 'shapes'
    const item = s.attachments[k]
    if (
      expected !== !!item ||
      (item && (!hex.test(item.id) || !Number.isSafeInteger(item.bytes) || item.bytes! < 100 || item.bytes! > 100e6))
    )
      throw Error('Invalid generated rig attachment.')
  }
  const {version, mode, signature, options} = s.rig
  s.rig = {version, mode, signature}
  if (options != null) {
    if (!options || typeof options !== 'object' || Array.isArray(options))
      throw Error('Invalid animation rig settings.')
    // Older projects lack some of them.
    const {multi = false, reel = false, clip = null} = options
    if (typeof multi !== 'boolean' || typeof reel !== 'boolean') throw Error('Invalid animation rig settings.')
    s.rig.options = {multi, reel: mode === 'shapes' && reel, clip: null}
    if (clip != null) {
      const {id, start, end} = clip
      if (
        typeof id !== 'string' ||
        !Object.hasOwn(clips, id) ||
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end > clips[id].length + 1e-6 ||
        end - start < 1 / clips[id].fps - 1e-6
      )
        throw Error('Invalid saved animation range.')
      s.rig.options.clip = {id, start, end}
    }
  }
}
export function detachRig<S extends Pick<EditorState, 'attachments'> & {rig?: unknown}>(s: S): S {
  delete s.rig
  for (const key of rigSlots) delete s.attachments[key]
  return s
}
const poses = (digitControls as DigitControl[]).filter(c => c.kind === 'pose').map(c => c.id)
function stripPose(d: Digits | DigitSide | undefined): void {
  if (!d) return
  delete d.relax
  for (const k of poses) delete d[k]
}
// An A-pose bind must have zero expression, finger curls, gestures, offsets
// and locomotion. All identity dimensions and imported sources survive.
export function neutralState(s: Omit<EditorState, 'rig'>): EditorState {
  const out = detachRig(structuredClone(s))
  out.pose = 'a'
  out.amount = 100
  out.angles = {}
  out.translations = {}
  out.poseOffsets = null
  out.correctives = true
  delete out.poseGround
  delete out.keepRootHeight
  out.head.expression = {}
  out.head.rawExpression = {}
  for (const d of [out.digits, out.digits?.left, out.digits?.right]) stripPose(d)
  delete out.viewpoint
  return out
}
// Identity-only comparison for preventing stale attachments. A changed
// material, pose, camera, or garment is independent of neutral rig data.
export function identityKey(s: Omit<EditorState, 'rig'>): string {
  const {
    preset,
    targets,
    prior,
    detail,
    layers,
    bodyDelta,
    custom,
    clean,
    sourceRaw,
    reference,
    blend,
    head,
    digits,
    attachments,
  } = neutralState(s)
  for (const k of [
    'markerSize',
    'markerSpeed',
    'hideDuringDrag',
    'pins',
    'added',
    'removed',
    'symmetry',
    'bounds',
    'tissue',
  ])
    delete (head as Record<string, unknown>)[k]
  if (head.teeth) delete head.teeth.jawOpen
  return JSON.stringify(
    {
      preset,
      targets,
      prior,
      detail,
      layers,
      bodyDelta,
      custom,
      clean,
      sourceRaw,
      reference,
      blend,
      head,
      digits,
      creatorFit: (Number.isFinite(targets?.[27]) && s.ranges?.creatorFit === true) || undefined,
      body: attachments.body?.id,
      face: attachments.face?.id,
    },
    (_, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map(k => [k, item[k]]),
          )
        : item,
  )
}
export const blocksRigEdit = (s: EditorState, tab: string, sub: string): boolean =>
  isRigged(s) &&
  ((tab === 'Body' && sub !== 'Measure') ||
    (tab === 'Face' && !['Expression', 'Measure', 'Features'].includes(sub)) ||
    (tab === 'Eyes' && sub === 'Shape') ||
    ((tab === 'Hands' || tab === 'Feet') && sub === 'Shape'))
export const lockMessage = 'Remove the rig in Pose → Rigging before changing the neutral shape.'
export async function rigSignature(s: RigDocument): Promise<string> {
  const text = JSON.stringify([1, s.rig.mode, identityKey(s), ...rigSlots.map(k => s.attachments[k]?.id)])
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
}
export async function checkRig(s: EditorState, read: AssetReader): Promise<void> {
  validateRig(s)
  if (!isRigged(s)) return
  if (s.rig.signature !== (await rigSignature(s)))
    throw Error('This rig belongs to a different neutral shape. Reopen its original project.')
  for (const slot of rigSlots) {
    const entry = s.attachments[slot]
    if (!entry) continue
    if ((await read(entry.id)).byteLength !== entry.bytes)
      throw Error('This rig is incomplete. Reopen the bundled project.')
  }
}
