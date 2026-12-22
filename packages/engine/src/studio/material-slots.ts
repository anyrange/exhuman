import {Color, Vector4} from 'three'
import epicTables from '../epic/tables.ts'
import type {
  LashMaterial,
  MaterialInput,
  MaterialInstance,
  MaterialSet,
  MaterialSetInput,
  MaterialSource,
  SlotCatalogEntry,
  SlotLook,
  SlotUniforms,
} from '../types/studio.ts'
const catalog = epicTables['studio/slot-index.json'] as Record<string, SlotCatalogEntry>
import {eyeGraph, graphParameters, graphFields} from '../portrait/eye-graph.ts'
import {lashColor} from '../portrait/lash-color.ts'
export {catalog}
export const slotKeys = Object.keys(catalog)
export const levels = slotKeys.filter(k => k.startsWith('LOD'))
export const activeAt = (key: string, level: string) => catalog[key]?.levels?.includes(level) === true
export const slotFile = (k: string) => 'material' + k
export const materialFiles = slotKeys.map(slotFile)
export const inheritSource = (look: SlotLook) =>
  !(look.creatorMaterials as MaterialSet | undefined)?.enabled ||
  (look.creatorMaterials as MaterialSet).inherit === true
export const newSlotSet = (): MaterialSet => ({enabled: false, inherit: false, lod: levels[0], items: {}})
export const slotTitle: Record<string, string> = {
  LOD0: 'Face · LOD 0',
  LOD1: 'Face · LOD 1',
  LOD2: 'Face · LOD 2',
  LOD3: 'Face · LOD 3',
  LOD4: 'Face · LOD 4',
  LOD5to7: 'Face · LOD 5–7',
  EyeLeft: 'Left eye',
  EyeRight: 'Right eye',
  EyeShell: 'Eye shell',
  LacrimalFluid: 'Tear film',
  Teeth: 'Teeth',
  Eyelashes: 'Eyelashes',
  EyelashesHiLods: 'Eyelashes · high LOD',
  Body: 'Body',
}
export function materialSlot(look: SlotLook, key: string): MaterialInstance | undefined {
  const m = look.creatorMaterials as MaterialSet | undefined
  if (!m?.enabled) return
  if (key === 'Face' || key === 'Body') {
    if ((look.mode ?? look.shade) !== 'studio') return
    if (key === 'Face') key = m.lod
  }
  if (activeAt(key, m.lod)) return m.items[key]
}
export function lashSlot(look: SlotLook): MaterialInstance | undefined {
  return materialSlot(look, 'Eyelashes') ?? materialSlot(look, 'EyelashesHiLods')
}
export const skinKey = (k: string) => k === 'Body' || levels.includes(k)
export const allowMetal = (k: string) => skinKey(k) || k.startsWith('Eyelashes')
export const allowSpec = (k: string) => skinKey(k) || k === 'Teeth'
export const allowRough = (k: string) =>
  skinKey(k) || k === 'Teeth' || k.startsWith('Eyelashes') || k === 'EyeLeft' || k === 'EyeRight'
