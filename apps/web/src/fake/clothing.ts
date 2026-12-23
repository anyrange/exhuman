import {FIT_RANGES, InvalidInput} from '@exhuman/contracts'
import type {Handlers, PresetName} from './document'

type Value = number | string | boolean

interface FakeRegion {
  fabric: string
  fit: Record<string, Value>
  material: {color: string; [key: string]: Value}
}

interface FakeGarment {
  id: string
  preset: string
  name: string
  type: string
  visible: boolean
  settled: boolean
  regions: Record<string, FakeRegion>
}

export interface FakeWardrobe {
  shown: boolean
  items: Array<FakeGarment>
}

interface Part {
  readonly fit?: Record<string, Value>
  readonly color?: string
  readonly fabric?: string
}

interface Preset {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly slot: string | null
  readonly accessory?: boolean
  readonly fabric: string
  readonly color: string
  readonly fit?: Record<string, Value>
  readonly parts?: Record<string, Part>
}

const CLOTH_FIT = {ease: 0, length: 100, offset: 3}

const PRESETS: ReadonlyArray<Preset> = [
  {
    id: 'tee',
    name: 'Cotton tee',
    type: 'tee',
    slot: 'top',
    fabric: 'jersey',
    color: '#b98f6a',
    parts: {
      sleeves: {fit: {length: 100, ease: 0}},
      collar: {fit: {height: 40}, color: '#a37a57'},
      hem: {},
    },
  },
  {
    id: 'wrapShirt',
    name: 'Wrap shirt',
    type: 'wrapShirt',
    slot: 'top',
    fabric: 'woven',
    color: '#d8cfc0',
    parts: {sleeves: {fit: {length: 100}}, tie: {}},
  },
  {
    id: 'sweater',
    name: 'Foldover sweater',
    type: 'sweater',
    slot: null,
    fabric: 'wool',
    color: '#7a7f84',
    fit: {ease: 0, length: 100, offset: 14},
    parts: {
      bodice: {},
      neckline: {fit: {height: 100, tilt: 12}},
      sleeves: {fit: {ease: 0, length: 100}},
      cuffs: {fit: {length: 100}, color: '#4b5056'},
    },
  },
  {
    id: 'fieldCoat',
    name: 'Field coat',
    type: 'fieldCoat',
    slot: 'coat',
    fabric: 'denim',
    color: '#4d5a45',
    parts: {lining: {fabric: 'satin', color: '#8c6a3f'}, buttons: {color: '#c8b48a'}},
  },
  {
    id: 'ribBase',
    name: 'Ribbed base layer',
    type: 'ribBase',
    slot: 'base',
    fabric: 'rib',
    color: '#2c2e31',
    parts: {sleeves: {fit: {length: 100}}},
  },
  {
    id: 'trackShorts',
    name: 'Track shorts',
    type: 'trackShorts',
    slot: 'bottom',
    fabric: 'jersey',
    color: '#a87852',
    parts: {waistband: {fit: {height: 50}}, binding: {color: '#e2c3a4'}},
  },
  {
    id: 'wideTrousers',
    name: 'Wide trousers',
    type: 'wideTrousers',
    slot: 'bottom',
    fabric: 'woven',
    color: '#39424d',
    parts: {waistband: {fit: {height: 60}}},
  },
  {
    id: 'pleats',
    name: 'Pleated skirt',
    type: 'skirt',
    slot: null,
    fabric: 'woven',
    color: '#6d8356',
    fit: {ease: 0, length: 100, offset: 3, autoSize: true},
  },
  {
    id: 'tights',
    name: 'Sheer tights',
    type: 'stocking',
    slot: null,
    fabric: 'hosiery',
    color: '#1d1917',
    fit: {stretch: 100, offset: 0.4},
    parts: {
      band: {fabric: 'rib', fit: {height: 54, tilt: 0, highTop: true}},
      leg: {},
      toe: {},
    },
  },
  {
    id: 'slipDress',
    name: 'Slip dress',
    type: 'slipDress',
    slot: 'dress',
    fabric: 'satin',
    color: '#6b2f3c',
    parts: {straps: {}, hem: {fabric: 'lace'}},
  },
  {
    id: 'sneakers',
    name: 'Court sneakers',
    type: 'sneakers',
    slot: 'feet',
    fabric: 'leather',
    color: '#e6e3dc',
    fit: {offset: 2},
    parts: {sole: {color: '#f4f1ea'}, laces: {}},
  },
  {
    id: 'ankleBoots',
    name: 'Ankle boots',
    type: 'ankleBoots',
    slot: 'feet',
    fabric: 'leather',
    color: '#231d1a',
    fit: {offset: 2},
    parts: {sole: {}, hardware: {color: '#9a9a98'}},
  },
  {
    id: 'knitCap',
    name: 'Knit cap',
    type: 'knitCap',
    slot: 'hat',
    fabric: 'wool',
    color: '#8a3b2e',
    fit: {height: 30, tilt: 0},
  },
  {
    id: 'roundGlasses',
    name: 'Round glasses',
    type: 'roundGlasses',
    slot: 'eyes',
    fabric: 'leather',
    color: '#17110e',
    fit: {offset: 4, scale: 100},
    parts: {lenses: {color: '#33424c'}},
  },
  {
    id: 'cordNecklace',
    name: 'Cord necklace',
    type: 'cordNecklace',
    slot: 'neck',
    fabric: 'woven',
    color: '#c9b27c',
    fit: {offset: 2, length: 100},
  },
  {
    id: 'wideBelt',
    name: 'Wide belt',
    type: 'wideBelt',
    slot: 'belt',
    fabric: 'leather',
    color: '#4a3222',
    fit: {height: 50},
    parts: {buckle: {color: '#b7a67a'}},
  },
  {
    id: 'bandRing',
    name: 'Band ring',
    type: 'bandRing',
    slot: null,
    accessory: true,
    fabric: 'woven',
    color: '#c4c6c8',
    fit: {height: 40, scale: 100, thickness: 1.2, clearance: 0.2},
  },
]

