import {controls, expressions, allExpressionPresets, allPresets} from '../head/catalog.ts'
import {anatomy} from '../head/anatomy.ts'
import {accents} from '../portrait/accents.ts'
import {appearanceControls} from '../portrait/complexion.ts'
import {validateLipLook} from './map.ts'
import type {EditorState} from '../types/state.ts'
import type {CheckedLipPreset, LipFinishControl, LipRecipe, LipValues, PresetValueTable} from '../types/B05.ts'

// Only the named lip controls travel between characters. The same id can
// appear in two domains, e.g. upperLip means fullness or movement.
const mouth = controls.filter(c => c.group === 'Mouth').map(c => c.id)
const profile = anatomy.Lips.map(c => c.id) as string[]
const pose = expressions.filter(c => c.group === 'Mouth' || c.id === 'jawOpen').map(c => c.id)
const finish: LipFinishControl[] = [...appearanceControls, ...accents].filter(c => c.group === 'Lips')
const sides = ['left', 'right']
const pick = (keys: (string | number)[], obj?: LipValues | null, defaults?: LipValues | null): LipValues =>
  Object.fromEntries(keys.map(k => [k, obj?.[k] ?? defaults?.[k] ?? 0]))
const expression = (head: EditorState['head']): LipValues | undefined =>
  typeof head.expression === 'string'
    ? (allExpressionPresets as PresetValueTable)[head.expression]?.values
    : head.expression
const invalid = (): Error => Error('Invalid lip preset.')
const object = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v)

export function captureLipPreset(s: EditorState): LipRecipe {
  if (s.engine !== 'epic' || !s.head) throw Error('Select a Creator face to save lips.')
  const {head, look} = s
  const material = Object.fromEntries(finish.map(c => [c.id, look[c.id] ?? c.default ?? 0]))
  if (look.lipMap != null) material.lipMap = look.lipMap
  return {
    values: pick(mouth, head.values, (allPresets as PresetValueTable)[head.preset]?.values),
    anatomy: Object.fromEntries(
      sides.map(side => [side, pick(profile, head.anatomy?.[side] as LipValues | undefined)]),
    ),
    expression: pick(pose, expression(head)),
    look: material,
  }
}

function checkedFields(src: LipValues, keys: (string | number)[], min: number, max: number): LipValues {
  if (!object(src)) throw invalid()
  const values = pick(keys, src)
  for (const n of Object.values(values)) if (!Number.isFinite(n) || n < min || n > max) throw invalid()
  return values
}

// any: an unvalidated JSON row; each field is checked before it is copied
export function checkedLipRecipe(row: any): LipRecipe {
  if (!object(row) || !object(row.anatomy) || !object(row.look)) throw invalid()
  const values = checkedFields(row.values, mouth, -100, 100)
  const layers = Object.fromEntries(sides.map(k => [k, checkedFields(row.anatomy[k], profile, -100, 100)]))
  const expression = checkedFields(row.expression, pose, 0, 1)
  validateLipLook(row.look)
  const look: LipRecipe['look'] = {}
  for (const c of finish) {
    const v = row.look[c.id] ?? c.default ?? 0
    if (
      c.type === 'color'
        ? typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)
        : !Number.isFinite(v) || v < (c.min ?? 0) || v > (c.max ?? 100)
    )
      throw invalid()
    look[c.id] = v
  }
  if (row.look.lipMap != null) look.lipMap = row.look.lipMap
  return {values, anatomy: layers, expression, look}
}

// any: an unvalidated JSON row (lips.json); checkedLipRecipe checks the recipe fields
export function checkedLipPreset(row: any): CheckedLipPreset {
  if (
    !object(row) ||
    typeof row.id !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(row.id) ||
    typeof row.name !== 'string' ||
    !row.name.trim() ||
    row.name.length > 64 ||
    typeof row.thumb !== 'string' ||
    row.thumb.length > 64000 ||
    !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(row.thumb)
  )
    throw invalid()
  return {id: row.id, name: row.name.trim(), thumb: row.thumb, ...checkedLipRecipe(row)}
}

export function applyLipPreset(s: EditorState, recipe: unknown, withPose = true): void {
  const {head} = s
  const next = checkedLipRecipe(recipe)
  // Omit explicit zeros where the current identity has no nonzero default.
  // Restoring a neutral preset on an identity with naturally full lips
  // requires an explicit zero on its fullness sliders.
  const base = (allPresets as PresetValueTable)[head.preset]?.values
  const write = (dest: Record<string, unknown>, source: LipValues, defaults?: LipValues): void => {
    for (const [key, v] of Object.entries(source)) {
      if (v === (defaults?.[key] ?? 0)) delete dest[key]
      else dest[key] = v
    }
  }
  write((head.values ??= {}), next.values, base)
  const layers = (head.anatomy ??= {})
  for (const k of sides) write((layers[k] ??= {}) as Record<string, unknown>, next.anatomy[k])
  if (withPose) {
    head.expression = {...expression(head)}
    write(head.expression, next.expression)
  }
  delete s.look.lipMap
  Object.assign(s.look, next.look)
}

const same = (a: Record<string, unknown>, b: Record<string, unknown>): boolean =>
  Object.keys(a).every(k => a[k] === b[k])
export function matchesLipPreset(current: LipRecipe, recipe: LipRecipe, withPose = true): boolean {
  return (
    same(current.values, recipe.values) &&
    sides.every(k => same(current.anatomy[k], recipe.anatomy[k])) &&
    (!withPose || same(current.expression, recipe.expression)) &&
    current.look.lipMap === recipe.look.lipMap &&
    same(current.look, recipe.look)
  )
}
