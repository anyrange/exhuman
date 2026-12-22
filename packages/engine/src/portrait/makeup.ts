import {runtimeURL} from '../epic/package-reader.ts'
import {Color} from 'three'
import characters from './creator-character-data.json' with {type: 'json'}
import type {CreatorCharacter, Makeup, MakeupLayers, MakeupLook, MakeupValue} from '../types/portrait.ts'

// The enum order and omitted property values are defined by
// Material records store differences from defaults.
export const makeupTypes = Object.freeze({
  Eyes: [
    'None',
    'ThinLiner',
    'SoftSmokey',
    'FullThinLiner',
    'CatEye',
    'PandaSmudge',
    'DramaticSmudge',
    'DoubleMod',
    'ClassicBar',
  ],
  Blush: ['None', 'Angled', 'Apple', 'LowSweep', 'HighCurve'],
  Lips: ['None', 'Natural', 'Hollywood', 'Cupid'],
})
export const makeupDefaults: MakeupLayers = {
  Foundation: {
    bApplyFoundation: false,
    PresetIndex: 0,
    Color: [0, 0, 0, 0],
    Intensity: 0.5,
    Roughness: 0.65,
    Concealer: 0.57,
  },
  Eyes: {
    Type: 'None',
    Edge: 0.5,
    SecondaryStrength: 1,
    PrimaryColor: [0.086, 0.013, 0.004, 1],
    SecondaryColor: [0, 0, 0, 1],
    Roughness: 0.75,
    Opacity: 0.85,
    Metalness: 0,
  },
  Blush: {Type: 'None', Color: [0.224, 0.011, 0.02, 1], Intensity: 0.4, Roughness: 0.6},
  Lips: {Type: 'None', Color: [0.22, 0.01, 0.008, 1], Roughness: 0.25, Opacity: 0.7, Metalness: 1},
}
/** Eye colors for the character's left eye only. Absent means both eyes are painted alike. */
export const leftEyeColors = ['LeftPrimaryColor', 'LeftSecondaryColor'] as const
export const makeupGroups = Object.keys(makeupDefaults) as (keyof MakeupLayers)[]
export const makeupAsset = (id: string): string => runtimeURL('epic/makeup/' + id)
export function maskName(group: string, layer: Record<string, MakeupValue> | null | undefined): string | null {
  if (!layer) return null
  return group === 'Foundation'
    ? layer.bApplyFoundation
      ? 'Foundation'
      : null
    : layer.Type === 'None'
      ? null
      : (layer.Type as string)
}
export const maskList = (m: Makeup | null | undefined): string[] =>
  makeupGroups.map(k => maskName(k, m?.[k])).filter(Boolean) as string[]
export const hasMakeup = (m: Makeup | null | undefined): boolean => !!m && makeupGroups.some(k => maskName(k, m[k]))
export function checkedMakeup(input: Record<string, unknown> = {}): MakeupLayers {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid makeup document.')
  const out: Partial<Record<keyof MakeupLayers, Record<string, MakeupValue>>> = {}
  for (const [name, fields] of Object.entries(makeupDefaults) as [keyof MakeupLayers, Record<string, MakeupValue>][]) {
    const group = (input[name] === undefined ? {} : input[name]) as Record<string, MakeupValue>
    const valid = (ok: unknown, key: string): void => {
      if (!ok) throw Error('Invalid makeup setting · ' + name + ' ' + key)
    }
    valid(group && typeof group === 'object' && !Array.isArray(group), 'layer')
    const normalized: Record<string, MakeupValue> = (out[name] = {})
    const color = (value: unknown, key: string) => {
      valid(Array.isArray(value) && value.length === 4 && value.every(x => Number.isFinite(x) && x >= 0 && x <= 1), key)
      normalized[key] = (value as number[]).slice()
    }
    if (name === 'Eyes') for (const key of leftEyeColors) if (group[key] !== undefined) color(group[key], key)
    for (const [key, reset] of Object.entries(fields)) {
      const value = Object.hasOwn(group, key) ? group[key] : reset
      if (Array.isArray(reset)) {
        color(value, key)
        continue
      }
      if (key === 'Type') valid((makeupTypes as Record<string, string[]>)[name].includes(value as string), key)
      else if (key === 'PresetIndex')
        valid(Number.isInteger(value) && (value as number) >= -1 && (value as number) < 35, key)
      else if (key === 'bApplyFoundation') valid(typeof value === 'boolean', key)
      else valid(Number.isFinite(value) && (value as number) >= 0 && (value as number) <= 1, key)
      normalized[key] = value
    }
  }
  return out as MakeupLayers
}
// ShiftFoundationColor works in *linear* RGB. At constant hue the HSV
// saturation shift is a uniform interpolation around the maximum channel.
export function shiftFoundation(rgb: number[], index: number, saturation: number = 0.1, value: number = 0.1): number[] {
  if (index === -1) return [...rgb.slice(0, 3), 1]
  const max = Math.max(...rgb.slice(0, 3)),
    min = Math.min(...rgb.slice(0, 3)),
    delta = max - min
  const scale = 1 + value * (2 - (index % 7))
  const chroma = delta + max * saturation * (1 - Math.floor(index / 7))
  const shifted = rgb.slice(0, 3).map((v, k) => {
    const weight = delta ? (max - v) / delta : k === 0 ? 0 : 1
    return Math.max(0, Math.min(1, (max - chroma * weight) * scale))
  })
  return [...shifted, 1]
}
export const skinLinear = (look: Pick<MakeupLook, 'skin'>): number[] => new Color(look.skin).toArray()
export function namedMakeup(preset: unknown): MakeupLayers | null {
  const c = (characters as Record<string, CreatorCharacter | undefined>)[String(preset).replace(/^ue:/, '')]
  if (!c) return null
  const m = checkedMakeup(c.MakeupSettings)
  return m
}
export function makeupFor(look: MakeupLook): MakeupLayers {
  const m = look.creatorMakeup ?? checkedMakeup()
  const foundation = m.Foundation
  if (
    foundation.PresetIndex === -1 ||
    (foundation.Color[3] !== 0 && (!look.makeupBase || look.makeupBase === look.skin))
  )
    return m
  return {...m, Foundation: {...foundation, Color: shiftFoundation(skinLinear(look), foundation.PresetIndex)}}
}
