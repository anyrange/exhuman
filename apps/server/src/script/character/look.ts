// skin, eyes, brows, lashes, lips and makeup: tables of values that one command writes each.
import * as Effect from 'effect/Effect'
import {seenTone} from '@exhuman/contracts'
import {readFile} from 'node:fs/promises'
import {parsePicture, sha256Of} from '../../match/index.ts'
import {absolute} from '../../services/Files.ts'
import {changeLine} from '../changes.ts'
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
  same,
  sideGroups,
  valuesOf,
  type Field,
  type Issues,
  type Side,
} from './check.ts'
import {linesOf, type Edit, type Section} from './section.ts'

const PERCENT = {kind: 'number', min: 0, max: 100} as const

interface Control {
  readonly key: string
  readonly label: string
  readonly type?: string
  readonly min?: number
  readonly max?: number
  readonly default: unknown
  readonly value: unknown
}

const controlField = ({key, label, type, min, max, default: initial, value}: Control): Field => ({
  key,
  label,
  kind: type === 'color' ? 'color' : 'number',
  min,
  max,
  now: value,
  initial,
})

/** A section that is one table of fields and one command. */
const table = (
  name: string,
  fieldsOf: (reader: Parameters<Section['get']>[0]) => ReturnType<typeof readTable>,
  edit: (values: Readonly<Record<string, unknown>>) => {command: string; input: Readonly<Record<string, unknown>>},
): Section => ({
  plan: (reader, value) =>
    Effect.gen(function* () {
      const fields = yield* fieldsOf(reader)
      const wanted = readObject(reader.issues, name, value)
      if (wanted === undefined) return []
      const some = differing(readFields(reader.issues, name, wanted, fields))
      return some.length ? [{...edit(valuesOf(some)), changes: linesOf(some), path: name}] : []
    }),
  get: reader => Effect.map(fieldsOf(reader), fields => orNothing(given(fields))),
})

const readTable = (
  {read}: Parameters<Section['get']>[0],
  command: string,
  input: unknown,
  fields: (answer: any) => ReadonlyArray<Field>,
) => Effect.map(read(command, input), fields)

export const lipsSection = table(
  'lips',
  reader =>
    readTable(reader, 'look.params', {section: 'lips'}, ({lips}) =>
      (lips.controls as Array<Control>).map(controlField),
    ),
  values => ({command: 'lips.set', input: {values}}),
)

export const browsSection = table(
  'brows',
  reader =>
    readTable(reader, 'hair.params', {}, ({brows}) => [
      {key: 'color', kind: 'color', now: brows.color},
      {key: 'density', ...PERCENT, now: brows.density, initial: 68},
      {key: 'length', ...PERCENT, now: brows.length, initial: 0},
      {key: 'softness', ...PERCENT, now: brows.softness, initial: 0},
      {key: 'lift', ...PERCENT, now: brows.lift, initial: 0},
      {key: 'thickness', ...PERCENT, now: brows.thickness, initial: 50},
      {key: 'arch', ...PERCENT, now: brows.arch, initial: 50},
    ]),
  values => ({command: 'brows.set', input: values}),
)

export const lashesSection = table(
  'lashes',
  reader =>
    readTable(reader, 'hair.params', {}, ({lashes}) => [
      {key: 'shape', kind: 'choice', choices: ['default', ...lashes.shapes], now: lashes.shape, initial: 'default'},
      {key: 'color', kind: 'color', now: lashes.dye},
      ...Object.entries(lashes.values).map(([key, now]): Field => ({
        key,
        kind: 'number',
        min: 0,
        max: 1,
        now,
        initial: lashes.defaults[key],
      })),
    ]),
  ({shape, color, ...values}) => ({
    command: 'lashes.set',
    input: {
      ...(shape === undefined ? {} : {shape}),
      ...(color === undefined ? {} : {color}),
      ...(Object.keys(values).length ? {values} : {}),
    },
  }),
)

const skinFields = (skin: any): ReadonlyArray<Field> =>
  (skin.groups as Array<{controls: Array<Control>}>).flatMap(({controls}) => controls.map(controlField))

const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/** The moles, with what is left out filled in the way `skin.set` does. */
const readMarks = (issues: Issues, value: unknown) => {
  const list: ReadonlyArray<unknown> = value === null ? [] : Array.isArray(value) ? value : [undefined]
  const marks = list.map(item => ({size: 2, depth: 60, ...(isPlain(item) ? item : {})}) as Record<string, unknown>)
  if (marks.every(mark => ['x', 'y', 'size', 'depth'].every(key => typeof mark[key] === 'number')))
    return marks.map(({x, y, size, depth}) => ({x, y, size, depth}))
  issues.add('skin.marks', 'expected [{x, y, size, depth}, ...] in mm')
  return undefined
}

