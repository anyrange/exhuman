// face and expression.
import * as Effect from 'effect/Effect'
import {
  differing,
  given,
  givenSides,
  isPlain,
  orNothing,
  readChoice,
  readFields,
  readObject,
  readSides,
  readValue,
  same,
  sideGroups,
  SIDES,
  valuesOf,
  type Field,
  type Plain,
  type Side,
  type Wanted,
} from './check.ts'
import {changeLine} from '../changes.ts'
import {FACE_PHOTO, planPhoto, toldPhoto} from './photo.ts'
import {linesOf, type Edit, type Section} from './section.ts'

interface Row {
  readonly key: string
  readonly label: string
  readonly min: number
  readonly max: number
}

const AREAS = ['cheeks', 'chin', 'forehead'] as const

const shapeFields = (rows: ReadonlyArray<Row & {value: number}>): ReadonlyArray<Field> =>
  rows.map(({key, label, min, max, value}) => ({key, label, kind: 'number', min, max, now: value, initial: 0}))

const partFields = (groups: Readonly<Record<string, ReadonlyArray<Row & Record<Side, number>>>>) => {
  const rows = Object.values(groups).flat()
  const side = (name: Side): ReadonlyArray<Field> =>
    rows.map(row => ({
      key: row.key,
      label: row.label,
      kind: 'number',
      min: row.min,
      max: row.max,
      now: row[name],
      initial: 0,
    }))
  return {left: side('left'), right: side('right')}
}

const AGE_PARTS = ['lines', 'texture', 'tone', 'shape'] as const
type Age = Readonly<Record<'years' | (typeof AGE_PARTS)[number], number>>

const ageFields = (now: Age | undefined): ReadonlyArray<Field> => [
  {key: 'years', kind: 'number', min: 18, max: 90, now: now?.years},
  ...AGE_PARTS.map(key => ({key, kind: 'number', min: 0, max: 200, now: now?.[key] ?? 100, initial: 100}) as const),
]

/** The years alone when every part is at its normal strength. */
const aged = (age: Age) => {
  const parts = given(ageFields(age).slice(1))
  return Object.keys(parts).length ? {years: age.years, ...parts} : age.years
}

const smoothFields = (values: Readonly<Record<string, number>>): ReadonlyArray<Field> =>
  AREAS.map(key => ({key, kind: 'number', min: 0, max: 100, now: values[key] ?? 0, initial: 0}))

export const faceSection: Section = {
  plan: (reader, value) =>
    Effect.gen(function* () {
      const {read, issues} = reader
      const {shape, smoothing, age, likeness} = yield* read('face.params', {section: 'shape'})
      const {anatomy} = yield* read('face.params', {section: 'anatomy'})
      const [whole, parts, smooth] = [shapeFields(shape), partFields(anatomy), smoothFields(smoothing)]
      const all = value === null ? Object.fromEntries([...whole, ...parts.left].map(({key}) => [key, null])) : value
      const wanted = readObject(
        issues,
        'face',
        value === null ? {...(all as Plain), smooth: 0, age: null, photo: null} : all,
      )
      if (wanted === undefined) return []
      // Every key belongs to one of the two tables; a wrong one is looked up in both.
      const named = readFields(issues, 'face', wanted, [...whole, ...parts.left], [...SIDES, 'smooth', 'age', 'photo'])
      const isPart = ({field}: Wanted) => parts.left.includes(field)
      const both = Object.fromEntries(named.filter(isPart).map(({field, to}) => [field.key, to]))
      const own = (side: Side) => (wanted[side] === undefined ? {} : {[side]: wanted[side]})
      const sides = readSides(issues, 'face', {...both, ...own('left'), ...own('right')}, parts)
      const edits: Array<Edit> = []
      const shaped = differing(named.filter(item => !isPart(item)))
      if (shaped.length)
        edits.push({command: 'face.set', input: {values: valuesOf(shaped)}, changes: linesOf(shaped), path: 'face'})
      for (const {side, wanted: some} of sideGroups(sides))
        edits.push({
          command: 'face.set',
          input: {values: valuesOf(some), anatomy: true, side},
          changes: linesOf(some),
          path: 'face',
        })
      if (wanted.smooth !== undefined) {
        const areas = isPlain(wanted.smooth)
          ? wanted.smooth
          : Object.fromEntries(AREAS.map(area => [area, wanted.smooth]))
        const some = differing(readFields(issues, 'face.smooth', areas, smooth))
        if (some.length)
          edits.push({
            command: 'face.smooth',
            input: {values: valuesOf(some)},
            changes: linesOf(some),
            path: 'face.smooth',
          })
      }
      if (wanted.age === null || wanted.age === 'none') {
        if (age !== undefined)
          edits.push({
            command: 'face.age',
            input: {years: 'none'},
            changes: [changeLine('face.age', age.years, 'none')],
            path: 'face.age',
          })
      } else if (wanted.age !== undefined) {
        const own = isPlain(wanted.age) ? wanted.age : {years: wanted.age}
        if (own.years === undefined && age === undefined) issues.add('face.age', 'give the years, from 18 to 90')
        const some = differing(readFields(issues, 'face.age', own, ageFields(age)))
        const {years, ...values} = valuesOf(some)
        if (some.length)
          edits.push({
            command: 'face.age',
            input: {...(years === undefined ? {} : {years}), values},
            changes: linesOf(some),
            path: 'face.age',
          })
      }
      // Last: it starts from the face that the rest makes.
      if (wanted.photo !== undefined) edits.push(...(yield* planPhoto(reader, FACE_PHOTO, wanted.photo, likeness)))
      return edits
    }),
  get: ({read}) =>
    Effect.gen(function* () {
      const {shape, smoothing, age, likeness} = yield* read('face.params', {section: 'shape'})
      const {anatomy} = yield* read('face.params', {section: 'anatomy'})
      const smooth = orNothing(given(smoothFields(smoothing)))
      return orNothing({
        ...given(shapeFields(shape)),
        ...givenSides(partFields(anatomy)),
        ...(smooth === undefined ? {} : {smooth}),
        ...(age === undefined ? {} : {age: aged(age)}),
        ...(likeness === undefined ? {} : {photo: toldPhoto(likeness)}),
      })
    }),
}

