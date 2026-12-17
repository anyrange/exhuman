// @ts-nocheck -- phase-1 untyped; remove when typed (batch B08)
import {runtimeURL} from '../epic/package-reader.ts'
import characters from './creator-character-data.json' with {type: 'json'}
import {nativeTeeth} from '../head/teeth.ts'

export const lashTypes = [
  'none',
  'ShortSparse',
  'ShortFine',
  'ShortThin',
  'LongSlightCurl',
  'LongCurl',
  'LongThickCurl',
]
export const dentalDefaults = {
  TeethColor: [1, 1, 1, 1],
  GumColor: [1, 1, 1, 1],
  PlaqueColor: [1, 1, 1, 1],
  PlaqueAmount: 0,
}
export const lashDefaults = {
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
export const headAsset = name => runtimeURL('epic/head-material/' + name)
function validated(source, defaults) {
  const out = {}
  for (const [k, v] of Object.entries(defaults)) {
    const x = source?.[k] ?? v
    if (
      (typeof v === 'boolean' && typeof x !== 'boolean') ||
      (Array.isArray(v) &&
        (!Array.isArray(x) || x.length !== 4 || !x.every(n => Number.isFinite(n) && n >= 0 && n <= 1))) ||
      (typeof v === 'number' && (!Number.isFinite(x) || x < 0 || x > 1))
    )
      throw Error('Invalid head material property · ' + k)
    out[k] = Array.isArray(x) ? x.slice() : x
  }
  return out
}
export function dentalSettings(s) {
  const out = validated(s, dentalDefaults)
  for (const key of ['Whiteness', 'GumTone']) {
    if (s?.[key] === undefined) continue
    if (!Number.isFinite(s[key]) || Math.abs(s[key]) > 1) throw Error('Invalid dental color · ' + key)
    out[key] = s[key]
  }
  return out
}
export const lashSettings = s => validated(s, lashDefaults)
export function namedFeatures(id) {
  const ch = characters[id.replace(/^ue:/, '')]
  if (!ch) return
  const {Teeth, Eyelashes} = ch.HeadModelSettings ?? {}
  return {
    teeth: nativeTeeth(Teeth),
    lashes: Eyelashes?.Type ?? 'none',
    creatorDental: dentalSettings(Teeth),
    creatorLashes: lashSettings(Eyelashes),
  }
}
