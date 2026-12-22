import {runtimeURL} from '../epic/package-reader.ts'
import epicTables from '../epic/tables.ts'
import type {
  CreatorCharacter,
  CreatorEye,
  CreatorEyeData,
  CreatorEyes,
  CreatorEyeValue,
  EyeSourceFields,
  EyePresetFile,
} from '../types/portrait.ts'
const data = epicTables['portrait/creator-eye-data.json'] as CreatorEyeData
import characters from './creator-character-data.json' with {type: 'json'}
export const eyeGroups = Object.freeze(['Iris', 'Pupil', 'Cornea', 'Sclera'])
export const eyePatterns = Array.from({length: 9}, (_, i) => 'Iris00' + (i + 1))
export const eyeLimits = data.ranges
export const eyeReset = data.reset
export const defaultEyes = data.initial
export const eyePresets = data.stock
export const materialConstants = data.constants
export const irisNumber = (v: string): number => eyePatterns.indexOf(v) + 1
export const eyeSide = (id: string): 'EyeLeft' | 'EyeRight' => (id === 'right' ? 'EyeRight' : 'EyeLeft')
export const eyeAsset = (key: string): string => runtimeURL('epic/eyes/' + key)
export const namedEyes = (key: unknown): CreatorEyes | undefined =>
  (characters as Record<string, CreatorCharacter | undefined>)[String(key).replace(/^ue:/, '')]?.EyesSettings
export function pairFor(look: EyeSourceFields, preset: unknown): CreatorEyes {
  return look.creatorEyes ?? namedEyes(preset) ?? defaultEyes
}
export const creatorEyesOn = (look: EyeSourceFields | null | undefined): boolean =>
  look?.eyeSource === 'creator' && !!look.creatorEyes
const allowed: Record<string, string[]> = {IrisPattern: eyePatterns, BlendMethod: ['Radial', 'Structural']}
const bad = (msg: string): never => {
  throw Error('Invalid eye preset · ' + msg)
}
function checkedEntry(group: string, key: string, value: unknown, original: CreatorEyeValue): CreatorEyeValue {
  const limits = eyeLimits[group]?.[key]
  if (limits) {
    if (!Number.isFinite(value) || (value as number) < limits[0] - 1e-6 || (value as number) > limits[1] + 1e-6)
      bad(key)
    return value as number
  }
  if (Array.isArray(original)) {
    if (
      !Array.isArray(value) ||
      value.length !== 4 ||
      !value.every((c: number) => Number.isFinite(c) && c >= 0 && c <= 32)
    )
      bad(key)
    return [...(value as number[])]
  }
  if (typeof original === 'boolean' ? typeof value !== 'boolean' : !allowed[key]?.includes(value as string)) bad(key)
  return value as CreatorEyeValue
}
function checkedEye(eye: Record<string, Record<string, unknown> | undefined> | undefined): CreatorEye {
  return Object.fromEntries(
    eyeGroups.map(group => [
      group,
      Object.fromEntries(
        Object.entries(eyeReset[group]).map(([key, original]) => [
          key,
          checkedEntry(group, key, eye?.[group]?.[key], original),
        ]),
      ),
    ]),
  )
}
export function checkedPair(value: Partial<Record<keyof CreatorEyes, CreatorEye>> | null | undefined): CreatorEyes {
  return {EyeLeft: checkedEye(value?.EyeLeft), EyeRight: checkedEye(value?.EyeRight)}
}
// A two-eye edit begins with the whole left record.
// Merely selecting Both never mutates an asymmetric pair.
export function editedPair(
  pair: CreatorEyes,
  side: string,
  group: string,
  values: Record<string, CreatorEyeValue>,
): CreatorEyes {
  const read = pair[eyeSide(side)]
  const updated = checkedEye({...read, [group]: {...read[group], ...values}})
  return {
    EyeLeft: side === 'right' ? pair.EyeLeft : updated,
    EyeRight: side === 'left' ? pair.EyeRight : structuredClone(updated),
  }
}
export function eyeMatches(a: CreatorEyes, b: CreatorEyes): boolean {
  return (['EyeLeft', 'EyeRight'] as const).every(side =>
    eyeGroups.every(g =>
      Object.keys(eyeReset[g]).every(k => {
        const x = a[side][g][k],
          y = b[side][g][k]
        if (k === 'Tint' && !a[side][g].bUseCustomTint) return true
        return Array.isArray(x) ? x.every((v, i) => v === (y as number[])[i]) : x === y
      }),
    ),
  )
}
export const eyePresetFile = (pair: Parameters<typeof checkedPair>[0], name: unknown): EyePresetFile => ({
  format: 'exhuman.eyes/1',
  name: String(name).slice(0, 72),
  eyes: checkedPair(pair),
})
export function readEyePreset(value: unknown): EyePresetFile {
  const o = typeof value === 'string' ? JSON.parse(value) : value
  if (!['exhuman.eyes/1', 'humanoit.eyes/1', 'ultrahuman.eyes/1'].includes(o?.format) || typeof o.name !== 'string')
    bad('Choose an eye settings JSON file.')
  return eyePresetFile(o.eyes, o.name)
}