interface Photo {
  readonly from: ReadonlyArray<{readonly picture: string; readonly sha256: string}>
  readonly strength: number
}

/** `'face.png'`, or `{pictures: ['face.png', 'left.png'], strength: 80}`. */
const readPhoto = (issues: Issues, value: unknown) => {
  if (value === null || value === 'none') return {pictures: [], strength: 0}
  const {pictures, strength = 100} = (isPlain(value) ? value : {pictures: value}) as Record<string, unknown>
  const list = Array.isArray(pictures) ? pictures : [pictures]
  if (
    list.length >= 1 &&
    list.length <= 4 &&
    list.every((item): item is string => typeof item === 'string' && item !== '') &&
    typeof strength === 'number' &&
    strength >= 0 &&
    strength <= 100
  )
    return {pictures: list, strength}
  issues.add('skin.photo', "expected 'face.png', {pictures: ['face.png'], strength: 0..100} or 'none'")
  return undefined
}

const AREA = /@[\d.]+,[\d.]+,[\d.]+,[\d.]+$/

/** Whether the skin was read from this picture, as the file is now. One that is gone still counts. */
const isFrom = (picture: string, cwd: string | undefined, from: Photo['from'][number]) =>
  Effect.promise(async () => {
    const parsed = parsePicture(picture)
    if ('bad' in parsed) return false
    const path = absolute(parsed.path, cwd),
      part = parsed.area ? `@${parsed.area.join()}` : ''
    const bytes = await readFile(path).catch(() => undefined)
    if (bytes === undefined) return from.picture === path + part
    // One file may have several paths.
    return sha256Of(bytes) === from.sha256 && (part ? from.picture.endsWith(part) : !AREA.test(from.picture))
  })

const planPhoto = Effect.fnUntraced(function* (
  {issues, cwd}: Parameters<Section['plan']>[0],
  value: unknown,
  now: Photo | undefined,
) {
  const wanted = readPhoto(issues, value)
  if (wanted === undefined) return []
  const {pictures, strength} = wanted
  const edit = (input: Readonly<Record<string, unknown>>, change: string): ReadonlyArray<Edit> => [
    {command: 'skin.photo', input, changes: [change], path: 'skin.photo'},
  ]
  if (!pictures.length) return now ? edit({picture: 'none'}, changeLine('skin.photo', now.from.length, 'none')) : []
  const there =
    now !== undefined &&
    now.from.length === pictures.length &&
    (yield* Effect.forEach(pictures, (picture, i) => isFrom(picture, cwd, now.from[i]!))).every(Boolean)
  if (there)
    return now.strength === strength ? [] : edit({strength}, changeLine('skin.photo.strength', now.strength, strength))
  const [picture, ...also] = pictures
  return edit({picture, ...(also.length ? {also} : {}), strength}, changeLine('skin.photo', null, pictures.join(', ')))
})

