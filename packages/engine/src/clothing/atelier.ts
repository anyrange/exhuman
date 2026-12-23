import {nightDesigns} from './night.ts'
import {includedAccessories, conflicts, garmentSlot} from './definitions.ts'
import {placeClip} from './hair-clip-fit.ts'
import {starter} from '../content/starter.ts'
import {addGarment, createGarment, createWardrobe, editRegion, moveGarment, setFabric} from './wardrobe.ts'
import {applySheerKnit} from './stocking-material.ts'
import {dyeNightTights, dyeOpaqueTights} from './night-hosiery.ts'
import {applyKnifePleats} from './pleated-skirt.ts'
import type {AccessoryPack, OutfitState} from '../types/wardrobe.ts'
import type {NightVariant} from '../types/night.ts'
import type {GarmentItem} from '../types/state.ts'

// Fit each preset to its wearer with fresh garment IDs and drape.
export function accessoryPresets(pack: AccessoryPack) {
  return pack.designs.map(design => ({
    id: design.id,
    type: pack === includedAccessories ? design.id : 'accessory',
    name: design.name,
    accessory: {packageId: pack.id, version: pack.version, design},
  }))
}
const jewelryPresets = accessoryPresets(includedAccessories)
export const garmentPresets = [...starter.garments, ...jewelryPresets]
// Keep old outfits and Reset working without a second card for the same knit.
const findPreset = (id: string | undefined) => garmentPresets.find(p => p.id === (id === 'knitTuck' ? 'knitCrew' : id))

export function wearAccessorySet(state: OutfitState, pack: AccessoryPack) {
  // Stage the additions together so a full wardrobe cannot leave a partial set.
  const wardrobe = state.wardrobe ?? createWardrobe()
  const next = {look: {...state.look}, wardrobe: {...wardrobe, items: wardrobe.items.slice()}}
  for (const preset of accessoryPresets(pack).reverse()) addAccessory(next, preset)
  state.wardrobe = next.wardrobe
  Object.assign(state.look, next.look)
}
export const wearSilverSet = (state: OutfitState) => wearAccessorySet(state, includedAccessories)

export function addAccessory(state: OutfitState, preset: {type: string; accessory?: unknown}) {
  const item = addGarment((state.wardrobe ??= createWardrobe()), preset.type, {accessory: preset.accessory})
  state.look.clothing = true
  state.look.shade = 'studio'
  return item
}
const outsideIn = [
  'eyes',
  'hat',
  'neck',
  'collar',
  'belt',
  'ribbon',
  'coat',
  'feet',
  'dress',
  'top',
  'bottom',
  'base',
  'stocking',
]
const depthOf = (type: string) => outsideIn.indexOf(garmentSlot(type) ?? type)

const alternatives = {
  sweater: ['sandTop'],
  pleats: ['sandShorts'],
  sandTop: ['sandTop', 'sweater', 'jacket'],
  sandShorts: ['sandShorts', 'skirt'],
}

export function addGarmentPreset(state: OutfitState, kind: string) {
  const preset = findPreset(kind) as {type: string; name: string; accessory?: unknown; slot?: string} | undefined
  if (!preset) throw Error('Choose a valid garment preset.')
  if (preset.accessory) return addAccessory(state, preset)
  const w = (state.wardrobe ??= createWardrobe())
  // Keep the starter pieces as editable alternatives when changing looks.
  const item = addGarment(w, preset.type, {name: preset.name, preset: kind})
  for (const other of w.items) {
    if (
      other !== item &&
      ((alternatives as Record<string, string[]>)[kind]?.includes(other.type) || conflicts(item.type, other.type))
    )
      other.visible = false
  }
  state.look.clothing = true
  state.look.shade = 'studio'
  configure(item, kind)
  if (kind === 'buttonClip') placeClip(item, w.items)
  if (kind === 'lockChain' && w.items.some(i => i.type === 'tourTee' && i.visible)) item.regions.whole.fit.offset = 40
  if (kind === 'crossChain' && w.items.some(i => i.type === 'laceTie' && i.visible))
    Object.assign(item.regions.whole.fit, {offset: 0, fine: true})
  if (kind === 'tights' || kind === 'opaqueTights') state.look.stockings = 0
  if (kind === 'pleats' || preset.slot === 'bottom' || preset.slot === 'dress') state.look.skirt = false
  // Insert beneath outer pieces even if tights are added last. Never
  // reorder layers the user already arranged.
  const depth = depthOf(item.type)
  const index = w.items.findLastIndex(i => {
    const layer = depthOf(i.type)
    return layer >= 0 && layer < depth
  })
  if (index > 0) moveGarment(w, item.id, index)
  return item
}

