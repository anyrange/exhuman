import {checkedPair, creatorEyesOn, eyePresetFile, readEyePreset} from './creator-eyes.ts'
import {eyeFields} from './eye-fields.ts'
import type {EyeLookFields, EyePresetFile} from '../types/portrait.ts'

export {eyeFields}
export const eyeKeys = [...Object.keys(eyeFields), 'eyeSides', 'eyeSource', 'creatorEyes']
export const opticalKeys = ['eyeIrisDepth', 'eyeWetness']
export const eyeLook = <L extends EyeLookFields>(look: L, side: string): L =>
  look.eyeSides?.[side as 'left'] ? {...look, ...look.eyeSides[side as 'left']} : look

// Legacy projects keep the shared fields at the top level. Painting both
// sides clears only the edited override, retaining other asymmetric features.
export function paintEye(look: EyeLookFields, side: string, id: string, value: unknown): void {
  if (side === 'both') {
    look[id] = value
    for (const values of Object.values(look.eyeSides || {})) delete values[id]
  } else {
    const sides = (look.eyeSides ??= {})
    const values = (sides[side as 'left'] ??= {})
    values[id] = value
  }
}

function checkedFields(obj: unknown, keys: string[]): Record<string, unknown> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('Invalid eye settings')
  const result: Record<string, unknown> = {}
  for (const id of keys) {
    const value = (obj as Record<string, unknown>)[id],
      c = eyeFields[id]
    if (
      typeof c.default === 'string'
        ? !/^#[a-f\d]{6}$/i.test(value as string)
        : !Number.isFinite(value) || (value as number) < c.min || (value as number) > c.max
    )
      throw Error('Invalid eye setting · ' + c.label)
    result[id] = value
  }
  return result
}
export function checkedSides(sides: Record<string, Record<string, unknown>>): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(sides).map(([side, values]) => {
      if (!['left', 'right'].includes(side)) throw Error('Invalid eye side')
      return [
        side,
        checkedFields(
          values,
          Object.keys(eyeFields).filter(id => Object.hasOwn(values, id)),
        ),
      ]
    }),
  )
}

const proceduralFormat = 'exhuman.procedural-eyes/1'
export function materialPreset(look: EyeLookFields, name: string): EyePresetFile {
  const creator = creatorEyesOn(look)
  const keys = creator ? opticalKeys : Object.keys(eyeFields)
  const fields = (side: string): Record<string, unknown> => {
    const values = eyeLook(look, side)
    return Object.fromEntries(keys.map(id => [id, values[id] ?? eyeFields[id].default]))
  }
  const base = creator ? eyePresetFile(look.creatorEyes, name) : {format: proceduralFormat, name: name.slice(0, 72)}
  return {...base, left: fields('left'), right: fields('right')}
}
export function readMaterialPreset(input: unknown): EyePresetFile {
  const item = typeof input === 'string' ? JSON.parse(input) : input
  const studio = [proceduralFormat, 'humanoit.procedural-eyes/1', 'ultrahuman.procedural-eyes/1'].includes(item?.format)
  if (typeof item?.name !== 'string') throw Error('Choose an eye settings JSON file.')
  const base = studio ? {format: proceduralFormat, name: item.name.slice(0, 72)} : readEyePreset(item)
  if (!studio && !item.left && !item.right) return base
  const keys = studio ? Object.keys(eyeFields) : opticalKeys
  return {...base, left: checkedFields(item.left, keys), right: checkedFields(item.right, keys)}
}
export function applyMaterialPreset(look: EyeLookFields, preset: EyePresetFile): void {
  look.eyeSource = preset.eyes ? 'creator' : 'studio'
  if (preset.eyes) look.creatorEyes = checkedPair(preset.eyes)
  for (const [id, value] of Object.entries(preset.left || {})) {
    paintEye(look, 'both', id, value)
    if (value !== preset.right![id]) paintEye(look, 'right', id, preset.right![id])
  }
}
