// body: measurements as pins, and the shape of breasts and glutes.
import * as Effect from 'effect/Effect'
import {
  camel,
  differing,
  given,
  givenSides,
  loose,
  orNothing,
  readFields,
  readObject,
  readSides,
  same,
  sideGroups,
  valuesOf,
  type Field,
  type Side,
} from './check.ts'
import {linesOf, type Edit, type Section} from './section.ts'

interface Params {
  readonly controls: ReadonlyArray<{
    key: string
    label: string
    value: number
    min: number
    max: number
    pinned: boolean
    /** Read from a picture by `exh match`. */
    estimated: boolean
    readOnly: boolean
  }>
  readonly detail: Readonly<Record<Region, {controls: ReadonlyArray<TissueRow>}>>
}
type TissueRow = {key: string; label: string; min: number; max: number} & Record<Side, number | null>

const REGIONS = ['breasts', 'glutes'] as const
type Region = (typeof REGIONS)[number]

/** body.params answers in hundredths. */
const hundredths = (value: number) => Math.round(value * 100) / 100

const measures = ({controls}: Params): ReadonlyArray<Field & {pinned: boolean}> =>
  controls
    .filter(({readOnly}) => !readOnly)
    .map(({key, label, value, min, max, pinned, estimated}) => ({
      key,
      label,
      kind: 'number',
      min,
      max,
      now: pinned || estimated ? value : undefined,
      initial: null,
      pinned: pinned || estimated,
    }))

const tissue = ({detail}: Params, region: Region) => {
  const side = (name: Side): ReadonlyArray<Field> =>
    detail[region].controls.map(row => ({...row, kind: 'number', now: row[name] ?? 0, initial: 0}))
  return {left: side('left'), right: side('right')}
}

const nothing = (fields: ReadonlyArray<Field>) => Object.fromEntries(fields.map(({key}) => [key, null]))

export const bodySection: Section = {
  plan: ({read, issues}, value) =>
    Effect.gen(function* () {
      const params: Params = yield* read('body.params', {detail: true})
      const wanted = readObject(issues, 'body', value)
      if (wanted === undefined) return []
      const fields = measures(params)
      const height = params.controls.find(({key}) => key === 'height')
      const taller = typeof wanted.height === 'number' && height !== undefined && !same(height.value, wanted.height)
      // The ranges move with the height, so the others are checked against them once it is set.
      // They also move with each other: a whole body, as a match or character.get gives it, can lie outside
      // the ranges of the present one.
      const whole = fields.filter(({key}) => typeof wanted[camel(key)] === 'number').length > WHOLE
      const ranges = fields.map(field =>
        field.key === 'height' ? field : taller ? wider(field) : whole ? further(field) : field,
      )
      const values = readFields(issues, 'body', wanted, ranges, [...REGIONS, 'pin'])
      const pins = pinsOf(wanted.pin)
      if (wanted.pin !== undefined && pins === undefined)
        issues.add('body.pin', 'expected a list like ["hip", "chest"]')
      const held = (pins ?? []).flatMap((name, index) => {
        const field = fields.find(({key}) => loose(key) === loose(name))
        if (field === undefined) issues.add(`body.pin[${index}]`, `there is no measurement "${name}"`)
        return field === undefined || field.pinned ? [] : [field]
      })
      const off = differing(values).filter(({to}) => to === null)
      const set = differing(values).filter(
        ({to, field}) => to !== null && !(field.now !== undefined && close(field.now, to)),
      )
      const now = taller ? set.filter(({field}) => field.key === 'height') : set
      const outside = now.some(({field, to}) => {
        const {min = -Infinity, max = Infinity} = fields.find(({key}) => key === field.key) ?? {}
        return typeof to === 'number' && (to < min || to > max)
      })
      const edits: Array<Edit> = []
      if (off.length)
        edits.push({
          command: 'body.pin',
          input: {keys: off.map(({field}) => field.key), off: true},
          changes: off.map(({path}) => `${path}: unpinned`),
          path: 'body',
        })
      if (now.length || held.length)
        edits.push({
          command: 'body.set',
          input: {
            values: valuesOf(now),
            ...(held.length ? {pin: held.map(({key}) => key)} : {}),
            ...(outside ? {force: true} : {}),
          },
          changes: [
            ...now.map(({path, field, to}) => {
              const before = params.controls.find(({key}) => key === field.key)?.value
              return `${path}: ${before} → ${String(to)}`
            }),
            ...held.map(({key}) => `body.${camel(key)}: pinned`),
          ],
          path: 'body',
          notes: ({missed}: {missed?: ReadonlyArray<string>}) =>
            taller ? [] : (missed ?? []).map(text => `body: ${text} (pins that pull against each other)`),
        })
      for (const region of REGIONS) {
        if (wanted[region] === undefined) continue
        const sides = tissue(params, region)
        const shape =
          wanted[region] === null ? nothing(sides.left) : readObject(issues, `body.${region}`, wanted[region])
        if (shape === undefined) continue
        for (const {side, wanted: some} of sideGroups(readSides(issues, `body.${region}`, shape, sides)))
          edits.push({
            command: 'body.detail',
            input: {region, side, values: valuesOf(some)},
            changes: linesOf(some),
            path: `body.${region}`,
          })
      }
      return edits
    }),
  get: ({read}) =>
    Effect.gen(function* () {
      const params: Params = yield* read('body.params', {detail: true})
      const shapes = REGIONS.flatMap(region => {
        const shape = orNothing(givenSides(tissue(params, region)))
        return shape === undefined ? [] : [[region, shape] as const]
      })
      return orNothing({...given(measures(params)), ...Object.fromEntries(shapes)})
    }),
}

const close = (now: unknown, to: unknown) =>
  typeof now === 'number' && typeof to === 'number' && Math.abs(hundredths(now) - to) <= 0.006

/** From this many measurements on they describe a body together. */
const WHOLE = 4
const further = (field: Field): Field => ({
  ...field,
  min: (field.min ?? 0) - 0.15 * Math.abs(field.min ?? 0),
  max: (field.max ?? 0) + 0.15 * Math.abs(field.max ?? 0),
})
const wider = (field: Field): Field => ({...field, min: (field.min ?? 0) - 40, max: (field.max ?? 0) + 40})

const pinsOf = (value: unknown): ReadonlyArray<string> | undefined =>
  value === undefined || value === null
    ? []
    : Array.isArray(value) && value.every(item => typeof item === 'string')
      ? value
      : undefined
