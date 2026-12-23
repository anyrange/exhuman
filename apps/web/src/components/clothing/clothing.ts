import type {CatalogRow, CommandOutput, WornGarment} from '@exhuman/contracts'
import type {Swatch} from '~/components/inspector/ColorRow'
import {humanize} from '~/components/inspector/numbers'
import type {Values} from '~/components/inspector/touched'

export type Wardrobe = CommandOutput<'clothing.list'>
export type Garment = CatalogRow<'garments'>
export type Look = CatalogRow<'looks'>

export const CATEGORIES = ['Tops', 'Bottoms', 'Dresses', 'Shoes', 'Accessories'] as const
export type Category = (typeof CATEGORIES)[number]

const SLOT_CATEGORY: Readonly<Record<string, Category>> = {
  coat: 'Tops',
  base: 'Tops',
  top: 'Tops',
  bottom: 'Bottoms',
  stocking: 'Bottoms',
  dress: 'Dresses',
  feet: 'Shoes',
}

const TYPE_SLOT: Readonly<Record<string, string>> = {
  sandTop: 'top',
  sweater: 'top',
  jacket: 'top',
  skirt: 'bottom',
  sandShorts: 'bottom',
  stocking: 'stocking',
  ribbon: 'ribbon',
}

type Cut = Pick<Garment, 'id' | 'name' | 'type' | 'slot' | 'accessory'>

export const slotOf = (garment: Pick<Cut, 'type' | 'slot'>) => garment.slot ?? TYPE_SLOT[garment.type]

export const categoryOf = (garment: Cut): Category => SLOT_CATEGORY[slotOf(garment) ?? ''] ?? 'Accessories'

export const FLATS = [
  'tee',
  'longSleeve',
  'coat',
  'dress',
  'skirt',
  'shorts',
  'trousers',
  'tights',
  'shoe',
  'boot',
  'cap',
  'glasses',
  'necklace',
  'belt',
  'ring',
  'band',
  'button',
] as const
export type Flat = (typeof FLATS)[number]

const SLOT_FLAT: Readonly<Record<string, Flat>> = {
  coat: 'coat',
  dress: 'dress',
  stocking: 'tights',
  feet: 'shoe',
  hat: 'cap',
  eyes: 'glasses',
  neck: 'necklace',
  collar: 'band',
  belt: 'belt',
  ribbon: 'band',
}

export const flatOf = (garment: Cut): Flat => {
  const words = `${garment.id} ${garment.name} ${garment.type}`.toLowerCase()
  switch (slotOf(garment)) {
    case 'top':
    case 'base':
      if (/long/.test(words)) return 'longSleeve'
      if (/t-?shirt|tee\b/.test(words)) return 'tee'
      return /hood|sweat|knit|shirt|base|mesh/.test(words) ? 'longSleeve' : 'tee'
    case 'bottom':
      return /skirt|pleat|mini/.test(words) ? 'skirt' : /short|cut-?off/.test(words) ? 'shorts' : 'trousers'
    case 'feet':
      return /boot/.test(words) ? 'boot' : 'shoe'
    default:
      return SLOT_FLAT[slotOf(garment) ?? ''] ?? (/clip/.test(words) ? 'button' : /ring/.test(words) ? 'ring' : 'band')
  }
}

export const garmentOf = (
  item: Pick<WornGarment, 'preset' | 'type' | 'name'>,
  catalog: ReadonlyArray<Garment>,
): Garment => {
  const known =
    catalog.find(garment => garment.id === item.preset) ?? catalog.find(garment => garment.type === item.type)
  return (
    known ?? {
      id: item.preset ?? item.type,
      name: item.name,
      type: item.type,
      slot: null,
      accessory: false,
      picture: null,
    }
  )
}

export const filterGarments = (garments: ReadonlyArray<Garment>, search: string, category: Category | 'All') => {
  const needle = search.trim().toLowerCase()
  return garments.filter(
    garment =>
      (category === 'All' || categoryOf(garment) === category) &&
      `${garment.name} ${garment.type} ${garment.id}`.toLowerCase().includes(needle),
  )
}