const clean = (v: unknown, n = 512): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= n && !/[\u0000-\u001f]/.test(v)
const validName = (v: unknown) => clean(v) && !['prototype', 'constructor', '__proto__'].includes(v)
const object = (x: unknown) => x && typeof x === 'object' && !Array.isArray(x)
const channel = (x: unknown): x is number => Number.isFinite(x) && (x as number) >= 0 && (x as number) <= 1
const check = (x: unknown) => {
  if (!x) throw Error('Invalid material instance or parameter range.')
}
function checkedSource(source: Partial<MaterialSource>): MaterialSource {
  const {asset, parent, parameters, textures} = source
  check(clean(asset) && clean(parent, 2048) && object(parameters) && object(textures))
  const valid = (x: unknown) => Number.isFinite(x) && Math.abs(x as number) <= 1e7
  for (const [k, v] of Object.entries(parameters!))
    check(validName(k) && (valid(v) || (Array.isArray(v) && v.length === 4 && v.every(valid))))
  for (const [k, v] of Object.entries(textures!)) check(validName(k) && (v === null || clean(v, 2048)))
  check(Object.keys(parameters!).length <= 4096 && Object.keys(textures!).length <= 2048)
  return {asset, parent, parameters: {...parameters}, textures: {...textures}} as MaterialSource
}
export function checkedInstance(src: MaterialInput): MaterialInstance {
  check(object(src) && clean(src.name, 160))
  const item: MaterialInstance = {name: src.name}
  if (src.source) item.source = checkedSource(src.source)
  if (src.graph != null) {
    check(object(src.graph) && item.source)
    const fields = ['EyeShell', 'LacrimalFluid'].flatMap(k => graphFields(k, item.source))
    check(fields.length > 0)
    item.graph = {}
    for (const [key, v] of Object.entries(src.graph)) {
      const c = fields.find(x => x.id === key)
      check(c && Number.isFinite(v) && v >= c.min && v <= c.max)
      item.graph[key] = v
    }
  } else if (['EyeShell', 'LacrimalFluid'].some(k => eyeGraph(k, item.source))) item.graph = {}
  if (src.color != null) {
    check(typeof src.color === 'string' && /^#[\da-f]{6}$/i.test(src.color))
    item.color = src.color
  }
  for (const key of ['strength', 'roughness', 'metal', 'specular', 'roughGain', 'specGain'] as const) {
    if (src[key] == null) continue
    check(key.endsWith('Gain') ? Number.isFinite(src[key]) && src[key] >= 0 && src[key] <= 4 : channel(src[key]))
    item[key] = src[key]
  }
  item.strength ??= 1
  return item
}
export function checkedMaterialSet(src: MaterialSetInput): MaterialSet {
  check(
    object(src) &&
      levels.includes(src.lod) &&
      object(src.items) &&
      typeof src.enabled === 'boolean' &&
      typeof src.inherit === 'boolean',
  )
  const result: MaterialSet = {enabled: src.enabled, inherit: src.inherit, lod: src.lod, items: {}}
  for (const [key, v] of Object.entries(src.items)) {
    check(slotKeys.includes(key))
    result.items[key] = checkedInstance(v)
  }
  return result
}
export const readMaterialDocument = (v: {format: string; version: number; instance: MaterialInput}) => {
  check(['exhuman material', 'Humanoit material', 'Ultrahuman material'].includes(v?.format) && v.version === 1)
  return checkedInstance(v.instance)
}
export const materialDocument = (item: MaterialInput) => ({
  format: 'exhuman material',
  version: 1,
  instance: checkedInstance(item),
})
const col = new Color()
const hex = (values: number[]) => '#' + col.fromArray(values).getHexString()
export function resolveInstance(key: string, source: MaterialSource) {
  source = checkedSource(source)
  const item: MaterialInstance = {name: source.asset.slice(0, 160), source, strength: 1}
  const p = source.parameters,
    used = graphParameters(key, source)
  for (const [name, v] of Object.entries(p)) {
    if (used.includes(name)) continue
    const field = name.trim().toLowerCase().replace(/[ _-]/g, '')
    if (['basecolor', 'color', 'tint', 'colortint', 'basecolortint'].includes(field) && Array.isArray(v))
      item.color = hex(v)
    else if (field === 'roughness' && channel(v) && allowRough(key)) item.roughness = v
    else if (field === 'metallic' && channel(v) && allowMetal(key)) item.metal = v
    else if (field === 'specular' && channel(v) && allowSpec(key)) item.specular = v
    else if (
      field === 'roughnessglobalmultiply' &&
      skinKey(key) &&
      Number.isFinite(v) &&
      (v as number) >= 0 &&
      (v as number) <= 4
    )
      item.roughGain = v as number
    else if (
      field === 'specularglobalmultiply' &&
      skinKey(key) &&
      Number.isFinite(v) &&
      (v as number) >= 0 &&
      (v as number) <= 4
    )
      item.specGain = v as number
    else if (key === 'EyeShell' && field === 'shadowmultiply' && channel(v)) {
      item.strength = v
      item.color = '#151018'
    } else if (key === 'LacrimalFluid' && field === 'opacity' && channel(v)) {
      item.strength = v
      item.color = '#f5ffff'
    } else continue
    used.push(name)
  }
  if (key.startsWith('Eyelashes') && channel(p.HairMelanin) && channel(p.HairRedness)) {
    item.color = hex(lashColor({Melanin: p.HairMelanin, Redness: p.HairRedness, DyeColor: [1, 1, 1]}))
    used.push('HairMelanin', 'HairRedness')
  }
  if (eyeGraph(key, source)) item.graph = {}
  return {item, used}
}
export function localMaterial(key: string, look: SlotLook): MaterialInstance {
  const skin = skinKey(key),
    lash = key.startsWith('Eyelashes')
  const color = skin
    ? look.skin
    : lash
      ? '#271b17'
      : key === 'Teeth'
        ? '#eee9df'
        : key === 'EyeShell'
          ? '#281d23'
          : key === 'LacrimalFluid'
            ? '#cfe5f8'
            : '#74928b'
  return {
    name: slotTitle[key] + ' finish',
    color,
    strength: skin ? 1 : 0.64,
    ...(allowRough(key) ? {roughness: skin ? 0.55 : lash ? 0.72 : 0.24} : {}),
    ...(allowSpec(key) ? {specular: 0.5} : {}),
    ...(allowMetal(key) ? {metal: 0} : {}),
  }
}
// Missing parameters are explicit. Empty slots have zero strength and leave
// the original shader and export path unchanged.
export function slotUniforms(...keys: string[]): SlotUniforms {
  return Object.fromEntries(
    keys.flatMap(key => [
      ['tint' + key, {value: new Vector4(-1, -1, -1, 0)}],
      ['finish' + key, {value: new Vector4(-1, -1, -1, 0)}],
    ]),
  )
}
export function setSlot(uniforms: Record<string, {value: unknown} | undefined>, key: string, look: SlotLook): void {
  const item = materialSlot(look, key),
    tint = uniforms['tint' + key]!.value as Vector4,
    params = uniforms['finish' + key]!.value as Vector4
  if (!item || eyeGraph(key, item.source)) {
    tint.set(-1, -1, -1, 0)
    params.set(-1, -1, -1, 0)
    return
  }
  const {color, strength, roughness, metal, specular} = item
  if (color) {
    col.set(color)
    tint.set(col.r, col.g, col.b, strength!)
  } else tint.set(-1, -1, -1, strength!)
  params.set(roughness ?? -1, metal ?? -1, specular ?? -1, +inheritSource(look))
}
export function applyLashSlot(mat: LashMaterial, look: SlotLook): void {
  const item = lashSlot(look)
  mat.metalness = item?.metal == null ? 0 : item.strength! * item.metal
  if (!item) return
  if (item.color) {
    col.set(item.color)
    if (inheritSource(look)) col.multiply(mat.color)
    mat.color.lerp(col, item.strength!)
  }
  if (item.roughness != null) mat.roughness += (item.roughness - mat.roughness) * item.strength!
}
