// @ts-nocheck -- phase-1 untyped; remove when typed (batch H1)
import {localLights} from '../studio/rig-light.ts'
import {keyFlagControls} from '../studio/key-flag.ts'
import {eyeKeys} from '../portrait/eye-settings.ts'
import {appearanceControls} from '../portrait/complexion.ts'
import {accents} from '../portrait/accents.ts'
import {skinControls} from '../skin/parameters.ts'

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
    'skin',
    'skinLibrary',
    'skinSource',
    'creatorSkin',
    'creatorFinish',
    'faceMap',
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
const pick = (source, fields) =>
  Object.fromEntries(fields.filter(k => Object.hasOwn(source, k)).map(k => [k, source[k]]))
function replace(target, fields, source) {
  for (const k of fields) {
    if (Object.hasOwn(source, k)) target[k] = structuredClone(source[k])
    else delete target[k]
  }
}
export function captureFace(s) {
  if (s.engine !== 'epic' || !s.head) throw Error('Choose an editable Creator face.')
  if (s.attachments?.face)
    throw Error('This face depends on an imported DNA or face asset. Keep it in its original project.')
  const head = structuredClone(s.head)
  delete head.expression
  delete head.rawExpression
  if (head.teeth) delete head.teeth.jawOpen
  return {head, look: structuredClone(pick(s.look, keys)), lighting: structuredClone(pick(s.look, lights))}
}
export function useFace(s, card, withLight = false) {
  const {expression, rawExpression, teeth} = s.head
  s.head = {...structuredClone(card.head), expression, rawExpression}
  if (teeth?.jawOpen != null) (s.head.teeth ??= {}).jawOpen = teeth.jawOpen
  replace(s.look, keys, card.look)
  if (withLight) replace(s.look, lights, card.lighting)
  delete s.attachments.face
}
export function sameFace(s, card, withLight = false) {
  if (s.attachments?.face) return false
  return matches(captureFace(s), card, withLight)
}
function matches(a, card, withLight) {
  return equal(a.head, card.head) && equal(a.look, card.look) && (!withLight || equal(a.lighting, card.lighting))
}
function equal(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const list = Object.keys(a)
  return list.length === Object.keys(b).length && list.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]))
}

// A project can carry its own copy of a personal preset. Display it once
// while retaining the two independent IDs for rename and removal.
export function presetCards(builtins, project, library) {
  const cards = builtins.map(row => ({row}))
  const samePackage = (card, row) => card.row.packageId && card.row.name === row.name && matches(card.row, row, true)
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

export function selectedFace(s, cards, withLight) {
  if (s.attachments?.face) return -1
  const current = captureFace(s)
  return cards.findIndex(({row}) => matches(current, row, withLight))
}