export const byCategory = (garments: ReadonlyArray<Garment>) =>
  CATEGORIES.flatMap(category => {
    const own = garments.filter(garment => categoryOf(garment) === category)
    return own.length === 0 ? [] : [{category, garments: own}]
  })

export const wornLook = (items: ReadonlyArray<WornGarment>, looks: ReadonlyArray<Look>): Look | undefined => {
  const worn = new Set(items.map(item => item.preset))
  return looks.find(
    look => look.garments.length === items.length && items.length > 0 && look.garments.every(id => worn.has(id)),
  )
}

interface FitSpec {
  readonly label: string
  readonly unit: string
  readonly neutral?: number
  readonly range?: readonly [number, number]
}

const FIT: Readonly<Record<string, FitSpec>> = {
  ease: {label: 'Ease', unit: '%', neutral: 0},
  length: {label: 'Length', unit: '%', neutral: 100},
  offset: {label: 'Clearance from skin', unit: 'mm'},
  stretch: {label: 'Stretch', unit: '%', neutral: 100},
  height: {label: 'Height', unit: '%'},
  tilt: {label: 'Tilt', unit: '°', neutral: 0},
  scale: {label: 'Size', unit: '%', neutral: 100},
  around: {label: 'Around the head', unit: '°'},
  slim: {label: 'Slim fit', unit: '%', neutral: 0},
  turn: {label: 'Rotation', unit: '°', neutral: 0},
  thickness: {label: 'Metal thickness', unit: 'mm'},
  clearance: {label: 'Clearance', unit: 'mm'},
  waistHeight: {label: 'Waist height', unit: 'mm', neutral: 0},
  thighEase: {label: 'Thigh ease', unit: 'mm'},
  kneeEase: {label: 'Knee ease', unit: 'mm'},
  hem: {label: 'Leg opening', unit: 'mm'},
  break: {label: 'Break', unit: 'mm'},
  pleat: {label: 'Front pleats', unit: 'mm'},
  press: {label: 'Pressed crease', unit: '%'},
  shoe: {label: 'Room for shoes', unit: 'mm'},
  hipEase: {label: 'Hip ease', unit: 'mm'},
  turnUp: {label: 'Turned hem', unit: 'mm'},
  chestEase: {label: 'Chest ease', unit: 'mm'},
  waistEase: {label: 'Waist ease', unit: 'mm'},
  sleeve: {label: 'Sleeve length', unit: '%'},
  sleeveEase: {label: 'Sleeve ease', unit: 'mm'},
  wrist: {label: 'Sleeve opening', unit: 'mm'},
  neckWidth: {label: 'Neck width', unit: 'mm'},
  neckDrop: {label: 'Neck depth', unit: 'mm'},
  flare: {label: 'Flare', unit: '%'},
  pleats: {label: 'Pleats', unit: ''},
  tucked: {label: 'Tucked in', unit: ''},
  roundness: {label: 'Roundness', unit: '%', range: [0, 100]},
  bandShadow: {label: 'Band shadow', unit: '%', range: [0, 100]},
  inclination: {label: 'Band tilt', unit: '°', neutral: 0, range: [-15, 15]},
  autoSize: {label: 'Follow body size', unit: ''},
  highTop: {label: 'High top', unit: ''},
}

const stepFor = (key: string, [min, max]: readonly [number, number]) =>
  max - min <= 10 ? 0.05 : key === 'offset' || key === 'tilt' ? 0.5 : 1

export interface FitSlider {
  readonly key: string
  readonly label: string
  readonly unit: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly neutral: number | undefined
}

export interface FitSwitch {
  readonly key: string
  readonly label: string
  readonly value: boolean
}