export const skinSection: Section = {
  plan: (reader, value) =>
    Effect.gen(function* () {
      const {read, issues} = reader
      const {skin} = yield* read('look.params', {section: 'skin'})
      const wanted = readObject(issues, 'skin', value)
      if (wanted === undefined) return []
      const tones: ReadonlyArray<string> = skin.tones
      const own = typeof wanted.tone === 'number' ? {...wanted, tone: tones[wanted.tone] ?? wanted.tone} : wanted
      const last = tones.length - 1
      if (typeof own.tone === 'number') issues.add('skin.tone', `${own.tone} is outside 0 to ${last}; or give a color`)
      if (own.tone !== undefined && own.color !== undefined)
        issues.add('skin', 'give color (as seen in a picture) or tone (the pigment), not both')
      const plain: ReadonlyArray<Field> = [
        // Only the pigment is stored, so a color is there when the pigment is the one it stands for.
        {
          key: 'color',
          kind: 'color',
          now: isHex(own.color) && seenTone(own.color) === skin.tone ? own.color.toLowerCase() : skin.tone,
        },
        ...(typeof own.tone === 'number' ? [] : [{key: 'tone', kind: 'color', now: skin.tone} as const]),
        {
          key: 'library',
          kind: 'choice',
          choices: Object.keys(skin.libraries),
          now: skin.library,
          initial: 'procedural',
        },
      ]
      const base = readFields(issues, 'skin', pick(own, ['color', 'tone', 'library']), plain)
      const controls = readFields(issues, 'skin', own, skinFields(skin), [
        'color',
        'tone',
        'library',
        'finish',
        'marks',
        'photo',
      ])
      const photo = own.photo === undefined ? [] : yield* planPhoto(reader, own.photo, skin.photo)
      const marks = own.marks === undefined ? undefined : readMarks(issues, own.marks)
      const marked = marks !== undefined && JSON.stringify(marks) !== JSON.stringify(skin.marks ?? [])
      const finish =
        own.finish === undefined
          ? undefined
          : readChoice(
              issues,
              'skin.finish',
              own.finish ?? 'Natural',
              (skin.finishes as Array<string>).map(id => ({id})),
            )
      // A finish is a set of values. It is there when only values given here differ from it.
      const worn: {finish: string; changed: ReadonlyArray<string>} | undefined = skin.base
      const there =
        finish === undefined ||
        (worn?.finish === finish && worn.changed.every(key => controls.some(({field}) => field.key === key)))
      const some = there ? differing(controls) : controls
      const both = differing(base)
      if (there && !some.length && !both.length && !marked) return photo
      return [
        {
          command: 'skin.set',
          input: {
            ...valuesOf(both),
            ...(there ? {} : {finish}),
            ...(marked ? {marks} : {}),
            ...(some.length ? {values: valuesOf(some)} : {}),
          },
          changes: [
            ...linesOf(both),
            ...(there ? [] : [changeLine('skin.finish', skin.finish ?? 'custom', finish)]),
            ...(marked ? [changeLine('skin.marks', skin.marks?.length ?? 0, marks.length)] : []),
            ...linesOf(differing(controls)),
          ],
          path: 'skin',
        },
        ...photo,
      ]
    }),
  get: ({read}) =>
    Effect.gen(function* () {
      const {skin} = yield* read('look.params', {section: 'skin'})
      const base: {finish: string; changed: ReadonlyArray<string>} | undefined = skin.base
      // A finish and what differs from it, when that is shorter than the values alone.
      const values = given(skinFields(skin))
      const named = base !== undefined && base.changed.length < Object.keys(values).length
      const own = Object.fromEntries(
        skinFields(skin)
          .filter(({key}) => base?.changed.includes(key))
          .map(({key, now}) => [key, now]),
      )
      return {
        tone: skin.tone,
        ...(named && base.finish !== 'Natural' ? {finish: base.finish, ...own} : values),
        ...(skin.marks?.length ? {marks: skin.marks} : {}),
        ...(skin.photo ? {photo: toldPhoto(skin.photo)} : {}),
        ...(skin.library === 'procedural' ? {} : {library: skin.library}),
      }
    }),
}

const toldPhoto = ({from, strength}: Photo) => {
  const pictures = from.map(({picture}) => picture)
  return pictures.length === 1 && strength === 100 ? pictures[0] : {pictures, strength}
}

const pick = (value: Readonly<Record<string, unknown>>, keys: ReadonlyArray<string>) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)))

const eyeFields = (eyes: any) => {
  const side = (name: Side): ReadonlyArray<Field> =>
    (eyes.fields as Array<Control>).map(field => controlField({...field, value: eyes.sides[name][field.key]}))
  return {left: side('left'), right: side('right')}
}

export const eyesSection: Section = {
  plan: ({read, issues}, value) =>
    Effect.gen(function* () {
      const {eyes} = yield* read('look.params', {section: 'eyes'})
      const wanted = readObject(issues, 'eyes', typeof value === 'number' ? {preset: value} : value)
      if (wanted === undefined) return []
      const {preset, ...values} = wanted
      if (preset !== undefined) {
        if (Object.keys(values).length)
          issues.add('eyes', 'give a preset or fields, not both: a field replaces the preset')
        if (!(typeof preset === 'number' && Number.isInteger(preset) && preset >= 1 && preset <= eyes.presets)) {
          issues.add('eyes.preset', `got ${JSON.stringify(preset)}, expected 1 to ${eyes.presets}`)
          return []
        }
        if (eyes.preset.left === preset && eyes.preset.right === preset) return []
        return [
          {
            command: 'eyes.preset',
            input: {index: preset},
            changes: [changeLine('eyes.preset', eyes.preset.left, preset)],
            path: 'eyes',
          },
        ]
      }
      const sides = readSides(issues, 'eyes', values, eyeFields(eyes))
      if (eyes.source !== 'creator') return eyeEdits(sides)
      // The fields only show once the preset eyes make way for them.
      const first = sides.left[0] ?? sides.right[0]
      if (first === undefined) return []
      return [
        {
          command: 'eyes.set',
          input: {side: sides.left[0] ? 'left' : 'right', values: valuesOf([first])},
          changes: ['eyes: fields in place of the preset'],
          path: 'eyes',
        },
      ]
    }),
  get: ({read, note}) =>
    Effect.gen(function* () {
      const {eyes} = yield* read('look.params', {section: 'eyes'})
      if (eyes.source !== 'creator') return orNothing(givenSides(eyeFields(eyes)))
      const {left, right} = eyes.preset
      if (left !== null && left === right) return {preset: left}
      note('eyes: these eyes come from a project and are not one of the presets.')
      return undefined
    }),
}

