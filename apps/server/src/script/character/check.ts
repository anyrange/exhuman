// Reads what a declared character asks for. Every mistake is collected with its path, none is thrown,
// so that one answer names them all.
import {closestNames, InvalidInput} from '@exhuman/contracts'
import {told} from '../changes.ts'

export interface Issues {
  readonly add: (path: string, message: string) => void
  /** All mistakes in one error, or undefined. */
  readonly error: () => InvalidInput | undefined
}

export const makeIssues = (): Issues => {
  // What both sides share is read once for each of them.
  const found = new Set<string>()
  return {
    add: (path, message) => found.add(path === '' ? message : `${path}: ${message}`),
    error: () =>
      found.size === 0
        ? undefined
        : new InvalidInput({
            reason: `${found.size > 1 ? `${found.size} mistakes: ` : ''}${[...found].join('; ')}`,
            hint: 'Nothing was changed. `exh describe character` lists what each section takes.',
          }),
  }
}

/** One value of the character: what it may be and what it is now. */
export interface Field {
  readonly key: string
  readonly label?: string | undefined
  readonly kind: 'number' | 'color' | 'choice' | 'flag'
  readonly min?: number | undefined
  readonly max?: number | undefined
  /** What a choice may be; for a color, the words it takes besides #rrggbb. */
  readonly choices?: ReadonlyArray<string> | undefined
  readonly now: unknown
  /** What `null` stands for; left out when there is no such value. */
  readonly initial?: unknown
}

/** A checked value and the field it is for. */
export interface Wanted {
  readonly field: Field
  readonly path: string
  readonly to: unknown
}

export type Plain = Readonly<Record<string, unknown>>

export const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A name without case or punctuation: `highHip` is `high-hip`. */
export const loose = (name: unknown) =>
  String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

export const camel = (key: string) => key.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())

/** Values are printed with three decimals, so what is printed must count as the same. */
const SAME = 6e-4

export const same = (now: unknown, to: unknown): boolean => {
  if (typeof now === 'number' && typeof to === 'number') return Math.abs(now - to) <= SAME
  if (typeof now === 'string' && typeof to === 'string') return now.toLowerCase() === to.toLowerCase()
  return (now ?? null) === (to ?? null)
}

const meant = (names: ReadonlyArray<string>) => (names.length ? `; did you mean ${names.join(' or ')}?` : '')

export interface Choice {
  readonly id: string
  readonly name?: string | null | undefined
  readonly about?: string | undefined
}

const wordsOf = (text: string) =>
  text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map(word => word.replace(/s$/, ''))
    .filter(word => word.length > 2)

const nearest = (name: string, choices: ReadonlyArray<Choice>) => {
  const wanted = wordsOf(name)
  const alike = choices.filter(({id, name: called, about}) =>
    wordsOf(`${id} ${called ?? ''} ${about ?? ''}`).some(word => wanted.includes(word)),
  )
  const near = closestNames(
    name,
    choices.map(({id}) => id),
  )
  // What a thing is described with says more than a similar spelling.
  return [...new Set([...alike.map(({id}) => id), ...near])].slice(0, alike.length || 3)
}

/** The choice that `value` names, by id or by name. */
export const readChoice = (
  issues: Issues,
  path: string,
  value: unknown,
  choices: ReadonlyArray<Choice>,
): string | undefined => {
  const found =
    typeof value === 'string'
      ? (choices.find(({id}) => id === value) ??
        choices.find(({id, name}) => loose(id) === loose(value) || (name ? loose(name) === loose(value) : false)))
      : undefined
  if (found !== undefined) return found.id
  const near = nearest(String(value), choices)
  issues.add(
    path,
    `got ${JSON.stringify(value)}${near.length ? meant(near) : `; it is one of ${choices.map(({id}) => id).join(', ')}`}`,
  )
  return undefined
}

export const unknownKey = (issues: Issues, path: string, key: string, keys: ReadonlyArray<string>) => {
  const near = closestNames(key, keys)
  const list = keys.length <= 8 || (!near.length && keys.length <= 24)
  issues.add(
    path === '' ? key : `${path}.${key}`,
    `does not exist${list ? (keys.length ? `; there is ${keys.join(', ')}` : '; there is nothing to set') : meant(near)}`,
  )
}

export const readObject = (issues: Issues, path: string, value: unknown): Plain | undefined => {
  if (isPlain(value)) return value
  issues.add(path, `got ${JSON.stringify(value)}, expected an object`)
  return undefined
}

const HEX = /^#[0-9a-f]{6}$/i

