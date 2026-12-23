// outfit: the whole list of garments.
import * as Effect from 'effect/Effect'
import {changeLine} from '../changes.ts'
import {
  camel,
  differing,
  given,
  orNothing,
  readChoice,
  readFields,
  readObject,
  readValue,
  same,
  unknownKey,
  valuesOf,
  type Choice,
  type Field,
  type Issues,
  type Plain,
  type Wanted,
} from './check.ts'
import {linesOf, type Edit, type Reader, type Section} from './section.ts'

type Settings = Readonly<Record<string, unknown>>
interface Region {
  readonly fabric: string | null
  readonly fit?: Settings
  readonly material?: Settings
}
interface Item {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly preset: string | null
  readonly visible: boolean
  readonly side?: string
  readonly detail: Readonly<Record<string, Region>>
}

type Ranged = Readonly<Record<string, {value: unknown; min?: number; max?: number}>>
/** What clothing.params says about a garment of the library. */
interface Garment {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly regions: Readonly<
    Record<string, {fabric: string | null; color: string | null; fit: Ranged; material?: Ranged}>
  >
}

const ENTRY_KEYS = ['garment', 'color', 'fabric', 'fit', 'material', 'regions', 'visible', 'side']
const REGION_KEYS = ['color', 'fabric', 'fit', 'material']

interface RegionWish {
  readonly region: string
  readonly surface: ReadonlyArray<Wanted>
  readonly fit: ReadonlyArray<Wanted>
  readonly material: ReadonlyArray<Wanted>
}

const settings = (ranged: Ranged | undefined, now: Settings | undefined): ReadonlyArray<Field> =>
  Object.entries(ranged ?? {}).map(([key, {value, min, max}]) => ({
    key,
    kind: typeof value === 'boolean' ? 'flag' : 'number',
    min,
    max,
    now: now?.[key],
    initial: value,
  }))

const surfaceFields = (garment: Garment, region: string, worn: Region | undefined, fabrics: ReadonlyArray<string>) => {
  const {color, fabric} = garment.regions[region]!
  const fields: ReadonlyArray<Field> = [
    {key: 'fabric', kind: 'choice', choices: fabrics, now: worn?.fabric, initial: fabric},
    ...(color === null ? [] : [{key: 'color', kind: 'color', now: worn?.material?.color, initial: color} as const]),
  ]
  return fields
}

/** What an entry asks of one region, compared with the worn garment when there is one. */
const readRegion = (
  issues: Issues,
  path: string,
  garment: Garment,
  region: string,
  value: Plain,
  item: Item | undefined,
  fabrics: ReadonlyArray<string>,
): RegionWish => {
  const worn = item?.detail[region]
  const {fit, material} = garment.regions[region]!
  const surface = Object.fromEntries(Object.entries(value).filter(([key]) => key === 'color' || key === 'fabric'))
  if (value.color !== undefined && garment.regions[region]!.color === null) {
    issues.add(`${path}.color`, `${region} of ${garment.id} has no color`)
    delete surface.color
  }
  const table = (key: 'fit' | 'material', ranged: Ranged | undefined) => {
    if (value[key] === undefined) return []
    const own = readObject(issues, `${path}.${key}`, value[key])
    return own === undefined ? [] : readFields(issues, `${path}.${key}`, own, settings(ranged, worn?.[key]))
  }
  return {
    region,
    surface: readFields(issues, path, surface, surfaceFields(garment, region, worn, fabrics)),
    fit: table('fit', fit),
    material: table('material', material),
  }
}

interface Entry {
  readonly path: string
  readonly garment: Garment
  readonly value: Plain
}

const readEntry = Effect.fnUntraced(function* ({fixed, issues}: Reader, path: string, value: unknown) {
  const {garments}: {garments: ReadonlyArray<Choice>} = yield* fixed('catalog.list', {kind: 'garments'})
  const own = readObject(issues, path, typeof value === 'string' ? {garment: value} : value)
  if (own === undefined) return undefined
  const id = readChoice(issues, typeof value === 'string' ? path : `${path}.garment`, own.garment, garments)
  for (const key of Object.keys(own)) if (!ENTRY_KEYS.includes(key)) unknownKey(issues, path, key, ENTRY_KEYS)
  if (id === undefined) return undefined
  const garment: Garment = yield* fixed('clothing.params', {garment: id, material: true})
  return {path, garment, value: own} satisfies Entry
})

