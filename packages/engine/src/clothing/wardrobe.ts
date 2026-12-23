// Serializable design state includes explicit bakes. Live test pins and damage belong
// to the preview. A missing wardrobe keeps the original Style project intact.
import {nightDesigns} from './night.ts'
import {clipRegions} from './hair-clip-fit.ts'
import {trouserRanges} from './night/trouser-block.ts'
import {normalizeDrape} from './drape.ts'
import {settles} from './settle-garment.ts'
import {createPattern, normalizePattern} from './pattern.ts'
import {normalizeMaterial, shaderDefaults} from './shader-settings.ts'
import {normalizeZfab} from './wardrobe-zfab.ts'
import {fingers, toes} from '../extremities/controls.ts'
import {isBandStack, blankAccessory, readAccessory} from '../content/accessories.ts'
import {damageHold, damageRegions, templates, includedAccessories, jewelry} from './definitions.ts'
import {normalizeDamageBake, wardrobeVersion} from './damage-record.ts'
import type {FabricSwatch, GarmentOptions, RegionOptions} from '../types/wardrobe.ts'
import type {NightRegion} from '../types/night.ts'
import type {AccessoryDesign} from '../types/garments.ts'
import type {GarmentFit, GarmentItem, GarmentMaterial, GarmentRegion, ViewSide, Wardrobe} from '../types/state.ts'

export {templates}

// Relative stiffness controls for the browser preview. Weight in g/m²,
// thickness in mm. These are starting points, not calibrated textile tests.
function swatch(
  name: string,
  shader: string,
  weight: number,
  warp: number,
  weft: number,
  shear: number,
  bend: number,
  damping: number,
  friction: number,
  thickness: number,
): FabricSwatch {
  return {name, shader, physical: {weight, warp, weft, shear, bend, damping, friction, thickness, selfCollision: true}}
}
export const fabrics = {
  wool: swatch('Chunky wool', 'wool', 410, 67, 42, 32, 47, 56, 65, 5),
  woven: swatch('Cotton poplin', 'woven', 140, 89, 82, 40, 28, 26, 44, 1.5),
  jersey: swatch('Cotton jersey', 'jersey', 180, 65, 45, 23, 14, 35, 58, 1.8),
  denim: swatch('Denim', 'denim', 390, 97, 92, 75, 69, 43, 59, 2.5),
  satin: swatch('Silk satin', 'satin', 92, 86, 78, 23, 12, 22, 23, 1.1),
  velvet: swatch('Velvet', 'velvet', 300, 79, 73, 53, 38, 45, 74, 2.4),
  leather: swatch('Soft leather', 'leather', 560, 93, 85, 77, 76, 55, 64, 3),
  lace: swatch('Lace', 'lace', 80, 65, 59, 34, 18, 31, 51, 1),
  rib: swatch('Knitted elastic', 'rib', 225, 72, 48, 40, 26, 43, 72, 1.4),
  hosiery: swatch('Sheer nylon', 'hosiery', 32, 46, 31, 15, 7, 24, 38, 0.35),
  silk: swatch('Silk hosiery', 'silk', 50, 54, 38, 18, 8, 22, 27, 0.45),
}
// One layer of nylon also clears the covered foot detail (up to 0.28 mm).
export const stockingClearance = fabrics.hosiery.physical.thickness
const percent = [0, 100]
const ranges = {
  physical: {
    weight: [10, 1200],
    warp: percent,
    weft: percent,
    shear: percent,
    bend: percent,
    damping: percent,
    friction: percent,
    thickness: [0.1, 15],
  },
  fit: {
    thickness: [0.5, 4],
    roundness: percent,
    bandShadow: percent,
    clearance: [0, 5],
    ease: [-50, 100],
    length: [25, 250],
    offset: [0, 50],
    stretch: [25, 200],
    height: percent,
    tilt: [-18, 18],
    around: [0, 180],
    slim: percent,
    scale: [20, 220],
    turn: [-180, 180],
    inclination: [-15, 15],
  },
  contact: {
    width: [4, 80],
    ratio: [40, 150],
    stiffness: [0, 200],
    depth: [0, 15],
    bulge: percent,
    grip: percent,
    recovery: [0, 1000],
  },
  damage: {threshold: [101, 500], rate: [0.1, 50], hold: [damageHold.min, damageHold.max]},
}
const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object' && !Array.isArray(v)
const safeName = (value: unknown, other: string) =>
  typeof value === 'string' ? value.trim().slice(0, 80) || other : other
