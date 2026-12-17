// JSON Schema (from GET /v1/commands) → form fields, and form values → command
// input. This is what makes every command reachable from the palette without a
// bespoke panel. Pure functions, unit tested in test/schema-form.test.ts.
import type {JsonSchema} from '../api/types.ts'

export type FieldKind = 'string' | 'number' | 'integer' | 'boolean' | 'enum' | 'color' | 'list' | 'record' | 'json'

export interface FormField {
  key: string
  kind: FieldKind
  required: boolean
  description?: string
  defaultValue?: unknown
  min?: number
  max?: number
  options?: string[]
  /** For lists: the kind of each item. */
  item?: 'string' | 'number' | 'json'
}

/** Raw form state: text for text-like inputs, booleans for checkboxes; absent = not given. */
export type FormValues = Record<string, string | boolean | undefined>

const COLOR = /^\^#\[0-9a-fA-F\]\{6\}\$$/

function simpleType(schema: JsonSchema): string | undefined {
  if (Array.isArray(schema.type)) return schema.type.find(t => t !== 'null')
  return schema.type
}

function variants(schema: JsonSchema): JsonSchema[] {
  return schema.anyOf ?? schema.oneOf ?? [schema]
}

export function fieldKind(schema: JsonSchema): Pick<FormField, 'kind' | 'options' | 'item'> {
  const list = variants(schema).filter(v => simpleType(v) !== 'null')
  if (list.length > 1) {
    // "#hex or 'none'" and similar: a string field with suggestions.
    const consts = list
      .filter(v => v.const !== undefined || v.enum)
      .flatMap(v => v.enum ?? [v.const])
      .map(String)
    const rest = list.filter(v => v.const === undefined && !v.enum)
    if (rest.length === 1 && simpleType(rest[0]!) === 'string') {
      return COLOR.test(rest[0]!.pattern ?? '') && !consts.length ? {kind: 'color'} : {kind: 'string', options: consts}
    }
    return {kind: 'json'}
  }
  const s = list[0] ?? schema
  if (s.enum) return {kind: 'enum', options: s.enum.map(String)}
  if (s.const !== undefined) return {kind: 'enum', options: [String(s.const)]}
  switch (simpleType(s)) {
    case 'string':
      return COLOR.test(s.pattern ?? '') ? {kind: 'color'} : {kind: 'string'}
    case 'number':
      return {kind: 'number'}
    case 'integer':
      return {kind: 'integer'}
    case 'boolean':
      return {kind: 'boolean'}
    case 'array': {
      const item = s.items ? simpleType(s.items) : undefined
      return {
        kind: 'list',
        item: item === 'number' || item === 'integer' ? 'number' : item === 'string' ? 'string' : 'json',
      }
    }
    case 'object':
      return s.additionalProperties && typeof s.additionalProperties === 'object' && !s.properties
        ? {kind: 'record'}
        : {kind: 'json'}
    default:
      return {kind: 'json'}
  }
}

export function fieldsFromSchema(schema: JsonSchema): FormField[] {
  const required = new Set(schema.required ?? [])
  return Object.entries(schema.properties ?? {}).map(([key, prop]) => {
    const field: FormField = {key, ...fieldKind(prop), required: required.has(key) && prop.default === undefined}
    if (prop.description) field.description = prop.description
    if (prop.default !== undefined) field.defaultValue = prop.default
    const min = prop.minimum ?? prop.exclusiveMinimum,
      max = prop.maximum ?? prop.exclusiveMaximum
    if (min !== undefined) field.min = min
    if (max !== undefined) field.max = max
    return field
  })
}

/** The initial raw value for a field (defaults shown, but only sent when changed). */
export function initialValue(field: FormField): string | boolean | undefined {
  if (field.kind === 'boolean') return typeof field.defaultValue === 'boolean' ? field.defaultValue : undefined
  return undefined
}

function parseNumber(text: string, integer: boolean): number {
  const n = Number(text)
  if (text.trim() === '' || !Number.isFinite(n)) throw Error('expects a number')
  if (integer && !Number.isInteger(n)) throw Error('expects a whole number')
  return n
}

function looseScalar(text: string): unknown {
  const t = text.trim()
  if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(t)) return Number(t)
  if (t === 'true' || t === 'false') return t === 'true'
  return t
}

function parseValue(field: FormField, raw: string | boolean): unknown {
  if (field.kind === 'boolean') return !!raw
  const text = String(raw)
  switch (field.kind) {
    case 'number':
      return parseNumber(text, false)
    case 'integer':
      return parseNumber(text, true)
    case 'color':
      if (!/^#[0-9a-fA-F]{6}$/.test(text.trim())) throw Error('expects a #RRGGBB color')
      return text.trim()
    case 'list': {
      if (text.trim().startsWith('[')) return JSON.parse(text)
      const parts = text
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
      return parts.map(p =>
        field.item === 'number' ? parseNumber(p, false) : field.item === 'string' ? p : looseScalar(p),
      )
    }
    case 'record': {
      if (text.trim().startsWith('{')) return JSON.parse(text)
      const out: Record<string, unknown> = {}
      for (const part of text
        .split(/[\n,]/)
        .map(s => s.trim())
        .filter(Boolean)) {
        const eq = part.indexOf('=')
        if (eq < 1) throw Error(`expects key=value pairs, got "${part}"`)
        out[part.slice(0, eq).trim()] = looseScalar(part.slice(eq + 1))
      }
      return out
    }
    case 'json':
      try {
        return JSON.parse(text)
      } catch {
        return looseScalar(text)
      }
    default:
      return text
  }
}

/** Turn raw form values into a command input; empty optional fields are omitted. */
export function buildInput(
  fields: FormField[],
  values: FormValues,
): {input: Record<string, unknown>; errors: Record<string, string>} {
  const input: Record<string, unknown> = {}
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const raw = values[field.key]
    const empty = raw === undefined || (typeof raw === 'string' && raw.trim() === '')
    if (empty) {
      if (field.required) errors[field.key] = 'required'
      continue
    }
    try {
      input[field.key] = parseValue(field, raw)
    } catch (error) {
      errors[field.key] = (error as Error).message
    }
  }
  return {input, errors}
}

/** The reverse, for prefilling the form from an example input. */
export function valuesFromInput(fields: FormField[], input: Record<string, unknown>): FormValues {
  const values: FormValues = {}
  for (const field of fields) {
    const v = input[field.key]
    if (v === undefined) continue
    if (field.kind === 'boolean') values[field.key] = !!v
    else if (field.kind === 'list' && Array.isArray(v) && v.every(x => typeof x !== 'object'))
      values[field.key] = v.join(', ')
    else if (
      field.kind === 'record' &&
      v &&
      typeof v === 'object' &&
      Object.values(v).every(x => typeof x !== 'object')
    ) {
      values[field.key] = Object.entries(v)
        .map(([k, x]) => `${k}=${x}`)
        .join(', ')
    } else values[field.key] = typeof v === 'string' ? v : JSON.stringify(v)
  }
  return values
}
