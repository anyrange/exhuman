// pose, hands and feet.
import * as Effect from 'effect/Effect'
import {changeLine, told} from '../changes.ts'
import {
  differing,
  given,
  givenSides,
  isPlain,
  orNothing,
  readChoice,
  readFields,
  readObject,
  same,
  sideGroups,
  SIDES,
  valuesOf,
  type Choice,
  type Field,
  type Issues,
  type Plain,
  type Side,
  type Wanted,
} from './check.ts'
import {linesOf, type Edit, type Reader, type Section} from './section.ts'

type Triple = readonly [number, number, number]
interface Joint {
  readonly id: string
  readonly rotation: Triple
  readonly translation: Triple
}

const isTriple = (value: unknown): value is Triple =>
  Array.isArray(value) && value.length === 3 && value.every(item => typeof item === 'number' && Number.isFinite(item))

const closeTo = (a: Triple, b: Triple) => a.every((value, index) => Math.abs(value - b[index]!) <= 1e-3)
const isRest = (triple: Triple) => closeTo(triple, [0, 0, 0])

const poseFields = ({amount, correctives}: {amount: number; correctives: boolean}): ReadonlyArray<Field> => [
  {key: 'amount', kind: 'number', min: 0, max: 100, now: amount, initial: 100},
  {key: 'correctives', kind: 'flag', now: correctives, initial: true},
]

const readJoint = (issues: Issues, path: string, value: unknown) => {
  const rest = {rotation: [0, 0, 0], translation: [0, 0, 0]} as const
  const own = value === null ? rest : Array.isArray(value) ? {rotation: value} : readObject(issues, path, value)
  if (own === undefined) return {}
  const part = (key: 'rotation' | 'translation') => {
    const triple = (own as Plain)[key]
    if (triple === undefined) return {}
    if (isTriple(triple)) return {[key]: triple}
    issues.add(`${path}.${key}`, `got ${JSON.stringify(triple)}, expected [x, y, z]`)
    return {}
  }
  return {...part('rotation'), ...part('translation')} as Partial<Record<'rotation' | 'translation', Triple>>
}

export const poseSection: Section = {
  plan: ({read, fixed, issues}, value) =>
    Effect.gen(function* () {
      const now = yield* read('pose.params', {})
      const {poses}: {poses: ReadonlyArray<Choice>} = yield* fixed('catalog.list', {kind: 'poses'})
      const wanted = readObject(issues, 'pose', typeof value === 'string' ? {pose: value} : value)
      if (wanted === undefined) return []
      const pose =
        wanted.pose === undefined
          ? undefined
          : readChoice(
              issues,
              'pose.pose',
              wanted.pose,
              poses.some(({id}) => id === now.pose) ? poses : [...poses, {id: String(now.pose)}],
            )
      const values = differing(readFields(issues, 'pose', wanted, poseFields(now), ['pose', 'joints']))
      const known: ReadonlyArray<Joint> = now.joints
      const edits: Array<Edit> = []
      const turned = pose !== undefined && pose !== now.pose
      if (turned || values.length)
        edits.push({
          command: 'pose.set',
          input: {...(turned ? {pose} : {}), ...valuesOf(values)},
          changes: [...(turned ? [changeLine('pose', now.pose, pose)] : []), ...linesOf(values)],
          path: 'pose',
        })
      if (wanted.joints === null) {
        if (known.some(({rotation, translation}) => !isRest(rotation) || !isRest(translation)))
          edits.push({command: 'pose.clear', input: {}, changes: ['pose.joints: cleared'], path: 'pose.joints'})
      } else if (wanted.joints !== undefined) {
        const joints = readObject(issues, 'pose.joints', wanted.joints) ?? {}
        for (const [name, turn] of Object.entries(joints)) {
          const path = `pose.joints.${name}`
          const id = readChoice(issues, path, name, known)
          const own = readJoint(issues, path, turn)
          const joint = known.find(other => other.id === id)
          if (joint === undefined) continue
          const parts = Object.entries(own).filter(([key, triple]) => !closeTo(joint[key as 'rotation'], triple))
          if (parts.length)
            edits.push({
              command: 'pose.joint',
              input: {joint: joint.id, ...Object.fromEntries(parts)},
              changes: parts.map(([key, triple]) =>
                changeLine(key === 'rotation' ? path : `${path}.${key}`, joint[key as 'rotation'], triple),
              ),
              path,
            })
        }
      }
      // A new pose can bring its own joints.
      return turned ? edits.slice(0, 1) : edits
    }),
  get: ({read, note}) =>
    Effect.gen(function* () {
      const now = yield* read('pose.params', {})
      const values = given(poseFields(now))
      const joints = (now.joints as ReadonlyArray<Joint>).flatMap(
        ({id, rotation, translation}): ReadonlyArray<readonly [string, unknown]> => {
          if (isRest(translation)) return isRest(rotation) ? [] : [[id, rotation]]
          return [[id, {...(isRest(rotation) ? {} : {rotation}), translation}]]
        },
      )
      if (now.offsets) note('pose: the per-joint offsets of an imported pose are not part of this form.')
      if (!joints.length && !Object.keys(values).length) return now.pose
      return {pose: now.pose, ...values, ...(joints.length ? {joints: Object.fromEntries(joints)} : {})}
    }),
}