export const fitControls = (
  fit: Readonly<Record<string, string | number | boolean>>,
  ranges: Wardrobe['fitRanges'] = {},
) => {
  const sliders: Array<FitSlider> = []
  const switches: Array<FitSwitch> = []
  for (const [key, value] of Object.entries(fit)) {
    const spec = FIT[key]
    const label = spec?.label ?? humanize(key)
    if (typeof value === 'boolean') switches.push({key, label, value})
    if (typeof value !== 'number') continue
    const range = ranges[key] ?? spec?.range ?? [Math.min(0, value), Math.max(100, value)]
    sliders.push({
      key,
      label,
      unit: spec?.unit ?? '',
      value,
      min: range[0],
      max: range[1],
      step: stepFor(key, range),
      neutral: spec?.neutral,
    })
  }
  return {sliders, switches}
}

export const regionColor = (item: WornGarment, region: string): string | null => {
  const color = item.detail?.[region]?.material.color
  return typeof color === 'string' ? color : region === 'whole' ? item.color : null
}

export const regionFabric = (item: WornGarment, region: string): string | null =>
  item.detail?.[region]?.fabric ?? (region === 'whole' ? item.fabric : null)

export const regionLabel = (region: string) => (region === 'whole' ? 'All parts' : humanize(region))

const SETTLING_UNAVAILABLE = 'Settling unavailable'

export const fitStatus = (item: Pick<WornGarment, 'visible' | 'fit'>, shown: boolean): string | undefined => {
  const {fit} = item
  if (fit === null || fit === '') return undefined
  const active = shown && item.visible
  if (fit === 'Fit unavailable' || fit === 'Companion' || fit === SETTLING_UNAVAILABLE) {
    return active ? SETTLING_UNAVAILABLE : undefined
  }
  if (!active && (fit === 'Waiting' || fit === 'Settling…')) return undefined
  return fit
}

export const fitNote = (status: string | undefined): string | undefined =>
  status === SETTLING_UNAVAILABLE ? 'Cloth settling is unavailable here; using the authored fit.' : undefined

export const clothingValues = (wardrobe: Wardrobe): Values => ({
  shown: wardrobe.shown,
  ...Object.fromEntries(
    wardrobe.items.flatMap(item => [
      [`${item.id}/worn`, true] as const,
      [`${item.id}/visible`, item.visible] as const,
      ...item.regions.flatMap(region => [
        [`${item.id}/${region}/color`, regionColor(item, region)] as const,
        [`${item.id}/${region}/fabric`, regionFabric(item, region)] as const,
        ...Object.entries(item.detail?.[region]?.fit ?? {}).map(
          ([key, value]) => [`${item.id}/${region}/fit.${key}`, value] as const,
        ),
      ]),
    ]),
  ),
})

export const changedItems = (keys: ReadonlyArray<string>, items: ReadonlyArray<WornGarment>): ReadonlyArray<string> => {
  const known = new Set(items.map(item => item.id))
  const removed = new Set(keys.filter(key => key.endsWith('/worn')).map(key => key.split('/')[0] ?? ''))
  const gone = [...removed].filter(id => !known.has(id)).length
  return [
    ...(keys.includes('shown') ? ['show clothing'] : []),
    ...items.filter(item => keys.some(key => key.startsWith(`${item.id}/`))).map(item => item.name),
    ...(gone > 0 ? [`${gone} removed`] : []),
  ]
}

export const DYES: ReadonlyArray<Swatch> = [
  {color: '#1c1d20', name: 'Black'},
  {color: '#4b5056', name: 'Charcoal'},
  {color: '#9aa0a3', name: 'Ash'},
  {color: '#f0ece3', name: 'Ivory'},
  {color: '#d4b48c', name: 'Sand'},
  {color: '#8a5a3c', name: 'Tan'},
  {color: '#4a2f24', name: 'Espresso'},
  {color: '#5d6b46', name: 'Moss'},
  {color: '#24503f', name: 'Bottle green'},
  {color: '#2c4a6b', name: 'Indigo'},
  {color: '#7fa3bd', name: 'Washed blue'},
  {color: '#5b3c6e', name: 'Plum'},
  {color: '#8e2f3c', name: 'Wine'},
  {color: '#c4553d', name: 'Rust'},
  {color: '#e0a33a', name: 'Mustard'},
  {color: '#d99aa5', name: 'Rose'},
]