const LOOKS = [
  {
    id: 'errand',
    name: 'Errand',
    garments: ['ankleBoots', 'wideTrousers', 'ribBase', 'fieldCoat'],
  },
  {
    id: 'evening',
    name: 'Evening',
    garments: ['tights', 'ankleBoots', 'cordNecklace', 'slipDress'],
  },
  {
    id: 'studio',
    name: 'Studio',
    garments: ['sneakers', 'pleats', 'roundGlasses', 'knitCap', 'sweater'],
  },
]

const FABRICS = ['wool', 'woven', 'jersey', 'denim', 'satin', 'leather', 'lace', 'rib', 'hosiery']

const LEGACY_SLOTS: Record<string, string> = {
  sweater: 'top',
  skirt: 'bottom',
  stocking: 'stocking',
}
const OUTSIDE_IN = [
  'eyes',
  'hat',
  'neck',
  'belt',
  'jewelry',
  'coat',
  'feet',
  'dress',
  'top',
  'bottom',
  'base',
  'stocking',
]

const presetById = new Map(PRESETS.map(preset => [preset.id, preset]))
const slotOf = (id: string) => {
  const preset = presetById.get(id)
  return preset?.slot ?? LEGACY_SLOTS[preset?.type ?? ''] ?? 'jewelry'
}

const conflicts = (a: string, b: string) => {
  if (a === 'jewelry' || b === 'jewelry') return false
  if (a === b) return true
  const pair = new Set([a, b])
  return pair.has('dress') && (pair.has('top') || pair.has('bottom'))
}

let counter = 0
/** What the engine would let hang. */
const LOOSE = new Set(['wrapShirt', 'sweater', 'fieldCoat', 'wideTrousers', 'skirt', 'slipDress'])

const create = (preset: Preset): FakeGarment => {
  counter += 1
  const region = (part: Part): FakeRegion => ({
    fabric: part.fabric ?? preset.fabric,
    fit: {...part.fit},
    material: {color: part.color ?? preset.color, roughness: 0.7},
  })
  return {
    id: `${preset.id}-${counter.toString(16).padStart(4, '0')}`,
    preset: preset.id,
    name: preset.name,
    type: preset.type,
    visible: true,
    settled: false,
    regions: {
      whole: region({fit: preset.fit ?? CLOTH_FIT}),
      ...Object.fromEntries(Object.entries(preset.parts ?? {}).map(([name, part]) => [name, region(part)])),
    },
  }
}

