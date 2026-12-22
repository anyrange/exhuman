// Packages describe geometry, never executable code, URLs or filesystem paths.
// Validate embedded project copies through the same boundary as new installs.
import * as Effect from 'effect/Effect'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import * as SchemaIssue from 'effect/SchemaIssue'
import {fingers, toes} from '../extremities/controls.ts'
import type {BandLayout} from '../types/conform.ts'

export const accessoryFormat = 'exhuman-accessories-1'
export const maxAccessoryBytes = 128 * 1024
export const mandrelRadius = 84
export const isBandStack = (design: BandLayout): boolean => design.bands.length > 1 && !design.paths.length
export const back = Math.PI * mandrelRadius
// The blank template is also the initial state of the drawing editor.
export function blankAccessory() {
  return readAccessory({
    packageId: 'blank',
    version: 1,
    design: {
      id: 'band',
      name: 'New band',
      digit: 'ring',
      side: 'right',
      bands: [{y: 0, width: 24}],
      fit: {height: 40, scale: 100, clearance: 0.2, thickness: 1.8, roundness: 90},
      finish: {color: '#edece9', roughness: 0.2, metalness: 0.96},
    },
  })
}
const number = (min: number, max: number) => Schema.Finite.check(Schema.isBetween({minimum: min, maximum: max}))
const optional = Schema.optional
const withDefault = <S extends Schema.Top>(schema: S, value: S['Encoded']) =>
  Schema.withDecodingDefault<S>(Effect.succeed(value))(schema)
const label = Schema.Trim.check(Schema.isPattern(/^[^\x00-\x1f\x7f]{1,64}$/))
const packageId = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,63}$/))
const version = Schema.Int.check(Schema.isGreaterThan(0))
const width = number(1, 80)
const height = number(-75, 75)
const band = Schema.Struct({y: height, width})
const path = Schema.Struct({
  points: Schema.mutable(Schema.Array(Schema.mutable(Schema.Tuple([number(-back, back), height])))).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(64),
  ),
  width,
  closed: optional(Schema.Boolean),
  lift: optional(number(0, 6)),
})
const fields = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/)),
  name: label,
  side: Schema.Literals(['left', 'right', 'both']),
  digit: optional(Schema.Literals([...fingers, ...toes])),
  fit: Schema.Struct({
    height: number(0, 100),
    scale: number(40, 150),
    thickness: number(0.5, 4),
    clearance: number(0, 5),
    roundness: number(0, 100),
    turn: withDefault(number(-180, 180), 0),
    inclination: optional(number(-15, 15)),
    bandShadow: optional(number(0, 100)),
  }),
  finish: Schema.Struct({
    color: Schema.String.check(Schema.isPattern(/^#[\da-f]{6}$/i)),
    metalness: number(0, 1),
    roughness: number(0, 1),
  }),
  fitSpan: optional(number(0.1, 1)),
  gauge: withDefault(number(1, 80), 6),
  bands: withDefault(Schema.mutable(Schema.Array(band)).check(Schema.isMaxLength(8)), []),
  paths: withDefault(Schema.mutable(Schema.Array(path)).check(Schema.isMaxLength(48)), []),
})

/** Why a design cannot be made into a mesh, or true when it can. */
function buildable({bands, paths}: typeof fields.Type): true | string {
  if (!bands.length && !paths.length) return 'Add at least one band or path.'
  let rows = bands.length * 128
  for (const {width, y} of bands) if (Math.abs(y) + width / 2 > 76) return 'Band extends beyond the pattern.'
  for (const {points, closed} of paths) {
    if (closed && points.length < 3) return 'A closed path needs three points.'
    if (!closed) rows++
    for (let i = closed ? 0 : 1; i < points.length; i++) {
      const [x, y] = points[i],
        [u, v] = points.at(i - 1)!
      if (Math.hypot(x - u, y - v) < 0.01) return 'Remove repeated points.'
      rows += Math.max(2, Math.ceil(Math.abs(x - u) / 6))
    }
  }
  return rows <= 1024 || 'Simplify the pattern to fit the mesh budget.'
}
const design = fields.check(Schema.makeFilter(buildable))
const snapshot = Schema.Struct({packageId, version, design})
const collection = Schema.Struct({
  // Packages written for Humanoit are the same format.
  format: Schema.Literals([accessoryFormat, 'humanoit-accessories-1']),
  id: packageId,
  version,
  title: label,
  designs: Schema.mutable(Schema.Array(design)).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(32),
    Schema.makeFilter(list => new Set(list.map(d => d.id)).size === list.length || 'Duplicate design ID.'),
  ),
})

const issuesOf = SchemaIssue.makeFormatterStandardSchemaV1()
/** Decode strictly: a key the schema does not name is an error, never dropped. */
function validate<S extends Schema.Codec<unknown, unknown>>(schema: S, input: unknown): S['Type'] {
  const result = Schema.decodeUnknownResult(schema)(input, {onExcessProperty: 'error'})
  if (Result.isSuccess(result)) return result.success
  const [issue] = issuesOf(result.failure.issue).issues
  throw Error(`Invalid accessory ${issue?.path?.map(String).join('.') || 'package'}. ${issue?.message ?? ''}`)
}
export const readAccessory = (input: unknown) => validate(snapshot, input)
export function accessoryPackage(input: unknown) {
  const pack = validate(collection, input)
  if (new TextEncoder().encode(JSON.stringify(pack)).length > maxAccessoryBytes)
    throw Error('Accessory package exceeds 128 KB.')
  return pack
}
export function parseAccessories(text: string) {
  if (new TextEncoder().encode(text).length > maxAccessoryBytes) throw Error('Accessory package exceeds 128 KB.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw Error('Choose a valid JSON accessory package.')
  }
  return accessoryPackage(data)
}