type Area = 'hands' | 'feet'
type Digits = Readonly<Record<string, unknown>>

interface DigitRow {
  readonly key: string
  readonly label: string
  readonly min: number
  readonly max: number
  readonly left: number
  readonly right: number
}
interface DigitParams {
  readonly controls: ReadonlyArray<DigitRow>
  readonly presets: ReadonlyArray<{id: string; label: string; values: Readonly<Record<string, number>>}>
}

const PLATE = {hands: 'fingerPlate', feet: 'toePlate'} as const
const NAILS = {
  hands: ['thumb', 'index', 'middle', 'ring', 'pinky'],
  feet: ['bigtoe', 'indextoe', 'middletoe', 'ringtoe', 'littletoe'],
} as const

const digit = (digits: Digits, side: Side, id: string): number => {
  const own = digits[side]
  const value = isPlain(own) && typeof own[id] === 'number' ? own[id] : digits[id]
  return typeof value === 'number' ? value : 0
}

const hex = (value: number) => `#${Math.round(value).toString(16).padStart(6, '0')}`

/** The nail polish of a side, as hands.set takes it. */
const polishOf = (digits: Digits, area: Area, side: Side): string => {
  const plate = PLATE[area]
  if (digit(digits, side, `${plate}Tint`) <= 0) return 'none'
  const nails = NAILS[area].map(id => digit(digits, side, `${id}NailPaint`))
  if (nails.every(value => value > 0)) return nails.map(value => hex(value - 1)).join(',')
  const channel = (name: string) => digit(digits, side, plate + name)
  return hex(channel('Red') * 65536 + channel('Green') * 256 + channel('Blue'))
}

