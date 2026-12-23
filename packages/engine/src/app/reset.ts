import {creatorOn, skinFor} from '../skin/creator.ts'
import {eyeKeys} from '../portrait/eye-settings.ts'
import {appearanceControls} from '../portrait/complexion.ts'
import {accents} from '../portrait/accents.ts'
import {ocularControls} from '../head/ocular.ts'
import {materialFiles} from '../studio/material-slots.ts'
import {textureSlots} from '../studio/overrides.ts'
import {digitControls} from '../extremities/index.ts'
import type {EditorState} from '../types/state.ts'
import type {HeadCatalog, ProjectJson} from '../types/app.ts'

// Undo entries share this object within a project. Saving advances the reset
// point even for entries made before Save. Opening another project starts a new one.
export function resetPoint(state: EditorState, record?: {id?: string; updated?: number} | null) {
  const copy = structuredClone(state)
  delete copy.viewpoint
  return {state: copy, id: record?.id, updated: record?.updated}
}

export function restoreKeys(target: ProjectJson, source: ProjectJson, keys: string[]): void {
  for (const key of keys) {
    if (source && Object.hasOwn(source, key)) target[key] = structuredClone(source[key])
    else delete target[key]
  }
}

// An absent bend is free to relax. Only write a local zero when it's an
// explicit lock or needed to override an existing shared bend.
export function copyDigitValue(digits: ProjectJson, to: string, source: ProjectJson, from: string, id: string): void {
  const value = source[from][id] ?? source[id]
  if (value == null && digits[id] == null) delete digits[to][id]
  else digits[to][id] = value ?? 0
}

export function restoreNailPolish(s: EditorState, base: EditorState, nail = 'Toenail'): void {
  if (creatorOn(s.look)) {
    restoreKeys(s.look.creatorSkin!.Skin, skinFor(base.look, base.preset).Skin, [
      nail + 'TintColor',
      nail + 'TintIntensity',
    ])
  } else restoreKeys(s.look, base.look, ['nailColor', 'nailTint'])
}

const hair = ['hair', 'showHair', 'hairColor', 'groom']
const brows = ['browColor', 'browDensity', 'browLength', 'browSoftness', 'browLift', 'browThickness', 'browArch']
const lashes = ['creatorLashes']
const lips = ['lipMap', ...[...appearanceControls, ...accents].filter(c => c.group === 'Lips').map(c => c.id)]
const fabric = ['tailored', 'seamTension']
const clothing = [
  'clothing',
  'style',
  'top',
  'trim',
  'shorts',
  'stockings',
  'stockTop',
  'skirt',
  'skirtLength',
  'outer',
  'outerFit',
  'bottom',
  'bottomFit',
  'bottomLength',
  'head',
  'scarfColor',
  'details',
]
const sizes = {Hands: ['hands'], Feet: ['length', 'feet', 'instep', 'ankles']}

// Work on a fresh snapshot. Neither the saved project nor another tab's
// attachments should change when resetting an inspector.
export function restoreTab(s: EditorState, base: EditorState, tab: string, sub: string | undefined, head: HeadCatalog) {
  if (tab === 'Body') {
    // An automatic target can have the same numeric value as an artist pin.
    // Restore its provenance too, including the absence of estimates in older saves.
    restoreKeys(s, base, [
      'preset',
      'scale',
      'detail',
      'targets',
      'fitTargets',
      'custom',
      'clean',
      'ranges',
      'blend',
      'layers',
      'solved',
      'parametric',
      'bodyDelta',
      'prior',
      'sourceRaw',
    ])
    restoreKeys(s.attachments, base.attachments, ['body'])
    restoreKeys(s.look, base.look, fabric)
  }
  if (tab === 'Hands' || tab === 'Feet') {
    const ids = digitControls.filter(c => c.area === tab).map(c => c.id)
    restoreKeys(s.digits, base.digits, ids)
    for (const side of ['left', 'right'] as const) restoreKeys(s.digits[side], base.digits[side], ids)
    restoreKeys(s.detail, base.detail, sizes[tab])
    if (tab === 'Hands') {
      restoreNailPolish(s, base, 'Fingernail')
      restoreKeys(s.look, base.look, ['handDetail'])
    }
    if (tab === 'Feet') {
      restoreNailPolish(s, base)
      restoreKeys(s.look, base.look, ['footDetail'])
      for (const side of ['left', 'right'] as const) restoreKeys(s.digits[side], base.digits[side], ['relax'])
    }
  }
  if (tab === 'Eyes') {
    restoreKeys(s.look, base.look, [...eyeKeys, ...lashes])
    for (const [field, controls] of [
      ['values', head.controls],
      ['expression', head.expressions],
    ] as const)
      restoreKeys(
        s.head[field],
        base.head[field],
        controls.filter(c => c.group === 'Eyes').map(c => c.id),
      )
    for (const side of ['left', 'right'] as const) {
      const anatomy = (s.head.anatomy ??= {})
      restoreKeys(
        (anatomy[side] ??= {}),
        base.head.anatomy?.[side],
        ocularControls.map(c => c.id),
      )
    }
    restoreKeys(s.head, base.head, ['lashes'])
  }
  if (tab === 'Face') {
    restoreKeys(s, base, ['head'])
    restoreKeys(s.look, base.look, ['creatorDental', ...lashes, ...lips])
    restoreKeys(s.attachments, base.attachments, [
      'face',
      'faceReferenceFront',
      'faceReferenceLeft',
      'faceReferenceRight',
    ])
  }
  if (tab === 'Dynamics') restoreKeys(s, base, ['dynamics'])
  if (tab === 'Pose')
    restoreKeys(s, base, [
      'pose',
      'angles',
      'translations',
      'poseOffsets',
      'poseGround',
      'keepRootHeight',
      'amount',
      'correctives',
    ])
  if (tab === 'Hair') {
    if (sub === 'Brows & lashes') {
      restoreKeys(s.look, base.look, [...brows, ...lashes])
      restoreKeys(s.head, base.head, ['lashes'])
    } else {
      restoreKeys(s.look, base.look, hair)
      restoreKeys(s.attachments, base.attachments, ['groom'])
    }
  }
  if (tab === 'Clothing') {
    restoreKeys(s, base, ['wardrobe'])
    restoreKeys(s.look, base.look, clothing)
    restoreKeys(s.attachments, base.attachments, ['head', 'bottom', 'outer'])
    return s
  }
  if (tab === 'Style') {
    const keep = new Set([...eyeKeys, ...hair, ...lashes, 'creatorDental', ...fabric, ...clothing])
    const keys = new Set([...Object.keys(s.look), ...Object.keys(base.look)])
    restoreKeys(
      s.look,
      base.look,
      [...keys].filter(k => !keep.has(k)),
    )
    restoreKeys(s.attachments, base.attachments, [...textureSlots, ...materialFiles])
  }
  return s
}