const safeId = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[A-Za-z0-9_-]{1,80}$/.test(id) &&
  !Object.hasOwn(Object.prototype, id) &&
  id !== 'prototype'
const read = (obj: unknown, key: unknown): unknown =>
  typeof key === 'string' && isRecord(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined
const newId = () => crypto.randomUUID()
const sides = ['both', 'left', 'right']
const maxItems = 32
const maxTextures = 24e6

// Allow the stocking welt to continue to the upper thigh, keeping
// the original 0–100 scale for existing fits and other garments.
export const maxBandHeight = (type: string) => (type === 'stocking' ? 140 : 100)
export const maxIndentation = (type: string, region: string | undefined) =>
  (type === 'skirt' && region === 'whole') || (type === 'suntunic' && region === 'belt') ? 25 : 15
function numeric(
  group: string,
  key: string,
  raw: unknown,
  fallback: number | boolean,
  type: string | undefined,
  region: string | undefined,
): number | boolean {
  if (typeof fallback === 'boolean') return typeof raw === 'boolean' ? raw : fallback
  if (!Number.isFinite(raw)) return fallback
  if (group === 'fit' && key === 'scale' && templates[type!]?.surface === 'jewelry' && type !== 'buttonClip')
    return Math.min(150, Math.max(40, raw as number))
  // Garments drafted in millimetres have ranges of their own.
  const own = type === 'trousers' ? (trouserRanges as Record<string, readonly number[]>) : nightDesigns[type!]?.ranges
  const drafted = group === 'fit' && own && Object.hasOwn(own, key) ? own[key] : undefined
  if (drafted) return Math.min(drafted[1], Math.max(drafted[0], raw as number))
  const [min, max] = (ranges as Record<string, Record<string, number[]>>)[group][key]
  const limit =
    group === 'fit' && key === 'height'
      ? maxBandHeight(type!)
      : group === 'contact' && key === 'depth'
        ? maxIndentation(type!, region)
        : max
  return Math.min(limit, Math.max(min, raw as number))
}
function region(
  name: string,
  fabric: string,
  {color, opacity, fit = {}, contact = {}, damage = {}}: RegionOptions = {},
): GarmentRegion {
  const f = (fabrics as Record<string, FabricSwatch>)[fabric]
  return {
    name,
    fabric,
    material: normalizeMaterial({color, opacity}, f.shader),
    physical: {...f.physical},
    fit,
    contact: {
      enabled: false,
      width: 25,
      ratio: 88,
      stiffness: 60,
      depth: 2.5,
      bulge: 35,
      grip: 68,
      recovery: 160,
      ...contact,
    },
    damage: {enabled: false, threshold: 150, rate: 4, ...damage},
  } as GarmentRegion
}
function baseRegions(type: string, design?: AccessoryDesign): Record<string, GarmentRegion> {
  const {fabric, color} = templates[type]
  if (templates[type].surface === 'jewelry' && !templates[type].authored) {
    const metal = region('Metal', fabric, {fit: {...design!.fit}})
    if (design!.digit) metal.fit.inclination ??= 0
    if (isBandStack(design!)) metal.fit.bandShadow ??= 0
    Object.assign(metal.material, design!.finish)
    return {whole: metal}
  }
  if (type === 'buttonClip' || Object.hasOwn(nightDesigns, type)) {
    const regions: Record<string, NightRegion> = type === 'buttonClip' ? clipRegions : nightDesigns[type].regions
    return Object.fromEntries(
      Object.entries(regions).map(([id, spec]) => {
        const part = region(spec.name, spec.fabric, {color: spec.color, fit: {...spec.fit}})
        if (spec.physical) Object.assign(part.physical, spec.physical)
        part.material = normalizeMaterial(spec.material, part.material)
        return [id, part]
      }),
    )
  }
  if (templates[type].stretchFit) {
    const piece = (name: string, fit: GarmentFit = {}, color = type === 'sandTop' ? '#d4a57b' : '#c99873') => {
      const r = region(name, 'jersey', {fit, color})
      Object.assign(r.material, {roughness: 0.68, weaveTiling: 15.2, weaveContrast: 0.042, weaveNormalStrength: 0.34})
      return r
    }
    const snaps = region('Metal snaps', 'woven', {color: '#cdbba2'})
    Object.assign(snaps.material, {metalness: 0.87, roughness: 0.28, weaveContrast: 0, weaveNormalStrength: 0})
    const base = {
      whole: piece('Whole', {ease: 0, offset: 3, length: 100}),
      jersey: piece('Body'),
      seams: piece('Seams', {}, type === 'sandTop' ? '#d1a279' : '#b88662'),
      snaps,
    }
    return type === 'sandTop'
      ? {
          ...base,
          sleeves: piece('Sleeves', {length: 100, ease: 0}),
          cuffs: piece('Cuffs', {length: 100}),
          hem: piece('Neck and hem', {}, '#cc9e79'),
        }
      : {...base, waistband: piece('Waistband', {height: 50}, '#bd8e6a'), binding: piece('Binding', {}, '#e7bf9f')}
  }
  if (templates[type].draped) {
    const panel = (
      name: string,
      color: string,
      roughness = 0.53,
      shader = 'satin',
      opacity = 1,
      fit: GarmentFit = {},
    ) => {
      const part = region(name, shader, {color, opacity, fit})
      Object.assign(part.material, {roughness, weaveContrast: 0.125, weaveTiling: 8})
      return part
    }
    const gold = panel('Gold piping', '#ffc260', 0.35, 'woven')
    gold.material.metalness = 0.62
    const jewel = panel('Sunstone', '#f09928', 0.23, 'woven')
    jewel.material.metalness = 0.35
    const whole = panel('Whole', '#78192c', 0.54, 'satin', 1, {length: 100, ease: 0})
    if (type === 'sunveil')
      return {
        whole,
        hood: panel('Head wrap', '#691125'),
        lining: panel('Under scarf', '#380d1b', 0.72, 'jersey'),
        veil: panel('Face veil', '#601326', 0.7, 'woven', 1, {height: 50, longWrap: false}),
        mantle: panel('Shoulder drape', '#7f152a', 0.71),
        wrap: panel('Crossed stole', '#670e21', 0.69),
        train: panel('Silk train', '#7e0e22', 0.6, 'satin', 0.95),
        chiffon: panel('Saffron chiffon', '#ee7b26', 0.64, 'woven', 0.31),
        gold,
        jewel,
      }
    return {
      whole,
      jersey: panel('Long sleeves', '#591025', 0.63, 'jersey'),
      shorts: panel('Fitted shorts', '#53101f', 0.64, 'jersey'),
      bodice: panel('Bodice', '#751026'),
      belt: panel('Waist cincher', '#4c0b1c', 0.46),
      gore: panel('Flared panels', '#83132c'),
      pleat: panel('Inset folds', '#580e23'),
      cascade: panel('Rear flounce', '#83132c'),
      facing: panel('Center panel', '#671024'),
      gold,
      jewel,
    }
  }
  if (type === 'sweater') {
    const knit = (name: string, fit: GarmentFit = {}, settings: Partial<GarmentMaterial> = {}) => {
      const part = region(name, 'wool', {fit})
      Object.assign(part.material, settings)
      return part
    }
    return {
      whole: knit('Whole', {ease: 0, length: 100, offset: 14}),
      bodice: knit('Bodice'),
      neckline: knit('Foldover neck', {height: 100, tilt: 12}, {woolGradient: false, woolRepeat: 32, woolCourse: 6}),
      waistband: knit('Waistband', {}, {color: '#606469', woolGradient: false, woolRepeat: 32, woolCourse: 6}),
      sleeves: knit('Sleeves', {ease: 0, length: 100}, {woolFade: 450, woolHemColor: '#50545a'}),
      cuffs: knit(
        'Cuffs',
        {length: 100},
        {color: '#4b5056', woolGradient: false, woolRepeat: 16, woolStripe: true, woolCourse: 5},
      ),
    }
  }
  if (type === 'jacket') {
    const piece = (name: string, fit: GarmentFit = {}, color = '#33333c', cloth = 'woven') => {
      const r = region(name, cloth, {color, fit})
      Object.assign(r.material, {roughness: 0.81, weaveContrast: 0.145, weaveTiling: 7.5})
      return r
    }
    const buttons = piece('Buttons', {}, '#8f8a83')
    Object.assign(buttons.material, {metalness: 0.81, roughness: 0.32})
    return {
      whole: piece('Whole', {offset: 5, ease: 0, length: 100}),
      bodice: piece('Bodice'),
      sleeves: piece('Sleeves', {length: 100, ease: 0}),
      cuffs: piece('Cuffs', {length: 100}),
      collar: piece('Stand collar', {height: 100}),
      lapel: piece('Lapels'),
      bow: piece('Neck bow', {scale: 100}, '#292830'),
      backTie: piece('Back tie', {scale: 100}, '#201f27'),
      trim: piece('Ivory trim', {}, '#aea7a4'),
      seams: piece('Seam binding', {}, '#201f25'),
      buttons,
    }
  }
  if (type === 'stocking') {
    const damage = {enabled: true, threshold: 190, hold: damageHold.default}
    return {
      whole: region('Whole', fabric, {fit: {stretch: 100, offset: stockingClearance}, damage}),
      band: region('Top band', 'rib', {fit: {height: 54, tilt: 0, highTop: false}, contact: {enabled: true}}),
      leg: region('Leg', fabric, {damage}),
      heel: region('Heel', fabric, {opacity: 0.87, damage: {...damage, threshold: 210}}),
      toe: region('Toe', fabric, {opacity: 0.93, damage: {...damage, threshold: 225}}),
    }
  }
  if (type === 'ribbon') {
    const dye = '#74263b'
    return {
      whole: region('Whole', fabric, {color: dye, fit: {stretch: 100, offset: 0.7}}),
      band: region('Band', 'rib', {color: dye, fit: {height: 72, tilt: 0}, contact: {enabled: true, width: 12}}),
      bow: region('Bow', fabric, {color: dye, fit: {scale: 100, turn: 0, fan: false}}),
      tails: region('Tails', fabric, {color: dye}),
    }
  }
  const contact = type === 'skirt' ? {enabled: true, ratio: 95, stiffness: 70} : {}
  return {
    whole: region('Whole', fabric, {
      color,
      fit: {ease: 0, length: 100, offset: 3, autoSize: type !== 'custom'},
      contact,
    }),
  }
}
function panelRegion(whole: GarmentRegion, name: string): GarmentRegion {
  // A new panel takes a copy of the current garment fabric. Fit, waist
  // contact and seam damage are garment properties unless edited separately.
  return {
    ...region(name, whole.fabric),
    material: {...whole.material},
    physical: {...whole.physical},
    ...(whole.zfab ? {zfab: structuredClone(whole.zfab)} : {}),
  }
}
function normalizeRegion(base: GarmentRegion, source: unknown, maps: unknown, type?: string, region?: string) {
  if (!isRecord(source)) return base
  if (source.zfab != null) base.zfab = normalizeZfab(source.zfab)
  else delete base.zfab
  const fabric = read(fabrics, source.fabric) as FabricSwatch | undefined
  if (fabric && source.fabric !== base.fabric) {
    base.fabric = source.fabric as GarmentRegion['fabric']
    base.physical = {...fabric.physical}
    base.material = shaderDefaults(fabric.shader)
  }
  for (const group of Object.keys(ranges)) {
    for (const [key, value] of Object.entries(base[group as 'fit'])) {
      base[group as 'fit'][key] = numeric(group, key, read(source[group], key), value, type, region)
    }
  }
  if (isRecord(source.material)) {
    const material = {...source.material}
    for (const [key, val] of Object.entries(material)) {
      if (typeof val !== 'string' || !val.startsWith('@map:')) continue
      const id = val.slice(5)
      if (!/^\d+$/.test(id) || !Array.isArray(maps) || !Object.hasOwn(maps, id)) throw Error('Missing garment texture.')
      material[key] = maps[id as `${number}`]
    }
    base.material = normalizeMaterial(material, base.material)
    // Older woven garments stored a sheen value even though this shader
    // has no sheen control. Preserve it on file round trips.
    if (base.material.shader === 'woven' && Number.isFinite(material.specularStrength))
      base.material.specularStrength = Math.min(2, Math.max(0, material.specularStrength as number))
  }
  return base
}
export function createWardrobe(): Wardrobe {
  return {version: 1, items: [], selected: null}
}
function copyDamage(
  item: Pick<GarmentItem, 'type' | 'damageProfile' | 'damageBake'>,
  {damageProfile, damageBake}: Pick<GarmentOptions, 'damageProfile' | 'damageBake'>,
) {
  if (damageProfile === undefined && damageBake === undefined) return
  if (!damageRegions(item as GarmentItem).length) throw Error('This garment does not support knit damage.')
  if (damageProfile !== undefined) {
    if (damageProfile !== 'classic' && damageProfile !== 'staged') throw Error('Unsupported damage profile.')
    item.damageProfile = damageProfile
  }
  if (damageBake !== undefined)
    item.damageBake = normalizeDamageBake(damageBake as Parameters<typeof normalizeDamageBake>[0])
}
function buildGarment(type: string, options: GarmentOptions, maps?: unknown) {
  if (!read(templates, type)) throw Error('Unknown garment type.')
  const template = templates[type]
  let accessory
  if (template.surface === 'jewelry' && !template.authored) {
    // Only the original IDs predate embedded recipes.
    const legacy = read(jewelry, type)
    accessory = readAccessory(
      options.accessory ??
        (legacy && {
          packageId: includedAccessories.id,
          version: includedAccessories.version,
          design: legacy,
        }),
    )
  }
  const defaults = accessory?.design ?? template
  const item: GarmentItem = {
    id: safeId(options.id) ? options.id : newId(),
    type,
    name: safeName(options.name, defaults.name),
    visible: options.visible !== false,
    side: sides.includes(options.side as string) ? (options.side as ViewSide) : ((defaults.side || 'both') as ViewSide),
    region: template.surface === 'fitted' ? 'band' : 'whole',
    regions: baseRegions(type, accessory?.design),
  }
  if (accessory) item.accessory = accessory
  if (defaults.digit)
    item.digit =
      fingers.includes(options.digit as string) || toes.includes(options.digit as string)
        ? (options.digit as string)
        : defaults.digit
  if (safeId(options.preset)) item.preset = options.preset
  if (type === 'stocking') {
    if (options.fitVersion != null && ![1, 2].includes(options.fitVersion as number))
      throw Error('Unsupported stocking fit version.')
    item.fitVersion = 2
  }
  copyDamage(item, options)
  for (const [key, base] of Object.entries(item.regions)) {
    // Older flounces shared the dye and opacity of the flared panels.
    // Retain any edits to that fabric when opening a previous cut.
    const source =
      read(options.regions, key) ?? (type === 'suntunic' && key === 'cascade' ? read(options.regions, 'gore') : null)
    normalizeRegion(base, source, maps, type, key)
    if (!damageRegions(item).includes(key)) base.damage.enabled = false
  }
  if (!accessory && !template.side && (!template.stretchFit || settles(type)) && options.drape != null)
    item.drape = normalizeDrape(options.drape)
  if (template.surface === 'loose') {
    item.pattern = options.pattern == null ? createPattern(type) : normalizePattern(options.pattern, type, true)
    if (item.pattern.kind !== type) throw Error('Pattern does not match its garment type.')
    syncRegions(item)
    for (const panel of item.pattern.panels)
      normalizeRegion(item.regions[panel.id], read(options.regions, panel.id), maps)
  }
  if (typeof options.region === 'string' && Object.hasOwn(item.regions, options.region)) item.region = options.region
  return item
}
export function createGarment(type: string, options: GarmentOptions = {}) {
  if (type === 'accessory' && options.accessory === undefined) options = {...options, accessory: blankAccessory()}
  return buildGarment(type, options)
}
export function syncRegions(item: GarmentItem) {
  if (!item.pattern) return item
  const {whole} = item.regions
  const next: Record<string, GarmentRegion> = {whole}
  for (const panel of item.pattern.panels) {
    const key = panel.id
    if (
      typeof key !== 'string' ||
      !key.length ||
      key.length > 80 ||
      key in Object.prototype ||
      key === 'prototype' ||
      Object.hasOwn(next, key)
    )
      throw Error('Invalid or duplicate garment panel.')
    const name = safeName(panel.name, key)
    const r = (read(item.regions, key) as GarmentRegion | undefined) ?? panelRegion(whole, name)
    r.name = name
    next[key] = r
  }
  item.regions = next
  if (!Object.hasOwn(next, item.region)) item.region = 'whole'
  return item
}
export function selectedGarment(wardrobe: Wardrobe | null | undefined) {
  return wardrobe?.items.find(item => item.id === wardrobe.selected) ?? wardrobe?.items[0] ?? null
}
function insert(wardrobe: Wardrobe, item: GarmentItem, index: number) {
  if (wardrobe.items.length >= maxItems) throw Error('An outfit supports up to ' + maxItems + ' garments.')
  if (wardrobe.items.some(g => g.id === item.id)) throw Error('Duplicate garment ID.')
  wardrobe.items.splice(index, 0, item)
  wardrobe.selected = item.id
  return item
}
// Items are stored from outermost to innermost, as shown in the inspector.
export function addGarment(wardrobe: Wardrobe, type: string, options: GarmentOptions = {}) {
  return insert(wardrobe, createGarment(type, options), 0)
}
function indexOf(wardrobe: Wardrobe, id: string | null) {
  const i = wardrobe.items.findIndex(item => item.id === id)
  if (i < 0) throw Error('Select a garment first.')
  return i
}
export function removeGarment(wardrobe: Wardrobe, id = wardrobe.selected) {
  const i = indexOf(wardrobe, id)
  const [removed] = wardrobe.items.splice(i, 1)
  if (id === wardrobe.selected) wardrobe.selected = wardrobe.items[i]?.id ?? wardrobe.items.at(-1)?.id ?? null
  return removed
}
export function moveGarment(wardrobe: Wardrobe, id: string, index: number) {
  const i = indexOf(wardrobe, id)
  const [item] = wardrobe.items.splice(i, 1)
  wardrobe.items.splice(Math.max(0, Math.min(index, wardrobe.items.length)), 0, item)
  return item
}
export function duplicateGarment(wardrobe: Wardrobe, id = wardrobe.selected) {
  const i = indexOf(wardrobe, id)
  const item = structuredClone(wardrobe.items[i])
  item.id = newId()
  item.name = item.name.slice(0, 75) + ' copy'
  return insert(wardrobe, item, i)
}
export function resetGarment(wardrobe: Wardrobe, id = wardrobe.selected) {
  const i = indexOf(wardrobe, id),
    {type, name, side, digit, visible, accessory} = wardrobe.items[i]
  return (wardrobe.items[i] = createGarment(type, {id, name, side, digit, visible, accessory}))
}
function defaultRegions(item: Pick<GarmentItem, 'type' | 'accessory' | 'regions'>) {
  const defaults = baseRegions(item.type, item.accessory?.design)
  // A legacy stocking can be upgraded even if it predates named presets.
  for (const [key, region] of Object.entries(defaults)) {
    const knitVersion = item.regions[key]?.material.knitVersion
    if (knitVersion !== undefined && region.material.shader === 'hosiery')
      region.material = normalizeMaterial({...region.material, knitVersion})
  }
  return defaults
}
export function defaultRegion(item: GarmentItem, key = item.region) {
  if (!Object.hasOwn(item.regions, key)) throw Error('Select a garment region first.')
  const defaults = defaultRegions(item)
  return (read(defaults, key) as GarmentRegion | undefined) ?? panelRegion(defaults.whole, item.regions[key].name)
}
export function resetRegion(item: GarmentItem, key = item.region, defaults?: Record<string, GarmentRegion>) {
  if (key === 'whole') {
    item.regions = defaults ?? defaultRegions(item)
    syncRegions(item)
  } else item.regions[key] = defaults?.[key] ?? defaultRegion(item, key)
  return item.regions[key]
}
// Reapplying a fabric or shader resets that finish but keeps its optical
// version. A different finish starts from its own defaults.
function newFinish(current: GarmentMaterial, shader: string) {
  const knitVersion = shader === current.shader ? current.knitVersion : undefined
  return normalizeMaterial({shader, color: current.color, knitVersion}, current.shader)
}
export function applyFabric(target: GarmentRegion, id: string) {
  const preset = read(fabrics, id) as FabricSwatch | undefined
  if (!preset) throw Error('Unknown fabric preset.')
  delete target.zfab
  target.fabric = id as GarmentRegion['fabric']
  target.physical = {...preset.physical}
  target.material = newFinish(target.material, preset.shader)
  return target
}
function affected(item: GarmentItem, key: string, all: boolean) {
  if (!Object.hasOwn(item.regions, key)) throw Error('Select a garment region first.')
  return key === 'whole' && all ? Object.values(item.regions) : [item.regions[key]]
}
export function setFabric(item: GarmentItem, key: string, id: string) {
  for (const target of affected(item, key, true)) applyFabric(target, id)
  return item.regions[key]
}
export function editRegion(item: GarmentItem, key: string, group: string, property: string, value: unknown) {
  // Whole-garment surface edits change the requested property, preserving
  // local overrides on other fields and the elastic settings on each edge.
  if (group !== 'material' && !Object.hasOwn(ranges, group)) throw Error('Unknown garment setting.')
  let targets = affected(item, key, group === 'material' || group === 'physical')
  // A dyed clip keeps its metal and its thread, which have regions of their own.
  if (item.type === 'buttonClip' && key === 'whole' && property === 'color')
    targets = [item.regions.whole, item.regions.button]
  // Contrast thread, buttons, rivets and soles keep their color. Their own region dyes them.
  const kept = nightDesigns[item.type]?.keeps
  if (kept && key === 'whole' && property === 'color')
    targets = Object.entries(item.regions).flatMap(([name, target]) => (kept.includes(name) ? [] : [target]))
  if (group === 'damage') {
    const keys = damageRegions(item)
    if (!keys.includes(key)) return item.regions[key]
    if (key === 'whole') targets = keys.map(k => item.regions[k])
  }
  for (const target of targets) {
    const settings = target[group as 'material']
    if (!Object.hasOwn(settings, property)) continue
    if (group === 'material') {
      if (property === 'shader') target.material = newFinish(settings, value as string)
      else
        settings[property] = normalizeMaterial(
          {knitVersion: settings.knitVersion, [property]: value},
          {
            shader: settings.shader,
            [property]: settings[property],
          },
        )[property]
    } else settings[property] = numeric(group, property, value, settings[property] as number, item.type, key)
  }
  return item.regions[key]
}

// In the archive, store each image once even if panels share a print.
// Runtime state stays plain and independently editable by the region inspector.
function textureTable() {
  const indices = new Map<string, string>(),
    maps: string[] = []
  let size = 0
  function intern(uri: string) {
    if (indices.has(uri)) return indices.get(uri)
    size += uri.length
    if (uri.length > 1.5e6 || size > maxTextures) throw Error('Garment textures exceed the project budget.')
    const ref = '@map:' + maps.length
    indices.set(uri, ref)
    maps.push(uri)
    return ref
  }
  return {maps, intern}
}
export function packWardrobe(wardrobe: Wardrobe | null | undefined) {
  if (wardrobe == null) return undefined
  const {maps, intern} = textureTable()
  const items = wardrobe.items.map(item => {
    const regions: Record<string, GarmentRegion> = {}
    for (const [key, region] of Object.entries(item.regions)) {
      const material = {...region.material}
      for (const [id, val] of Object.entries(material)) {
        if (typeof val === 'string' && val.startsWith('data:image/')) material[id] = intern(val)
      }
      regions[key] = {...region, material}
    }
    const packed = {...item, regions}
    copyDamage(packed, item)
    return packed
  })
  return {
    version: wardrobeVersion(items as Parameters<typeof wardrobeVersion>[0]),
    items,
    selected: wardrobe.selected,
    ...(maps.length ? {maps} : {}),
  }
}
export function normalizeWardrobe(input: unknown): Wardrobe | undefined {
  if (input == null) return undefined
  if (
    !isRecord(input) ||
    ![1, 2].includes(input.version as number) ||
    !Array.isArray(input.items) ||
    input.items.length > maxItems
  )
    throw Error('Invalid wardrobe or unsupported wardrobe version.')
  const {intern} = textureTable()
  if (input.maps !== undefined) {
    if (!Array.isArray(input.maps)) throw Error('Invalid garment texture table.')
    for (const uri of input.maps) {
      if (typeof uri !== 'string' || !uri.startsWith('data:image/')) throw Error('Invalid garment texture.')
      intern(uri)
    }
  }
  const result = createWardrobe()
  const ids = new Set<unknown>()
  for (const item of input.items) {
    if (!isRecord(item) || !safeId(item.id) || ids.has(item.id)) throw Error('Invalid or duplicate garment ID.')
    ids.add(item.id)
    const garment = buildGarment(item.type as string, item, input.maps)
    // Older stockings used twice the nylon thickness as their default.
    // Upgrade only that preset. A later explicit 0.7 mm edit must round-trip.
    const whole = garment.regions.whole
    if (item.type === 'stocking' && item.fitVersion == null && whole.fabric === 'hosiery' && whole.fit.offset === 0.7)
      whole.fit.offset = stockingClearance
    for (const r of Object.values(garment.regions)) {
      for (const value of Object.values(r.material)) {
        if (typeof value === 'string' && value.startsWith('data:image/')) intern(value)
      }
    }
    result.items.push(garment)
  }
  result.selected = ids.has(input.selected) ? (input.selected as string) : (result.items[0]?.id ?? null)
  return result
}