const POLISH = /^(none|#[0-9a-f]{6}(,#[0-9a-f]{6}){0,4})$/

const readPolish = (issues: Issues, path: string, value: unknown): string | undefined => {
  const text = value === null ? 'none' : Array.isArray(value) ? value.join(',') : value
  const polish = typeof text === 'string' ? text.toLowerCase().replaceAll(' ', '') : ''
  const colors = polish.split(',').length
  if (POLISH.test(polish) && (colors === 1 || colors === 5)) return polish
  issues.add(
    path,
    `got ${JSON.stringify(value)}, expected "none", a color like "#b3123a" or a list of five, thumb first`,
  )
  return undefined
}

/** Lacquered nails, by the names a script uses. */
const nailFields = (digits: Digits, side: Side): ReadonlyArray<Field & {control: string}> =>
  [
    {key: 'length', control: 'fingerPlateEdge', kind: 'number', min: 0, max: 15, initial: 0, now: 0},
    {key: 'opacity', control: 'fingerPlateTint', kind: 'number', min: 0, max: 100, now: 0},
    {key: 'gloss', control: 'fingerPlateGloss', kind: 'number', min: -50, max: 50, initial: 0, now: 0},
  ].map(field => ({...field, kind: 'number', now: digit(digits, side, field.control)}))

const poseControls = ({controls}: DigitParams, side: Side): ReadonlyArray<Field> =>
  controls.map(({key, label, min, max, ...now}) => ({key, label, kind: 'number', min, max, now: now[side], initial: 0}))

const readDigits = Effect.fnUntraced(function* ({read}: Reader, area: Area) {
  const params: DigitParams = (yield* read('pose.params', {}))[area]
  const digits: {value?: unknown} = yield* read('state.get', {path: 'digits'}).pipe(
    Effect.catch(() => Effect.succeed({value: {}})),
  )
  return {params, digits: isPlain(digits.value) ? digits.value : {}}
})

const digitSection = (area: Area): Section => ({
  plan: (reader, value) =>
    Effect.gen(function* () {
      const {issues} = reader
      const {params, digits} = yield* readDigits(reader, area)
      const rest = value === null ? {preset: null, polish: 'none'} : typeof value === 'string' ? {preset: value} : value
      const wanted = readObject(issues, area, rest)
      if (wanted === undefined) return []
      const apart = ['preset', 'polish', ...(area === 'hands' ? ['nails'] : [])]
      const readSide = (side: Side) => {
        const own = wanted[side] === undefined ? undefined : readObject(issues, `${area}.${side}`, wanted[side])
        const at = (key: string) => (own?.[key] === undefined ? area : `${area}.${side}`)
        const pick = (key: string) => own?.[key] ?? (own?.[key] === null ? null : wanted[key])
        const fields = poseControls(params, side)
        const presets = params.presets.map(({id, label}) => ({id, name: label}))
        const asked = pick('preset')
        const preset =
          asked === undefined || asked === null ? asked : readChoice(issues, `${at('preset')}.preset`, asked, presets)
        const start = params.presets.find(({id}) => id === preset)?.values
        // A preset is a whole gesture: what it does not name is at rest.
        const base =
          asked === undefined
            ? []
            : fields.map(field => ({field, path: `${area}.${field.key}`, to: start?.[field.key] ?? 0}))
        const said = [
          ...readFields(issues, area, wanted, fields, [...apart, ...SIDES]),
          ...(own === undefined ? [] : readFields(issues, `${area}.${side}`, own, fields, apart)),
        ]
        const values = new Map<string, Wanted>([...base, ...said].map(item => [item.field.key, item]))
        const polish = pick('polish')
        const nails = area === 'hands' ? pick('nails') : undefined
        const table = nails === undefined ? undefined : readObject(issues, `${at('nails')}.nails`, nails)
        return {
          values: [...values.values()],
          polish: polish === undefined ? undefined : readPolish(issues, `${at('polish')}.polish`, polish),
          nails:
            table === undefined
              ? []
              : readFields(issues, 'hands.nails', table, nailFields(digits, side)).map(item => ({
                  ...item,
                  field: {...item.field, key: (item.field as Field & {control: string}).control},
                })),
        }
      }
      const sides = {left: readSide('left'), right: readSide('right')}
      const command = `${area}.set`
      const edits: Array<Edit> = sideGroups({left: sides.left.values, right: sides.right.values}).map(
        ({side, wanted: some}) => ({
          command,
          input: {side, values: valuesOf(some)},
          changes:
            some.length > 6 ? [`${area}${side === 'both' ? '' : `.${side}`}: ${gesture(wanted, side)}`] : linesOf(some),
          path: area,
        }),
      )
      const paint = SIDES.flatMap(side => {
        const [now, to] = [polishOf(digits, area, side), sides[side].polish]
        return to === undefined || same(now, to) ? [] : [{side, now, to}]
      })
      const together = paint.length === 2 && paint[0]!.to === paint[1]!.to
      for (const {side, now, to} of together ? paint.slice(0, 1) : paint)
        edits.push({
          command,
          input: {side: together ? 'both' : side, polish: to},
          changes: [changeLine(`${area}${together ? '' : `.${side}`}.polish`, now, to)],
          path: area,
        })
      for (const {side, wanted: some} of sideGroups({left: sides.left.nails, right: sides.right.nails})) {
        const values = valuesOf(some)
        edits.push({
          command,
          input: {
            side,
            kind: 'shape',
            values: {...('fingerPlateEdge' in values ? {fingerPlates: 100} : {}), ...values},
          },
          changes: linesOf(some),
          path: area,
        })
      }
      return edits
    }),
  get: reader =>
    Effect.gen(function* () {
      const {params, digits} = yield* readDigits(reader, area)
      const fields = {left: poseControls(params, 'left'), right: poseControls(params, 'right')}
      const both = SIDES.flatMap(side => fields[side])
      const preset = params.presets.find(({values}) => both.every(({key, now}) => same(now, values[key] ?? 0)))
      const [left, right] = SIDES.map(side => polishOf(digits, area, side)) as [string, string]
      const polish = (text: string) => (text.includes(',') ? text.split(',') : text)
      const values = preset === undefined ? givenSides(fields) : {preset: preset.id}
      const own = (side: Side, text: string) => ({...(isPlain(values[side]) ? values[side] : {}), polish: polish(text)})
      const lacquer =
        left === right
          ? left === 'none'
            ? {}
            : {polish: polish(left)}
          : {left: own('left', left), right: own('right', right)}
      const nails = {left: nailsOf(digits, 'left', left), right: nailsOf(digits, 'right', right)}
      const shaped = area === 'hands' && told(nails.left) === told(nails.right) ? orNothing(nails.left) : undefined
      const all = {...values, ...lacquer, ...(shaped === undefined ? {} : {nails: shaped})}
      const [only] = Object.keys(all)
      return Object.keys(all).length === 1 && only === 'preset' ? preset?.id : orNothing(all)
    }),
})

/** A coat of hands.set covers 92 %; only another opacity is worth telling. */
const nailsOf = (digits: Digits, side: Side, polish: string) => {
  const {opacity, ...rest} = given(nailFields(digits, side))
  return {...rest, ...(polish === 'none' || opacity === 92 ? {} : {opacity})}
}

const gesture = (wanted: Plain, side: Side | 'both') => {
  const own = side === 'both' ? wanted : ((wanted[side] as Plain | undefined) ?? wanted)
  const preset = own.preset ?? wanted.preset
  return typeof preset === 'string' ? preset : preset === null ? 'at rest' : 'new gesture'
}

export const handsSection = digitSection('hands')
export const feetSection = digitSection('feet')