const addTo = (wardrobe: FakeWardrobe, preset: Preset) => {
  const item = create(preset)
  const slot = slotOf(preset.id)
  const hidden = wardrobe.items.filter(other => other.visible && conflicts(slot, slotOf(other.preset)))
  for (const other of hidden) other.visible = false
  const depth = OUTSIDE_IN.indexOf(slot)
  const before = wardrobe.items.filter(other => OUTSIDE_IN.indexOf(slotOf(other.preset)) < depth)
  const after = wardrobe.items.filter(other => !before.includes(other))
  wardrobe.items = [...before, item, ...after]
  wardrobe.shown = true
  return {item, hidden}
}

const wear = (ids: ReadonlyArray<string>): FakeWardrobe => {
  const wardrobe: FakeWardrobe = {shown: true, items: []}
  for (const id of ids) {
    const preset = presetById.get(id)
    if (preset !== undefined) addTo(wardrobe, preset)
  }
  return wardrobe
}

export const initialWardrobe = (preset: PresetName) => wear(preset === 'asian' ? ['trackShorts', 'tee'] : [])

const COVERING = {
  top: ['coat', 'top', 'dress', 'base'],
  bottom: ['bottom', 'dress'],
}

export const wornOn = (wardrobe: FakeWardrobe, area: keyof typeof COVERING) =>
  wardrobe.shown ? wardrobe.items.find(item => item.visible && COVERING[area].includes(slotOf(item.preset))) : undefined

const reject = (command: string, path: string, reason: string, hint?: string) =>
  new InvalidInput({
    reason,
    command,
    issues: [{path, message: reason}],
    ...(hint !== undefined ? {hint} : {}),
  })

const loose = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

const find = (wardrobe: FakeWardrobe, command: string, ref: string) => {
  const item =
    wardrobe.items.find(entry => entry.id === ref) ??
    wardrobe.items.find(entry => [entry.preset, entry.name, entry.type].some(name => loose(name) === loose(ref)))
  if (item === undefined) {
    throw reject(command, 'garment', `No garment "${ref}" in the outfit.`, 'See clothing.list for the ids.')
  }
  return item
}

const regionOf = (item: FakeGarment, command: string, name: string) => {
  const region = item.regions[name]
  if (region === undefined) {
    throw reject(
      command,
      'region',
      `Region "${name}" not on ${item.name}. Regions: ${Object.keys(item.regions).join(', ')}`,
    )
  }
  return region
}

const isRanged = (key: string): key is keyof typeof FIT_RANGES => key in FIT_RANGES

const clampFit = (key: string, value: Value): Value => {
  if (typeof value !== 'number' || !isRanged(key)) return value
  const [min, max] = FIT_RANGES[key]
  return Math.min(max, Math.max(min, value))
}