/** The value for a field, or undefined after a mistake. */
export const readValue = (issues: Issues, path: string, value: unknown, field: Field): unknown => {
  const wrong = (expected: string) => {
    issues.add(path, `got ${JSON.stringify(value)}, expected ${expected}`)
    return undefined
  }
  if (value === null) return field.initial === undefined ? wrong('a value: it has no default') : field.initial
  switch (field.kind) {
    case 'number': {
      const {min = -Infinity, max = Infinity} = field
      if (typeof value !== 'number') return wrong(`a number from ${told(min)} to ${told(max)}`)
      if (value >= min - SAME && value <= max + SAME) return Math.min(max, Math.max(min, value))
      issues.add(path, `${value} is outside ${told(min)} to ${told(max)}`)
      return undefined
    }
    case 'flag':
      return typeof value === 'boolean' ? value : wrong('true or false')
    case 'color': {
      const words = field.choices ?? []
      if (typeof value === 'string' && (HEX.test(value) || words.includes(value))) return value.toLowerCase()
      return wrong(['a color like "#3b2417"', ...words.map(word => `"${word}"`)].join(' or '))
    }
    case 'choice':
      return readChoice(
        issues,
        path,
        value,
        (field.choices ?? []).map(id => ({id})),
      )
  }
}

const fieldNamed = (fields: ReadonlyArray<Field>, key: string) =>
  fields.find(field => field.key === key) ??
  fields.find(field => loose(field.key) === loose(key)) ??
  fields.find(field => field.label !== undefined && loose(field.label) === loose(key))

/** What an object says for `fields`. Keys in `apart` are the caller's to read. */
export const readFields = (
  issues: Issues,
  path: string,
  value: Plain,
  fields: ReadonlyArray<Field>,
  apart: ReadonlyArray<string> = [],
): ReadonlyArray<Wanted> =>
  Object.entries(value).flatMap(([key, item]) => {
    if (apart.includes(key) || item === undefined) return []
    const field = fieldNamed(fields, key)
    const at = `${path}.${key}`
    if (field === undefined) {
      unknownKey(issues, path, key, [...apart, ...fields.map(({key: name}) => camel(name))])
      return []
    }
    const to = readValue(issues, at, item, field)
    return to === undefined ? [] : [{field, path: `${path}.${camel(field.key)}`, to}]
  })

export const differing = (wanted: ReadonlyArray<Wanted>) => wanted.filter(({field, to}) => !same(field.now, to))

export const valuesOf = (wanted: ReadonlyArray<Wanted>) =>
  Object.fromEntries(wanted.map(({field, to}) => [field.key, to]))

export type Side = 'left' | 'right'
export const SIDES = ['left', 'right'] as const

export interface Sided {
  readonly left: ReadonlyArray<Wanted>
  readonly right: ReadonlyArray<Wanted>
}

/** Values for both sides at the top, and `left` and `right` for what one side has of its own. */
export const readSides = (
  issues: Issues,
  path: string,
  value: Plain,
  fields: Readonly<Record<Side, ReadonlyArray<Field>>>,
  apart: ReadonlyArray<string> = [],
): Sided => {
  const read = (side: Side) => {
    const own = value[side] === undefined ? undefined : readObject(issues, `${path}.${side}`, value[side])
    const both = readFields(issues, path, value, fields[side], [...SIDES, ...apart])
    const only = own === undefined ? [] : readFields(issues, `${path}.${side}`, own, fields[side])
    return [...both.filter(({field}) => !only.some(other => other.field.key === field.key)), ...only]
  }
  return {left: read('left'), right: read('right')}
}

export interface SideGroup {
  readonly side: Side | 'both'
  readonly wanted: ReadonlyArray<Wanted>
}

/** What differs, in as few edits as possible: one for both sides, one for each side's own. */
export const sideGroups = ({left, right}: Sided): ReadonlyArray<SideGroup> => {
  const [l, r] = [differing(left), differing(right)]
  const twin = (among: ReadonlyArray<Wanted>, {field, to}: Wanted) =>
    among.some(other => other.field.key === field.key && same(other.to, to))
  const groups: ReadonlyArray<SideGroup> = [
    {side: 'both', wanted: l.filter(wanted => twin(r, wanted))},
    {side: 'left', wanted: l.filter(wanted => !twin(r, wanted))},
    {side: 'right', wanted: r.filter(wanted => !twin(l, wanted))},
  ]
  return groups.filter(({wanted}) => wanted.length > 0)
}

const printed = (value: unknown) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value)

/** The values that are not the default, the way a script writes them. */
export const given = (fields: ReadonlyArray<Field>): Record<string, unknown> =>
  Object.fromEntries(
    fields
      .filter(({now, initial}) => now !== null && now !== undefined && !same(now, initial))
      .map(({key, now}) => [camel(key), printed(now)]),
  )

/** The same for two sides: what they share at the top. */
export const givenSides = (fields: Readonly<Record<Side, ReadonlyArray<Field>>>): Record<string, unknown> => {
  const [left, right] = [given(fields.left), given(fields.right)]
  const shared = Object.entries(left).filter(([key, value]) => same(right[key], value))
  const own = (side: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(side).filter(([key]) => !shared.some(([other]) => other === key)))
  const [onlyLeft, onlyRight] = [own(left), own(right)]
  return {
    ...Object.fromEntries(shared),
    ...(Object.keys(onlyLeft).length ? {left: onlyLeft} : {}),
    ...(Object.keys(onlyRight).length ? {right: onlyRight} : {}),
  }
}

export const orNothing = (value: Record<string, unknown>) => (Object.keys(value).length ? value : undefined)
