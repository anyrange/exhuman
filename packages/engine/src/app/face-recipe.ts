import {localLights} from '../studio/rig-light.ts'
import {keyFlagControls} from '../studio/key-flag.ts'
import {eyeKeys} from '../portrait/eye-settings.ts'
import {appearanceControls} from '../portrait/complexion.ts'
import {accents} from '../portrait/accents.ts'
import {detailControls} from '../skin/detail.ts'
import {skinControls} from '../skin/parameters.ts'
import type {EditorState, HeadSettings} from '../types/state.ts'
import type {FaceCard, FaceRecipe, FaceRow} from '../types/app.ts'

// Explicit ownership prevents a face from changing hair, fabric, a reference
// camera or a body attachment when another editor feature gains a setting.
const keys = [
  ...new Set([
    ...eyeKeys,
    ...appearanceControls.filter(c => c.group !== 'Nails').map(c => c.id),
    ...skinControls
      .filter(
        c =>
          !c.id.startsWith('skinPatch') &&
          !['skinJoint', 'skinBodySpots', 'skinBodyDefinition', 'skinBodyTexture'].includes(c.id),
      )
      .map(c => c.id),
    ...accents.map(c => c.id),
    ...detailControls.map(c => c.id),
    'skinMarks',
    'skin',
    'skinLibrary',
    'skinSource',
    'creatorSkin',
    'creatorFinish',
    'faceMap',
    'photoSkin',
    'lipMap',
    'creatorLashes',
    'creatorDental',
    'creatorMakeup',
    'makeupBase',
  ]),
]
const lights = [
  'light',
  'lightAngle',
  'keyElevation',
  'keyPower',
  'keyShadow',
  'keyWarmth',
  'fillPower',
  'edgePower',
  'ambientPower',
  'exposure',
  'keySpot',
  'keyTarget',
  'keyDistance',
  'keyDiameter',
  'keyCone',
  'keyFeather',
  'keyColor',
  'ambientColor',
  'keyFlag',
  'keyFlagColor',
  ...keyFlagControls.map(c => c.id),
  'rimIndependent',
  'rimAngle',
  'rimElevation',
  'rimPower',
  'rimColor',
  'fillSpot',
  'fillTarget',
  'fillAngle',
  'fillElevation',
  'fillDistance',
  'fillCone',
  'fillFeather',
  'fillColor',
  'polishPower',
  'polishAngle',
  'polishElevation',
  'polishSize',
  'polishStrip',
  ...localLights.flatMap(({color, controls}) => [color, ...controls.map(c => c.id)]),
]
const pick = (source: object, fields: string[]) =>
  Object.fromEntries(fields.filter(k => Object.hasOwn(source, k)).map(k => [k, (source as Record<string, unknown>)[k]]))
function replace(target: object, fields: string[], source: Record<string, unknown>) {
  for (const k of fields) {
    if (Object.hasOwn(source, k)) (target as Record<string, unknown>)[k] = structuredClone(source[k])
    else delete (target as Record<string, unknown>)[k]
  }
}
export function captureFace(s: Pick<EditorState, 'engine' | 'head' | 'attachments' | 'look'>): FaceRecipe {
  if (s.engine !== 'epic' || !s.head) throw Error('Choose an editable Creator face.')
  if (s.attachments?.face)
    throw Error('This face depends on an imported DNA or face asset. Keep it in its original project.')
  const head = structuredClone(s.head)
  delete (head as Partial<HeadSettings>).expression
  delete (head as Partial<HeadSettings>).rawExpression
  if (head.teeth) delete head.teeth.jawOpen
  return {head, look: structuredClone(pick(s.look, keys)), lighting: structuredClone(pick(s.look, lights))}
}
export function useFace(s: EditorState, card: FaceRecipe, withLight = false): void {
  const {expression, rawExpression, teeth} = s.head
  s.head = {...structuredClone(card.head), expression, rawExpression}
  if (teeth?.jawOpen != null) (s.head.teeth ??= {}).jawOpen = teeth.jawOpen
  replace(s.look, keys, card.look)
  if (withLight) replace(s.look, lights, card.lighting)
  delete s.attachments.face
}
export function sameFace(s: EditorState, card: FaceRecipe, withLight = false): boolean {
  if (s.attachments?.face) return false
  return matches(captureFace(s), card, withLight)
}
function matches(a: FaceRecipe, card: FaceRecipe, withLight: boolean): boolean {
  return equal(a.head, card.head) && equal(a.look, card.look) && (!withLight || equal(a.lighting, card.lighting))
}
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const list = Object.keys(a)
  return (
    list.length === Object.keys(b).length &&
    list.every(k => Object.hasOwn(b, k) && equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  )
}

// A project can carry its own copy of a personal preset. Display it once
// while retaining the two independent IDs for rename and removal.
export function presetCards(builtins: FaceRow[], project: FaceRow[], library: FaceRow[]): FaceCard[] {
  const cards: FaceCard[] = builtins.map(row => ({row}))
  const samePackage = (card: FaceCard, row: FaceRow) =>
    card.row.packageId && card.row.name === row.name && matches(card.row, row, true)
  for (const row of library) {
    const copy = cards.find(c => !c.personal && samePackage(c, row))
    if (copy) copy.personal = row
    else cards.push({row, personal: row})
  }
  for (const row of project) {
    const copy = cards.find(c => !c.project && (c.personal ? matches(c.personal, row, true) : samePackage(c, row)))
    if (copy) copy.project = row
    else cards.push({row, project: row})
  }
  return cards
}

export function selectedFace(s: EditorState, cards: FaceCard[], withLight: boolean): number {
  if (s.attachments?.face) return -1
  const current = captureFace(s)
  return cards.findIndex(({row}) => matches(current, row, withLight))
}