export const clothingHandlers = {
  'clothing.list': ({state: {wardrobe}}, input) => ({
    shown: wardrobe.shown,
    items: wardrobe.items.map(item => ({
      id: item.id,
      name: item.name,
      type: item.type,
      preset: item.preset,
      visible: item.visible,
      color: item.regions.whole?.material.color ?? null,
      fabric: item.regions.whole?.fabric ?? null,
      regions: Object.keys(item.regions),
      fit: item.settled ? 'Settled' : null,
      ...(LOOSE.has(item.type) ? {loose: true} : {}),
      ...(input.regions ? {detail: item.regions} : {}),
    })),
    ...(input.regions ? {fitRanges: FIT_RANGES} : {}),
  }),
  'clothing.add': ({state: {wardrobe}}, input) => {
    const preset = PRESETS.find(
      entry => loose(entry.id) === loose(input.garment) || loose(entry.name) === loose(input.garment),
    )
    if (preset === undefined) {
      throw reject(
        'clothing.add',
        'garment',
        `Unknown garment "${input.garment}".`,
        'See catalog.list garments for the ids.',
      )
    }
    const {item, hidden} = addTo(wardrobe, preset)
    if (input.color !== undefined) {
      for (const region of Object.values(item.regions)) region.material.color = input.color
    }
    return {
      id: item.id,
      name: item.name,
      type: item.type,
      color: item.regions.whole?.material.color ?? null,
      hidden: hidden.map(other => other.name),
    }
  },
  'clothing.look': ({state}, input) => {
    const look = LOOKS.find(entry => entry.id === input.look.toLowerCase())
    if (look === undefined) {
      throw reject(
        'clothing.look',
        'look',
        `Unknown look "${input.look}". Valid: ${LOOKS.map(entry => entry.id).join(', ')}`,
      )
    }
    state.wardrobe = wear(look.garments)
    return {look: look.name, items: state.wardrobe.items.map(item => item.name)}
  },
  'clothing.remove': ({state: {wardrobe}}, input) => {
    const targets = input.garment === 'all' ? wardrobe.items : [find(wardrobe, 'clothing.remove', input.garment)]
    wardrobe.items = wardrobe.items.filter(item => !targets.includes(item))
    return {removed: targets.map(item => item.name), remaining: wardrobe.items.length}
  },
  'clothing.dye': ({state: {wardrobe}}, input) => {
    const item = find(wardrobe, 'clothing.dye', input.garment)
    const region = regionOf(item, 'clothing.dye', input.region)
    const targets = input.region === 'whole' ? Object.values(item.regions) : [region]
    for (const target of targets) target.material.color = input.color
    return {id: item.id, region: input.region, color: input.color}
  },
  'clothing.fit': ({state: {wardrobe}}, input) => {
    const item = find(wardrobe, 'clothing.fit', input.garment)
    const region = regionOf(item, 'clothing.fit', input.region)
    const group: Record<string, Value> =
      input.group === 'fit' ? region.fit : input.group === 'material' ? region.material : {}
    for (const key of Object.keys(input.values)) {
      if (!(key in group)) {
        throw reject(
          'clothing.fit',
          `values.${key}`,
          `${input.group}.${key} does not exist on ${input.region}. Available: ${Object.keys(group).join(', ')}`,
        )
      }
    }
    if (input.fabric !== undefined) {
      if (!FABRICS.includes(input.fabric)) {
        throw reject('clothing.fit', 'fabric', `Unknown fabric. Valid: ${FABRICS.join(', ')}`)
      }
      const targets = input.region === 'whole' ? Object.values(item.regions) : [region]
      for (const target of targets) target.fabric = input.fabric
    }
    for (const [key, value] of Object.entries(input.values)) group[key] = clampFit(key, value)
    return {
      id: item.id,
      region: input.region,
      fabric: region.fabric,
      values: Object.fromEntries(
        Object.keys(input.values).flatMap(key => {
          const value = group[key]
          return value === undefined ? [] : [[key, value]]
        }),
      ),
    }
  },
  'clothing.settle': ({state: {wardrobe}}, input) => {
    const loose = wardrobe.items.filter(item => item.visible && LOOSE.has(item.type))
    const targets = input.garment === 'all' ? loose : [find(wardrobe, 'clothing.settle', input.garment)]
    for (const item of targets) item.settled = !input.clear
    if (input.clear) return {settled: [], cleared: targets.map(item => item.name)}
    return {
      settled: targets.map(({id, name}) => ({id, name, seconds: 4.2, movedMm: 12.5, maxMm: 48.1, gapMm: 1.2})),
    }
  },
  'clothing.visible': ({state: {wardrobe}}, input) => {
    if (input.garment === 'all') wardrobe.shown = input.visible
    else {
      find(wardrobe, 'clothing.visible', input.garment).visible = input.visible
      if (input.visible) wardrobe.shown = true
    }
    return {
      shown: wardrobe.shown,
      items: wardrobe.items.map(({id, name, visible}) => ({id, name, visible})),
    }
  },
} satisfies Handlers

export const clothingCatalogs = {
  garments: PRESETS.map(({id, name, type, slot, accessory}) => ({
    id,
    name,
    type,
    slot,
    accessory: accessory === true,
    // No daemon serves pictures here: the drawings stand in.
    picture: null,
  })),
  looks: LOOKS.map(look => ({...look, picture: null})),
  fabrics: FABRICS.map(id => ({id})),
}
