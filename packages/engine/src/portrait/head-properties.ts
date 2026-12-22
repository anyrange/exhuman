import {runtimeURL} from '../epic/package-reader.ts'
import characters from './creator-character-data.json' with {type: 'json'}
import {nativeTeeth} from '../head/teeth.ts'
import type {CreatorCharacter, DentalSettings, LashSettings} from '../types/portrait.ts'

export const lashTypes = [
  'none',
  'ShortSparse',
  'ShortFine',
  'ShortThin',
  'LongSlightCurl',
  'LongCurl',
  'LongThickCurl',
]
export const dentalDefaults: DentalSettings = {
  TeethColor: [1, 1, 1, 1],
  GumColor: [1, 1, 1, 1],
  PlaqueColor: [1, 1, 1, 1],
  PlaqueAmount: 0,
}
export const lashDefaults: LashSettings = {
  UpperLength: 0.5,
  LowerLength: 0.5,
  FibreWidth: 0.5,
  Curl: 0.5,
  Fan: 0.5,
  Clumping: 0,
  DyeColor: [1, 1, 1, 1],
  Melanin: 0.3,
  Redness: 0.28,
  Roughness: 0.25,
  SaltAndPepper: 0.2,
  Lightness: 0.5,
  bEnableGrooms: true,
}
export const headAsset = (name: string): string => runtimeURL('epic/head-material/' + name)
function validated<D extends object>(source: Record<string, unknown> | undefined, defaults: D): D {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(defaults)) {
    const x = source?.[k] ?? v
    if (
      (typeof v === 'boolean' && typeof x !== 'boolean') ||
      (Array.isArray(v) &&
        (!Array.isArray(x) || x.length !== 4 || !x.every((n: number) => Number.isFinite(n) && n >= 0 && n <= 1))) ||
      (typeof v === 'number' && (!Number.isFinite(x) || (x as number) < 0 || (x as number) > 1))
    )
      throw Error('Invalid head material property · ' + k)
    out[k] = Array.isArray(x) ? x.slice() : x
  }
  return out as D
}
export function dentalSettings(s?: Record<string, unknown>): DentalSettings {
  const out = validated(s, dentalDefaults)
  for (const key of ['Whiteness', 'GumTone'] as const) {
    if (s?.[key] === undefined) continue
    if (!Number.isFinite(s[key]) || Math.abs(s[key] as number) > 1) throw Error('Invalid dental color · ' + key)
    out[key] = s[key] as number
  }
  return out
}
export const lashSettings = (s?: Record<string, unknown>): LashSettings => validated(s, lashDefaults)
export function namedFeatures(id: string):
  | {
      teeth: Record<string, unknown>
      lashes: string
      creatorDental: DentalSettings
      creatorLashes: LashSettings
    }
  | undefined {
  const ch = (characters as Record<string, CreatorCharacter | undefined>)[id.replace(/^ue:/, '')]
  if (!ch) return
  const {Teeth, Eyelashes} = ch.HeadModelSettings ?? {}
  return {
    teeth: nativeTeeth(Teeth),
    lashes: Eyelashes?.Type ?? 'none',
    creatorDental: dentalSettings(Teeth),
    creatorLashes: lashSettings(Eyelashes),
  }
}
