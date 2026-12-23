// Holds the state codec's real output against src/types/state.ts, through the key lists in
// state-keys.ts that the compiler keeps equal to the interfaces. Asset-free: the head defaults,
// the look slider tables and every garment template. With the assets it also checks project()
// and normalizeProject() for every preset.
//
// EXH_STATE_DOCUMENT=<file> also checks a real document: a session file
// ($EXH_HOME/sessions/<name>/session.json), a project.json or a bare state JSON. `exh state.get`
// output does not work, it shortens arrays. Such captures come from the character: keep them
// out of the repository.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {allPresets, faceSettings} from '../../src/head/catalog.ts'
import {appearanceControls} from '../../src/portrait/complexion.ts'
import {skinControls} from '../../src/skin/parameters.ts'
import {addGarment, createWardrobe, fabrics, normalizeWardrobe, packWardrobe, templates} from '../../src/clothing/wardrobe.ts'
import {skipWithoutAssets} from '../support/assets.mjs'
import * as keys from './state-keys.ts'

const object = v => v != null && typeof v === 'object' && !Array.isArray(v)
const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const finite = Number.isFinite
const numbers = (v, n) => Array.isArray(v) && (n == null || v.length === n) && v.every(finite)
const within = (v, lo, hi) => finite(v) && v >= lo && v <= hi
// The HexColor members of AppearanceSliders; every other slider is a number.
const colorSliders = ['eyeColor', 'browColor', 'lipColor', 'lipLowerColor', 'nailColor']

// Required members present; for closed interfaces, no member the type does not name.
function members(problems, path, value, list) {
  if (!object(value)) return problems.push(path + ': not an object'), false
  for (const k of list.required) if (!Object.hasOwn(value, k)) problems.push(`${path}.${k}: missing (required by the type)`)
  if (!list.open)
    for (const k of Object.keys(value)) if (!list.all.includes(k)) problems.push(`${path}.${k}: not a member of the type`)
  return true
}
function expect(problems, path, ok) {
  if (!ok) problems.push(path + ': value does not match the type')
}

export function wardrobeProblems(w, path = 'wardrobe', problems = []) {
  if (!members(problems, path, w, keys.wardrobeKeys)) return problems
  expect(problems, path + '.version', [1, 2].includes(w.version))
  expect(problems, path + '.selected', w.selected === null || typeof w.selected === 'string')
  if (!Array.isArray(w.items)) return problems.push(path + '.items: not an array'), problems
  w.items.forEach((item, i) => {
    const at = `${path}.items[${i}]`
    if (!members(problems, at, item, keys.garmentItemKeys)) return
    for (const k of ['id', 'type', 'name', 'region']) expect(problems, `${at}.${k}`, typeof item[k] === 'string')
    expect(problems, at + '.visible', typeof item.visible === 'boolean')
    expect(problems, at + '.side', ['both', 'left', 'right'].includes(item.side))
    if (!object(item.regions)) return problems.push(at + '.regions: not an object')
    expect(problems, at + '.regions.whole', Object.hasOwn(item.regions, 'whole'))
    for (const [id, region] of Object.entries(item.regions)) {
      const r = `${at}.regions.${id}`
      if (!members(problems, r, region, keys.garmentRegionKeys)) continue
      expect(problems, r + '.name', typeof region.name === 'string')
      expect(problems, r + '.fabric', keys.fabricIds.includes(region.fabric))
      expect(problems, r + '.material.shader', object(region.material) && typeof region.material.shader === 'string')
      expect(problems, r + '.fit', object(region.fit) && Object.values(region.fit).every(v => finite(v) || typeof v === 'boolean'))
      members(problems, r + '.physical', region.physical, keys.fabricPhysicsKeys)
      members(problems, r + '.contact', region.contact, keys.garmentContactKeys)
      members(problems, r + '.damage', region.damage, keys.garmentDamageKeys)
    }
  })
  return problems
}