const readWishes = (
  issues: Issues,
  {path, garment, value}: Entry,
  item: Item | undefined,
  fabrics: ReadonlyArray<string>,
): ReadonlyArray<RegionWish> => {
  const names = Object.keys(garment.regions)
  const regions = value.regions === undefined ? {} : (readObject(issues, `${path}.regions`, value.regions) ?? {})
  const parts = Object.entries(regions).flatMap(([name, part]) => {
    const at = `${path}.regions.${name}`
    const region = names.find(other => other.toLowerCase() === name.toLowerCase())
    if (region === undefined) unknownKey(issues, `${path}.regions`, name, names)
    const own = typeof part === 'string' ? {color: part} : readObject(issues, at, part)
    if (region === undefined || own === undefined) return []
    for (const key of Object.keys(own)) if (!REGION_KEYS.includes(key)) unknownKey(issues, at, key, REGION_KEYS)
    return [readRegion(issues, at, garment, region, own, item, fabrics)]
  })
  return [readRegion(issues, path, garment, 'whole', value, item, fabrics), ...parts]
}

const isSame = (item: Item, garment: Garment) => (item.preset ?? item.type) === garment.id

const count = (wishes: ReadonlyArray<RegionWish>) =>
  wishes.reduce((sum, {surface, fit, material}) => sum + differing([...surface, ...fit, ...material]).length, 0)

/** The worn garment for each entry: of several of a kind, the one that is most like it. */
const pair = (entries: ReadonlyArray<Entry>, items: ReadonlyArray<Item>, distance: (e: Entry, i: Item) => number) => {
  const free = new Set(items)
  const found = new Map<Entry, Item>()
  for (const entry of entries) {
    const [best] = [...free]
      .filter(item => isSame(item, entry.garment))
      .sort((a, b) => distance(entry, a) - distance(entry, b))
    if (best === undefined) continue
    free.delete(best)
    found.set(entry, best)
  }
  return {found, spare: [...free]}
}

const editsOf = ({region, surface, fit, material}: RegionWish, item: Item, path: string): ReadonlyArray<Edit> => {
  const [cloth, shape, finish] = [differing(surface), differing(fit), differing(material)]
  const fabric = cloth.filter(({field}) => field.key === 'fabric')
  const color = cloth.filter(({field}) => field.key === 'color')
  const about = {garment: item.id, region}
  return [
    // A fabric brings its own finish, so it goes first.
    ...(fabric.length || shape.length
      ? [
          {
            command: 'clothing.fit',
            input: {...about, group: 'fit', ...valuesOf(fabric), values: valuesOf(shape)},
            changes: linesOf([...fabric, ...shape]),
            path,
          },
        ]
      : []),
    ...(finish.length
      ? [
          {
            command: 'clothing.fit',
            input: {...about, group: 'material', values: valuesOf(finish)},
            changes: linesOf(finish),
            path,
          },
        ]
      : []),
    ...(color.length
      ? [{command: 'clothing.dye', input: {...about, ...valuesOf(color)}, changes: linesOf(color), path}]
      : []),
  ]
}

