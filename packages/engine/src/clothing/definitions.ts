import type {AccessoryDesign, CoverFlags, CoverLook, GarmentTemplate} from '../types/garments.ts'
import type {GarmentItem} from '../types/state.ts'
import {nightPresets} from '../content/night.ts'
import silver from '../content/silver-jewelry.json' with {type: 'json'}
import {accessoryPackage} from '../content/accessories.ts'

// Built-ins are shared by the inspector, wardrobe reader and motion workers.
// Keep constructors and mutable state out of these declarations.
const knitRegions = Object.freeze(['whole', 'leg', 'heel', 'toe'])
const none = Object.freeze([])

// Preserve the template IDs used by projects from before package support.
export const includedAccessories = accessoryPackage(silver)
export const jewelry: Record<string, AccessoryDesign> = Object.fromEntries(
  includedAccessories.designs.map(d => [d.id, d]),
)
// The tailored NeDO solver samples sewn panel grids and their attached
// trim. Only pass types for which that transfer has been authored.
export const usesPulloverGrid = (type: string): boolean => type === 'knitCrew' || type === 'hoodie'
export const isPullover = (type: string): boolean => type === 'sweater' || usesPulloverGrid(type)
const nightTemplates = nightPresets
  .filter(({id, type}) => id === type)
  .map(({type, name, slot}) => {
    const coverage =
      slot === 'top' || slot === 'base'
        ? 'meshTop'
        : slot === 'bottom'
          ? 'meshShorts'
          : slot === 'dress'
            ? 'dress'
            : undefined
    const cut = isPullover(type) ? {fitted: true} : {stretchFit: true}
    return [type, {name, slot, coverage, surface: 'tailored', ...cut, fabric: 'woven'}]
  })
export const templates: Record<string, GarmentTemplate> = {
  buttonClip: {name: 'Button hair clip', surface: 'jewelry', fabric: 'woven', side: 'left', authored: true},
  ...Object.fromEntries(nightTemplates),
  accessory: {name: 'Accessory', surface: 'jewelry', fabric: 'woven'},
  ...Object.fromEntries(
    Object.entries(jewelry).map(([key, design]) => [key, {...design, surface: 'jewelry', fabric: 'woven'}]),
  ),
  sandTop: {name: 'Sand crop top', fabric: 'jersey', surface: 'tailored', stretchFit: true, coverage: 'meshTop'},
  sandShorts: {
    name: 'Sand track shorts',
    fabric: 'jersey',
    surface: 'tailored',
    stretchFit: true,
    coverage: 'meshShorts',
  },
  stocking: {
    name: 'Sheer stockings',
    fabric: 'hosiery',
    surface: 'fitted',
    side: 'both',
    coverage: 'fittedStockings',
    contact: 'band',
    damage: knitRegions,
  },
  ribbon: {name: 'Satin ribbon', fabric: 'satin', surface: 'fitted', side: 'left', contact: 'band', slide: true},
  skirt: {name: 'Flared skirt', fabric: 'woven', surface: 'loose', color: '#49465a'},
  shirt: {name: 'Sleeveless top', fabric: 'jersey', surface: 'loose', color: '#c0b2a5'},
  dress: {name: 'Dress', fabric: 'satin', surface: 'loose', color: '#703e53'},
  sweater: {name: 'Foldover sweater', fabric: 'wool', surface: 'tailored', fitted: true, coverage: 'meshTop'},
  jacket: {name: 'Ribbon jacket', fabric: 'woven', surface: 'tailored', fitted: true, coverage: 'meshTop'},
  suntunic: {name: 'Sunburst tunic', fabric: 'satin', surface: 'couture', draped: true, contact: 'belt'},
  sunveil: {name: 'Ruby veil & mantle', fabric: 'satin', surface: 'couture', draped: true},
  custom: {name: 'New pattern', fabric: 'woven', surface: 'loose'},
}

export const damageHold = Object.freeze({
  key: 'hold',
  label: 'Hold time',
  type: 'number',
  unit: 's',
  min: 0.1,
  max: 10,
  step: 0.05,
  default: 1,
})