const GAZE = ['lookX', 'lookY'] as const

const channelFields = (channels: ReadonlyArray<Row & {value: number}>): ReadonlyArray<Field> =>
  channels.map(({key, label, min, max, value}) => ({key, label, kind: 'number', min, max, now: value, initial: 0}))

type Presets = ReadonlyArray<{id: string; name: string; values: Readonly<Record<string, number>>}>

export const expressionSection: Section = {
  plan: ({read, fixed, issues}, value) =>
    Effect.gen(function* () {
      const {expression} = yield* read('face.params', {section: 'expression'})
      const {expressions}: {expressions: Presets} = yield* fixed('catalog.list', {kind: 'expressions'})
      const fields = channelFields(expression.channels)
      const wanted =
        value === null
          ? {preset: 'neutral'}
          : typeof value === 'string'
            ? {preset: value}
            : readObject(issues, 'expression', value)
      if (wanted === undefined) return []
      const {gaze} = wanted as {gaze?: unknown}
      const looks = GAZE.map((key, index) => {
        const field = fields.find(other => other.key === key)!
        return {field, path: 'expression.gaze', to: Array.isArray(gaze) ? gaze[index] : gaze === null ? 0 : undefined}
      })
      if (gaze !== undefined && gaze !== null && !(Array.isArray(gaze) && gaze.length === 2))
        issues.add('expression.gaze', 'expected [x, y], each from -1 to 1')
      else if (gaze !== undefined) for (const {path, to, field} of looks) readValue(issues, path, to, field)
      const own = [
        ...readFields(issues, 'expression', wanted, fields, ['preset', 'gaze']),
        ...(gaze === undefined ? [] : looks),
      ]
      const preset =
        wanted.preset === undefined ? undefined : readChoice(issues, 'expression.preset', wanted.preset, expressions)
      if (preset === undefined) {
        const some = differing(own)
        return some.length
          ? [{command: 'face.expression', input: {values: valuesOf(some)}, changes: linesOf(some), path: 'expression'}]
          : []
      }
      const start = expressions.find(({id}) => id === preset)?.values ?? {}
      const differs = fields.some(field => {
        const said = own.find(({field: other}) => other.key === field.key)
        return !same(field.now, said === undefined ? (start[field.key] ?? 0) : said.to)
      })
      if (!differs) return []
      return [
        {
          command: 'face.expression',
          input: {preset, values: valuesOf(own)},
          changes: [`expression: ${preset}${own.length ? ' with its own values' : ''}`],
          path: 'expression',
        },
      ]
    }),
  get: ({read, fixed}) =>
    Effect.gen(function* () {
      const {expression} = yield* read('face.params', {section: 'expression'})
      const {expressions}: {expressions: Presets} = yield* fixed('catalog.list', {kind: 'expressions'})
      const fields = channelFields(expression.channels)
      const {lookX = 0, lookY = 0, ...values} = given(fields)
      if (!Object.keys(values).length && !lookX && !lookY) return undefined
      const preset = expressions.find(({values: own}) =>
        fields.every(({key, now}) => GAZE.some(look => look === key) || same(now, own[key] ?? 0)),
      )
      const gaze = lookX || lookY ? {gaze: [lookX, lookY]} : {}
      if (preset !== undefined) return 'gaze' in gaze ? {preset: preset.id, ...gaze} : preset.id
      return {preset: 'neutral', ...gaze, ...values}
    }),
}