export const outfitSection: Section = {
  plan: (reader, value) =>
    Effect.gen(function* () {
      const {read, fixed, issues} = reader
      if (value !== null && !Array.isArray(value)) {
        issues.add('outfit', `got ${JSON.stringify(value)}, expected a list like ["plainTee", {garment: "trousers"}]`)
        return []
      }
      const asked: ReadonlyArray<unknown> = value ?? []
      const entries = (yield* Effect.forEach(asked, (item, index) =>
        readEntry(reader, `outfit[${index}]`, item),
      )).filter(entry => entry !== undefined)
      const {fabrics}: {fabrics: ReadonlyArray<{id: string}>} = yield* fixed('catalog.list', {kind: 'fabrics'})
      const cloths = fabrics.map(({id}) => id)
      const {items, shown}: {items: ReadonlyArray<Item>; shown: boolean} = yield* read('clothing.list', {regions: true})
      const sideOf = ({value: own}: Entry) => own.side as string | undefined
      const {found, spare} = pair(
        entries,
        items,
        (entry, item) =>
          count(readWishes(issues, entry, item, cloths)) + (sideOf(entry) && item.side !== sideOf(entry) ? 100 : 0),
      )
      const names = (entry: Entry) => `outfit.${camel(entry.garment.id)}`
      const edits: Array<Edit> = []
      for (const item of spare)
        edits.push({
          command: 'clothing.remove',
          input: {garment: item.id},
          changes: [`outfit: - ${item.preset ?? item.name}`],
          path: 'outfit',
        })
      // The newest garment goes to the front of the list, so the last one is put on first.
      for (const entry of [...entries].reverse()) {
        const {garment, value: own, path} = entry
        const wishes = readWishes(issues, entry, found.get(entry), cloths)
        if (own.side !== undefined && garment.type !== 'buttonClip')
          issues.add(`${path}.side`, `only a hair clip has a side; ${garment.id} has none`)
        else if (own.side !== undefined)
          readValue(issues, `${path}.side`, own.side, {
            key: 'side',
            kind: 'choice',
            choices: ['left', 'right'],
            now: null,
          })
        if (own.visible !== undefined && typeof own.visible !== 'boolean')
          issues.add(`${path}.visible`, `got ${JSON.stringify(own.visible)}, expected true or false`)
        if (found.has(entry)) continue
        const color = wishes[0]?.surface.find(({field}) => field.key === 'color')?.to
        edits.push({
          command: 'clothing.add',
          input: {garment: garment.id, ...(color === undefined ? {} : {color})},
          changes: [`outfit: + ${garment.id}`],
          path,
        })
      }
      // What a new garment looks like is only known once it is on.
      if (edits.length) return edits
      for (const entry of entries) {
        const item = found.get(entry)!
        const path = names(entry)
        const wishes = readWishes(issues, entry, item, cloths)
        edits.push(...wishes.flatMap(wish => editsOf(renamed(wish, entry.path, path), item, entry.path)))
        const side = sideOf(entry)
        if (side !== undefined && side !== item.side)
          edits.push({
            command: 'clothing.fit',
            input: {garment: item.id, side},
            changes: [changeLine(`${path}.side`, item.side, side)],
            path: entry.path,
          })
        const visible = entry.value.visible !== false
        if (visible !== item.visible)
          edits.push({
            command: 'clothing.visible',
            input: {garment: item.id, visible},
            changes: [`${path}: ${visible ? 'shown' : 'hidden'}`],
            path: entry.path,
          })
      }
      if (!shown && entries.some(({value: own}) => own.visible !== false))
        edits.push({
          command: 'clothing.visible',
          input: {garment: 'all', visible: true},
          changes: ['outfit: shown'],
          path: 'outfit',
        })
      return edits
    }),
  get: reader =>
    Effect.gen(function* () {
      const {read, fixed, note} = reader
      const {items, shown}: {items: ReadonlyArray<Item>; shown: boolean} = yield* read('clothing.list', {regions: true})
      const {garments}: {garments: ReadonlyArray<Choice>} = yield* fixed('catalog.list', {kind: 'garments'})
      if (!shown) note('outfit: all clothes are hidden (clothing.visible all false).')
      const entries = yield* Effect.forEach(items, item =>
        Effect.gen(function* () {
          const id = garments.find(({id: known}) => known === (item.preset ?? item.type))?.id
          if (id === undefined) {
            note(`outfit: "${item.name}" is not a garment of the library, so it is left out.`)
            return undefined
          }
          const garment: Garment = yield* fixed('clothing.params', {garment: id, material: true})
          return printed(garment, item)
        }),
      )
      return entries.filter(entry => entry !== undefined)
    }),
}

/** The changes name the garment, the mistakes its place in the list. */
const renamed = (wish: RegionWish, from: string, to: string): RegionWish => {
  const rename = (wanted: ReadonlyArray<Wanted>) =>
    wanted.map(item => ({...item, path: item.path.replace(from, to).replace('.regions.', '.')}))
  return {region: wish.region, surface: rename(wish.surface), fit: rename(wish.fit), material: rename(wish.material)}
}

const printed = (garment: Garment, item: Item) => {
  const whole = item.detail.whole
  const wholeBase = garment.regions.whole
  /** What a region of a new garment has once the whole has been dyed, cut from another cloth or finished. */
  const inherited = (field: Field, now: unknown, base: unknown): Field =>
    now === undefined || same(now, base) ? field : {...field, initial: now}
  const part = (region: string) => {
    const worn = item.detail[region]
    const base = garment.regions[region]
    if (worn === undefined || base === undefined) return {}
    const surface = surfaceFields(garment, region, worn, []).map(field =>
      region === 'whole'
        ? field
        : field.key === 'fabric'
          ? inherited(field, whole?.fabric, wholeBase?.fabric)
          : inherited(field, whole?.material?.color, wholeBase?.color),
    )
    const finish = settings(base.material, worn.material).map(field =>
      region === 'whole'
        ? field
        : inherited(field, whole?.material?.[field.key], wholeBase?.material?.[field.key]?.value),
    )
    const fit = orNothing(given(settings(base.fit, worn.fit)))
    const material = orNothing(given(finish))
    return {
      ...given(surface),
      ...(fit === undefined ? {} : {fit}),
      ...(material === undefined ? {} : {material}),
    }
  }
  const regions = Object.keys(garment.regions).flatMap(region => {
    if (region === 'whole') return []
    const own = orNothing(part(region))
    return own === undefined ? [] : [[region, own] as const]
  })
  const entry = {
    garment: garment.id,
    ...part('whole'),
    ...(regions.length ? {regions: Object.fromEntries(regions)} : {}),
    ...(item.side === undefined ? {} : {side: item.side}),
    ...(item.visible ? {} : {visible: false}),
  }
  return Object.keys(entry).length === 1 ? garment.id : entry
}