export function stateProblems(s) {
  const problems = []
  if (!members(problems, 'state', s, keys.editorStateKeys)) return problems
  expect(problems, 'state.version', s.version === 3)
  expect(problems, 'state.engine', ['epic', 'momentum'].includes(s.engine))
  for (const k of ['preset', 'name', 'pose']) expect(problems, 'state.' + k, typeof s[k] === 'string')
  for (const k of ['parametric', 'correctives', 'reference', 'custom', 'clean'])
    expect(problems, 'state.' + k, typeof s[k] === 'boolean')
  expect(problems, 'state.targets', object(s.targets) && Object.values(s.targets).every(finite))
  expect(problems, 'state.prior', s.prior === null || numbers(s.prior, 288))
  for (const k of ['solved', 'sourceRaw']) expect(problems, 'state.' + k, s[k] === null || numbers(s[k], 429))
  expect(problems, 'state.bodyDelta', within(s.bodyDelta, 0, 1))
  expect(problems, 'state.amount', within(s.amount, 0, 100))
  expect(problems, 'state.layers', Array.isArray(s.layers))
  expect(problems, 'state.detail', object(s.detail))
  expect(problems, 'state.material', object(s.material))
  expect(problems, 'state.angles', object(s.angles) && Object.values(s.angles).every(v => finite(v) || numbers(v, 3)))
  expect(problems, 'state.translations', object(s.translations) && Object.values(s.translations).every(v => numbers(v, 3)))
  expect(problems, 'state.poseOffsets', s.poseOffsets === null || (object(s.poseOffsets) && Object.values(s.poseOffsets).every(v => numbers(v, 6))))
  expect(problems, 'state.blend', object(s.blend) && finite(s.blend.amount) && typeof s.blend.region === 'string')
  expect(problems, 'state.attachments', object(s.attachments) && Object.values(s.attachments).every(a => object(a) && /^[0-9a-f]{64}$/.test(a.id) && typeof a.name === 'string'))
  if (members(problems, 'state.ranges', s.ranges, keys.bodyRangesKeys))
    expect(problems, 'state.ranges.multiplier', within(s.ranges.multiplier, 1, 5))
  headProblems(s.head, 'state.head', problems)
  if (members(problems, 'state.digits', s.digits, keys.digitsKeys))
    for (const [k, v] of Object.entries(s.digits))
      expect(problems, 'state.digits.' + k, ['left', 'right'].includes(k) ? object(v) : finite(v))
  if (members(problems, 'state.look', s.look, keys.lookKeys)) {
    const look = s.look
    for (const k of [...keys.appearanceSliderKeys.all, ...keys.skinSliderKeys.all])
      expect(problems, 'state.look.' + k, colorSliders.includes(k) ? hex(look[k]) : finite(look[k]))
    for (const k of ['skin', 'top', 'shorts', 'trim', 'hairColor', 'scarfColor']) expect(problems, 'state.look.' + k, hex(look[k]))
    expect(problems, 'state.look.light', ['nocturne', 'sand', 'daylight', 'graphite', 'softbox', 'even'].includes(look.light))
    expect(problems, 'state.look.shade', ['clay', 'wire', 'rig', 'studio'].includes(look.shade))
    expect(problems, 'state.look.hair', ['none', 'crop', 'bun', 'studio'].includes(look.hair))
    for (const k of ['clothing', 'showHair', 'skirt']) expect(problems, 'state.look.' + k, typeof look[k] === 'boolean')
    if (look.groom !== undefined)
      expect(problems, 'state.look.groom', object(look.groom) && typeof look.groom.cut === 'string' && Array.isArray(look.groom.edits) && object(look.groom.zones))
  }
  if (s.wardrobe !== undefined) wardrobeProblems(s.wardrobe, 'state.wardrobe', problems)
  return problems
}

function headProblems(h, path, problems = []) {
  if (!members(problems, path, h, keys.headSettingsKeys)) return problems
  for (const k of ['values', 'expression', 'rawExpression', 'teeth'])
    expect(problems, `${path}.${k}`, object(h[k]) && Object.values(h[k]).every(finite))
  for (const k of ['pins', 'added', 'removed']) expect(problems, `${path}.${k}`, Array.isArray(h[k]))
  for (const k of ['edits', 'strokes', 'transforms', 'blend', 'hfRegions']) expect(problems, `${path}.${k}`, object(h[k]))
  for (const k of ['symmetry', 'pairedLayout']) expect(problems, `${path}.${k}`, typeof h[k] === 'boolean')
  for (const k of ['hfVariant', 'hfStrength', 'globalDelta', 'detailScale', 'scale']) expect(problems, `${path}.${k}`, finite(h[k]))
  for (const k of ['blendMode', 'lashes', 'preset']) expect(problems, `${path}.${k}`, typeof h[k] === 'string')
  return problems
}