// Stage a complete look independently so a failed addition cannot alter a project.
export function makeLook({ids}: {ids: string[]}, body?: unknown) {
  const state: OutfitState & {wardrobe: import('../types/state.ts').Wardrobe} = {look: {}, wardrobe: createWardrobe()}
  for (const id of ids) addGarmentPreset(state, id)
  for (const item of state.wardrobe.items) {
    if (item.preset === 'tights') dyeNightTights(item, ids, body as Parameters<typeof dyeNightTights>[2])
    if (item.type === 'crossChain' && ids.includes('laceTie'))
      Object.assign(item.regions.whole.fit, {offset: 0, fine: true})
    if (item.type === 'lockChain' && ids.includes('tourTee')) item.regions.whole.fit.offset = 40
  }
  return state.wardrobe
}

/** A preset that is another version of its type: other measurements, colors or cloth. */
function applyVariant(item: GarmentItem, variant: NightVariant) {
  for (const [region, {fit, fabric, material}] of Object.entries(variant)) {
    Object.assign(item.regions[region].fit, fit)
    if (fabric) setFabric(item, region, fabric)
    for (const [key, value] of Object.entries(material ?? {})) editRegion(item, region, 'material', key, value)
  }
  item.region = 'whole'
}

function configure(item: GarmentItem, kind: string | undefined, knitVersion: number | ((key: string) => unknown) = 2) {
  const variant = kind && nightDesigns[item.type]?.variants?.[kind]
  if (variant) applyVariant(item, variant)
  else if (kind === 'knitTuck') item.regions.whole.fit.height = 100
  else if (kind === 'plaidInk') nightDesigns.plaidMini.inkPlaid(item)
  // exhuman: the plain tee reaches the hips instead of cropping above the waist.
  else if (kind === 'plainTee') item.regions.whole.fit.length = 150
  else if (kind === 'garter') {
    setFabric(item, 'whole', 'satin')
    editRegion(item, 'whole', 'material', 'shader', 'woven')
    editRegion(item, 'whole', 'material', 'color', '#b1b2b0')
    const {band, bow} = item.regions
    band.fit.height = 100
    Object.assign(band.contact, {width: 16, ratio: 78, stiffness: 105, depth: 1.5, bulge: 65})
    Object.assign(bow.fit, {fan: true, turn: 10})
    item.region = 'whole'
  } else if (kind === 'tights' || kind === 'opaqueTights') {
    item.damageProfile = 'staged'
    applySheerKnit(item, knitVersion as never)
    item.regions.band.fit.highTop = true
    item.regions.band.contact.enabled = false
    if (kind === 'opaqueTights') dyeOpaqueTights(item)
    item.region = 'leg'
  } else if (kind === 'pleats') {
    applyKnifePleats(item)
    editRegion(item, 'whole', 'material', 'color', '#6d8356')
    editRegion(item, 'whole', 'material', 'weaveTiling', 14.5)
  }
}

// Keep Reset tied to the design after renaming, duplicating or reopening it.
// Legacy garments without a preset still use their original template defaults.
export function presetRegions(item: GarmentItem) {
  if (item.accessory) return createGarment(item.type, {id: item.id, accessory: item.accessory}).regions
  if (findPreset(item.preset)?.type !== item.type) return
  const base = createGarment(item.type, {id: item.id})
  // A reset retains each region's chosen response, including legacy tights.
  configure(base, item.preset, key => item.regions[key].material.knitVersion ?? 1)
  return base.regions
}
