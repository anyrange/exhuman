// Inspects a command's top-level zod input fields without importing zod at runtime,
// keeping CLI startup fast for commands that do not need schema evaluation.
import type {ZodType} from 'zod'

/** Every top-level input field, unwrapped, with its description and kind. */
export interface FieldInfo {
  key: string
  kind: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'record' | 'object' | 'unknown'
  description?: string
  optional: boolean
  defaultValue?: unknown
  values?: string[]
  item?: FieldInfo['kind']
}

function unwrap(schema: any): {inner: any; optional: boolean; defaultValue?: unknown} {
  let inner = schema
  let optional = false
  let defaultValue: unknown
  for (let i = 0; i < 8; i++) {
    const type = inner?.def?.type
    if (type === 'optional' || type === 'nullable') {
      optional = true
      inner = inner.def.innerType
      continue
    }
    if (type === 'default' || type === 'prefault') {
      optional = true
      const v = inner.def.defaultValue
      defaultValue = typeof v === 'function' ? v() : v
      inner = inner.def.innerType
      continue
    }
    if (type === 'pipe') {
      inner = inner.def.in
      continue
    }
    break
  }
  return {inner, optional, defaultValue}
}

function kindOf(schema: any): FieldInfo['kind'] {
  const type = schema?.def?.type
  if (type === 'string') return 'string'
  if (type === 'number' || type === 'int') return 'number'
  if (type === 'boolean') return 'boolean'
  if (type === 'enum' || type === 'literal') return 'enum'
  if (type === 'array') return 'array'
  if (type === 'record') return 'record'
  if (type === 'object') return 'object'
  if (type === 'union') {
    const kinds = new Set((schema.def.options as any[]).map(o => kindOf(unwrap(o).inner)))
    if (kinds.size === 1) return [...kinds][0]!
  }
  return 'unknown'
}

export function fields(schema: ZodType): FieldInfo[] {
  const {inner} = unwrap(schema)
  if (inner?.def?.type !== 'object') return []
  return Object.entries(inner.shape as Record<string, any>).map(([key, value]) => {
    const {inner: field, optional, defaultValue} = unwrap(value)
    const kind = kindOf(field)
    const info: FieldInfo = {key, kind, optional, description: value.description ?? field.description}
    if (defaultValue !== undefined) info.defaultValue = defaultValue
    if (kind === 'enum')
      info.values =
        field.def.type === 'literal' ? field.def.values.map(String) : Object.values(field.def.entries).map(String)
    if (kind === 'array') info.item = kindOf(unwrap(field.def.element).inner)
    return info
  })
}