test('the head defaults are HeadSettings, with only named members', () => {
  for (const id of ['neutral', ...Object.keys(allPresets)]) {
    const head = faceSettings(id, {tissue: true, smileStyle: 'soft', lashes: 'LongCurl', scale: 1.02})
    assert.deepEqual(headProblems(head, 'faceSettings(' + id + ')'), [])
    assert.deepEqual(Object.keys(head).filter(k => !keys.headSettingsKeys.all.includes(k)), [], id)
  }
})

test('the look slider members are the slider tables', () => {
  const ids = list => [...list].sort()
  assert.deepEqual(ids(keys.appearanceSliderKeys.all), ids(appearanceControls.map(c => c.id)))
  assert.deepEqual(ids(keys.skinSliderKeys.all), ids(skinControls.map(c => c.id)))
  for (const c of [...appearanceControls, ...skinControls])
    assert.ok(colorSliders.includes(c.id) ? hex(c.default) : finite(c.default), c.id)
})

test('every garment template builds a GarmentItem, and the archive round trip keeps it one', () => {
  assert.deepEqual([...keys.fabricIds].sort(), Object.keys(fabrics).sort())
  const types = Object.keys(templates)
  assert.ok(types.length > 20)
  for (const type of types) {
    const wardrobe = createWardrobe()
    addGarment(wardrobe, type)
    assert.deepEqual(wardrobeProblems(wardrobe, type), [])
    assert.deepEqual(wardrobeProblems(normalizeWardrobe(packWardrobe(wardrobe)), type + ' reopened'), [])
  }
})

test('the checks reject documents that contradict the types', () => {
  const wardrobe = createWardrobe()
  addGarment(wardrobe, Object.keys(templates)[0])
  const item = wardrobe.items[0]
  delete item.visible
  item.colour = '#ffffff'
  item.regions.whole.fabric = 'tweed'
  assert.deepEqual(wardrobeProblems(wardrobe).sort(), [
    'wardrobe.items[0].colour: not a member of the type',
    'wardrobe.items[0].regions.whole.fabric: value does not match the type',
    'wardrobe.items[0].visible: missing (required by the type)',
    'wardrobe.items[0].visible: value does not match the type',
  ])
  const problems = stateProblems({version: 2, engine: 'epic'})
  assert.ok(problems.includes('state.version: value does not match the type'))
  assert.ok(problems.includes('state.look: missing (required by the type)'))
})

test('new and normalized projects are EditorState documents', {skip: skipWithoutAssets}, async () => {
  const {project, presetsFor, engines} = await import('../../src/app/models.ts')
  const {normalizeProject} = await import('../../src/app/storage.ts')
  for (const engine of Object.keys(engines)) {
    for (const key of ['neutral', ...presetsFor(engine)]) {
      const s = project(key, engine)
      assert.deepEqual(stateProblems(s), [], `project(${key}, ${engine})`)
      assert.deepEqual(stateProblems(normalizeProject(structuredClone(s))), [], `normalizeProject(project(${key}, ${engine}))`)
    }
  }
})

test('a real document matches the types', {skip: process.env.EXH_STATE_DOCUMENT ? false : 'set EXH_STATE_DOCUMENT'}, t => {
  const file = JSON.parse(readFileSync(process.env.EXH_STATE_DOCUMENT, 'utf8'))
  const s = file.state ?? file
  assert.deepEqual(stateProblems(s), [])
  // Members of the open interfaces (index signatures) that the document uses without a name.
  for (const [path, value, list] of [
    ['head', s.head, keys.headSettingsKeys],
    ['look', s.look, keys.lookKeys],
  ])
    t.diagnostic(`${path}: unnamed members: ${Object.keys(value).filter(k => !list.all.includes(k)).join(', ') || 'none'}`)
})