function definition(item: GarmentItem | null | undefined) {
  if (item && Object.hasOwn(templates, item.type)) return templates[item.type]
}

// Couture owns its cut. Other garments with an authored pattern use the loose solver.
export function surfaceFamily(item: GarmentItem | null | undefined): string | undefined {
  const family = definition(item)?.surface
  return item?.pattern && family !== 'couture' ? 'loose' : family
}

const closedShoes = new Set([
  'boots',
  'buckles',
  'strider',
  'highTops',
  'canvasLow',
  'lowSneakers',
  'laceShoes',
  'loafers',
  'ankleBoots',
])
export function underLayer<L extends CoverLook>(look: L, items: GarmentItem[]): L {
  // Preview frames can reuse the last rendered appearance.
  if (look.hairCover || look.closedFootwear) {
    look = {...look}
    delete look.hairCover
    delete look.closedFootwear
  }
  if (look.clothing === false) return look
  const flags: CoverFlags = {meshTop: false, meshShorts: false, fittedStockings: false}
  for (const item of items) {
    if (!item.visible) continue
    if (
      closedShoes.has(item.type) &&
      item.regions?.whole &&
      Object.values(item.regions).every(r => r.material?.opacity === 1)
    )
      flags.closedFootwear = true
    if (item.type === 'beanie') flags.hairCover = item.regions?.whole?.fit
    const key = definition(item)?.coverage
    if (key === 'dress') flags.meshTop = flags.meshShorts = true
    else if (key) flags[key] = true
  }
  if (!flags.meshTop && !flags.meshShorts && !flags.fittedStockings && !flags.hairCover && !flags.closedFootwear)
    return look
  return {...look, ...flags, stockings: flags.fittedStockings ? 0 : look.stockings}
}

export function contactRegion(item: GarmentItem): string | undefined {
  if (surfaceFamily(item) === 'loose') return 'whole'
  const key = definition(item)?.contact
  if (key === 'band' && item.side === 'both' && item.regions?.band?.fit?.highTop) return
  return key
}

export function supportsContact(item: GarmentItem, region: string | null | undefined): boolean {
  return !!region && region === contactRegion(item)
}

export function damageRegions(item: GarmentItem | null | undefined): readonly string[] {
  return definition(item)?.damage ?? none
}

// Eligibility describes the cut. Gesture state, visibility, local damage
// switches and open holes are checked by the live tools at the actual hit.
export function supportsTool(item: GarmentItem | null | undefined, tool: string, region = 'whole'): boolean {
  const template = definition(item)
  if (!template || (item!.regions && !Object.hasOwn(item!.regions, region))) return false
  if (template.surface === 'jewelry') return tool === 'select'
  switch (tool) {
    case 'select':
    case 'pull':
    case 'pin':
      return true
    case 'slide':
      return !!template.slide
    case 'tear':
    case 'repair':
      return damageRegions(item).includes(region)
    default:
      return false
  }
}

// A base and its outer piece can be dressed in either order. Retain hidden
// alternatives and their edits instead of deleting the displaced layers.
const legacySlots: Record<string, string> = {
  sandTop: 'top',
  sweater: 'top',
  jacket: 'top',
  skirt: 'bottom',
  sandShorts: 'bottom',
}
export const garmentSlot = (type: string): string | undefined => templates[type]?.slot ?? legacySlots[type]
export const isTop = (item: Pick<GarmentItem, 'type'>): boolean => ['top', 'base'].includes(garmentSlot(item.type)!)
export function conflicts(a: string, b: string): boolean {
  if (!templates[a]?.slot && !templates[b]?.slot) return false
  const x = garmentSlot(a),
    y = garmentSlot(b)
  if (!x || !y) return false
  if (x === y) return true
  if (x === 'dress' || y === 'dress') {
    const other = x === 'dress' ? y : x
    return other === 'top' || other === 'bottom' || (other === 'base' && ![a, b].includes('plaidDress'))
  }
  if (x === 'base' || y === 'base') return (x === 'top' || y === 'top') && ![a, b].includes('tourTee')
  return false
}