const eyeEdits = (sides: Parameters<typeof sideGroups>[0]): ReadonlyArray<Edit> =>
  sideGroups(sides).map(({side, wanted}) => ({
    command: 'eyes.set',
    input: {side, values: valuesOf(wanted)},
    changes: linesOf(wanted),
    path: 'eyes',
  }))

const LAYERS = ['Foundation', 'Eyes', 'Blush', 'Lips'] as const
type Layer = (typeof LAYERS)[number]
/** What takes a layer off, and what a layer that was asked for has at least. */
const OFF = {Foundation: {bApplyFoundation: false}, Eyes: {Type: 'None'}, Blush: {Type: 'None'}, Lips: {Type: 'None'}}
const LEFT_COLORS = ['LeftPrimaryColor', 'LeftSecondaryColor']

const layerFields = (makeup: any, layer: Layer): ReadonlyArray<Field> => [
  ...Object.entries(makeup.layers[layer]).map(([key, now]): Field => {
    if (key === 'Type') return {key, kind: 'choice', choices: makeup.types[layer], now, initial: 'None'}
    if (typeof now === 'boolean') return {key, kind: 'flag', now, initial: false}
    if (typeof now === 'string') return {key, kind: 'color', now}
    return {key, kind: 'number', min: 0, max: key === 'PresetIndex' ? 34 : 1, now}
  }),
  ...(layer === 'Eyes'
    ? LEFT_COLORS.filter(key => !(key in makeup.layers.Eyes)).map((key): Field => ({
        key,
        kind: 'color',
        choices: ['none'],
        now: 'none',
        initial: 'none',
      }))
    : []),
]

export const makeupSection: Section = {
  plan: ({read, issues}, value) =>
    Effect.gen(function* () {
      const {makeup} = yield* read('look.params', {section: 'makeup'})
      const none = Object.fromEntries(LAYERS.map(layer => [layer, 'none']))
      const wanted = readObject(issues, 'makeup', value === null || value === 'none' ? none : value)
      if (wanted === undefined) return []
      const names = Object.keys(wanted).flatMap(key => {
        const layer = readChoice(
          issues,
          `makeup.${key}`,
          key,
          LAYERS.map(id => ({id})),
        )
        return layer === undefined ? [] : [[layer as Layer, wanted[key]] as const]
      })
      return names.flatMap(([layer, asked]): ReadonlyArray<Edit> => {
        const path = `makeup.${layer}`
        const off = asked === null || asked === 'none'
        const own = off ? OFF[layer] : readObject(issues, path, asked)
        if (own === undefined) return []
        const fields = layerFields(makeup, layer)
        const values = readFields(
          issues,
          path,
          layer === 'Foundation' && !off ? {bApplyFoundation: true, ...own} : own,
          fields,
        )
        const has = (key: string) => values.some(({field}) => field.key === key)
        if (has('PresetIndex') && has('Color'))
          issues.add(path, 'give PresetIndex or Color, not both: a preset sets the color')
        if (!off && layer !== 'Foundation' && !has('Type') && same(makeup.layers[layer].Type, 'None'))
          issues.add(`${path}.Type`, `is missing; it is one of ${makeup.types[layer].slice(1).join(', ')}`)
        const some = differing(values)
        return some.length
          ? [{command: 'makeup.set', input: {layer, values: valuesOf(some)}, changes: linesOf(some), path}]
          : []
      })
    }),
  get: ({read}) =>
    Effect.gen(function* () {
      const {makeup} = yield* read('look.params', {section: 'makeup'})
      const worn = LAYERS.filter(layer => {
        const [key, off] = Object.entries(OFF[layer])[0]!
        return !same(makeup.layers[layer][key], off)
      })
      return orNothing(
        Object.fromEntries(
          worn.map(layer => {
            // The color of a preset is made from the skin it was put on; the color itself is the exact form.
            const told = layerFields(makeup, layer).filter(
              ({key}) => key !== 'PresetIndex' && key !== 'bApplyFoundation',
            )
            return [layer, given(told)]
          }),
        ),
      )
    }),
}
