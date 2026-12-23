// hair, beard and stubble.
import {BEARD_RANGES, BEARD_ZONES, GROOM_RANGES, GROOM_ZONE_IDS, GROOM_ZONE_KEYS} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {changeLine} from '../changes.ts'
import {
  differing,
  given,
  orNothing,
  readChoice,
  readFields,
  readObject,
  valuesOf,
  type Choice,
  type Field,
} from './check.ts'
import {linesOf, type Edit, type Section} from './section.ts'

const ZONES = Object.keys(GROOM_ZONE_IDS) as ReadonlyArray<keyof typeof GROOM_ZONE_IDS>
const COLOR_KEYS = ['color', 'rootColor', 'rootLength', 'rootFeather', 'accent', 'streaks']
const HAIR_KEYS = ['style', ...COLOR_KEYS, 'renderMode', 'groom', ...ZONES]
const PERCENT = {kind: 'number', min: 0, max: 100} as const

const groomField = (key: string, now: unknown, initial?: null): Field => {
  const [min, max] = GROOM_RANGES[key as keyof typeof GROOM_RANGES]
  return {key, kind: 'number', min, max, now, ...(initial === null ? {initial} : {})}
}

const colorFields = (hair: any): ReadonlyArray<Field> => [
  {key: 'color', kind: 'color', now: hair.color},
  {key: 'rootColor', kind: 'color', choices: ['none'], now: hair.rootColor ?? 'none', initial: 'none'},
  {key: 'rootLength', ...PERCENT, now: hair.rootLength},
  {key: 'rootFeather', ...PERCENT, now: hair.rootFeather},
  {key: 'accent', kind: 'color', now: hair.accent},
  {key: 'streaks', ...PERCENT, now: hair.streaks, initial: 0},
]
const modeField = (hair: any): Field => ({
  key: 'renderMode',
  kind: 'choice',
  choices: ['strands', 'hybrid'],
  now: hair.renderMode,
})

const groomFields = (hair: any) => {
  const now = new Map((hair.groom as Array<{key: string; value: unknown}>).map(({key, value}) => [key, value]))
  return Object.keys(GROOM_RANGES).map(key => groomField(key, now.get(key)))
}
const zoneFields = (hair: any, zone: string) =>
  GROOM_ZONE_KEYS.map(key => groomField(key, hair.zones?.[zone]?.[key] ?? null, null))

export const hairSection: Section = {
  plan: ({read, fixed, issues}, value) =>
    Effect.gen(function* () {
      const hair = yield* read('hair.params', {})
      const {hairstyles}: {hairstyles: ReadonlyArray<Choice>} = yield* fixed('catalog.list', {kind: 'hairstyles'})
      const wanted = readObject(
        issues,
        'hair',
        value === null ? {style: 'none'} : typeof value === 'string' ? {style: value} : value,
      )
      if (wanted === undefined) return []
      const styles = [{id: 'none'}, ...hairstyles, ...(hair.style.id === null ? [] : [{id: String(hair.style.id)}])]
      const style =
        wanted.style === undefined ? undefined : readChoice(issues, 'hair.style', wanted.style ?? 'none', styles)
      const changes = style !== undefined && style !== hair.style.id
      const rest = {...wanted}
      delete rest.style
      if ((style ?? hair.style.id) === 'none') {
        if (Object.keys(rest).length)
          issues.add('hair', `there is no hair to give ${Object.keys(rest).join(', ')}; add a style`)
        return changes
          ? [{command: 'hair.set', input: {style}, changes: [changeLine('hair', hair.style.id, 'none')], path: 'hair'}]
          : []
      }
      const colors = readFields(
        issues,
        'hair',
        Object.fromEntries(Object.entries(rest).filter(([key]) => !['renderMode', 'groom', ...ZONES].includes(key))),
        colorFields(hair),
        HAIR_KEYS.filter(key => !COLOR_KEYS.includes(key)),
      )
      const roots = colors.find(({field}) => field.key === 'rootColor')?.to ?? hair.rootColor ?? 'none'
      if (roots === 'none' && colors.some(({field}) => field.key === 'rootLength' || field.key === 'rootFeather'))
        issues.add('hair.rootLength', 'needs a rootColor')
      const edits: Array<Edit> = []
      if (changes) {
        const color = colors.find(({field}) => field.key === 'color')?.to
        edits.push({
          command: 'hair.set',
          input: {style, ...(color === undefined ? {} : {color})},
          changes: [changeLine('hair.style', hair.style.id, style)],
          path: 'hair',
        })
      }
      const dyed = differing(colors)
      if (dyed.length)
        edits.push({
          command: 'hair.color',
          input: {color: hair.color ?? '#583c35', ...valuesOf(dyed)},
          changes: linesOf(dyed),
          path: 'hair',
        })
      const mode =
        rest.renderMode === undefined
          ? []
          : differing(readFields(issues, 'hair', {renderMode: rest.renderMode}, [modeField(hair)]))
      const groom = rest.groom === undefined ? {} : (readObject(issues, 'hair.groom', rest.groom) ?? {})
      const all = differing(
        readFields(issues, 'hair.groom', groom, groomFields(hair)).map(item =>
          item.field.key === 'density' ? {...item, to: Math.round(Number(item.to))} : item,
        ),
      )
      if (all.length || mode.length)
        edits.push({
          command: 'hair.groom',
          input: {values: valuesOf(all), ...valuesOf(mode)},
          changes: linesOf([...all, ...mode]),
          path: 'hair.groom',
        })
      for (const zone of ZONES) {
        if (rest[zone] === undefined) continue
        const own =
          rest[zone] === null
            ? Object.fromEntries(GROOM_ZONE_KEYS.map(key => [key, null]))
            : (readObject(issues, `hair.${zone}`, rest[zone]) ?? {})
        const some = differing(readFields(issues, `hair.${zone}`, own, zoneFields(hair, zone)))
        const clear = some.filter(({to}) => to === null).map(({field}) => field.key)
        if (some.length)
          edits.push({
            command: 'hair.groom',
            input: {
              zone,
              values: valuesOf(some.filter(({to}) => to !== null)),
              ...(clear.length ? {clear} : {}),
            },
            changes: linesOf(some),
            path: `hair.${zone}`,
          })
      }
      // A new style brings its own color and cut: what differs from those is only known afterwards.
      return changes ? edits.slice(0, 1) : edits
    }),
  get: ({read, note}) =>
    Effect.gen(function* () {
      const hair = yield* read('hair.params', {})
      if (hair.style.id === 'none') return undefined
      const groom = given(groomFields(hair))
      const mode = given([modeField(hair)])
      const state = yield* read('state.get', {path: 'look.groom.edits'}).pipe(Effect.catch(() => Effect.succeed({})))
      const sculpted = Array.isArray(state.value) && state.value.some((edit: any) => edit.streaks === undefined)
      if (sculpted) note('hair: brush strokes from the editor are not part of this form.')
      const zones = ZONES.flatMap(zone => {
        const own = orNothing(given(zoneFields(hair, zone)))
        return own === undefined ? [] : [[zone, own] as const]
      })
      const colors = given(colorFields(hair))
      return {
        style: hair.style.id,
        ...colors,
        ...mode,
        ...(Object.keys(groom).length ? {groom} : {}),
        ...Object.fromEntries(zones),
      }
    }),
}

const beardFields = (beard: any): ReadonlyArray<Field> => [
  {key: 'color', kind: 'color', choices: ['hair'], now: beard.color, initial: 'hair'},
  ...Object.entries(BEARD_RANGES).map(([key, [min, max]]): Field => ({
    key,
    kind: 'number',
    min,
    max,
    now: beard[key],
    ...(key === 'gray' ? {initial: 0} : {}),
  })),
  ...BEARD_ZONES.map((key): Field => ({key, ...PERCENT, now: beard.zones?.[key] ?? null})),
]

export const beardSection: Section = {
  plan: ({read, issues}, value) =>
    Effect.gen(function* () {
      const {beard} = yield* read('hair.params', {})
      const wanted = readObject(
        issues,
        'beard',
        value === null ? {style: 'none'} : typeof value === 'string' ? {style: value} : value,
      )
      if (wanted === undefined) return []
      const {style: asked, ...rest} = wanted
      const styles = ['none', ...(beard.styles as Array<string>).filter(id => id !== 'none')].map(id => ({id}))
      const style = asked === undefined ? undefined : readChoice(issues, 'beard.style', asked ?? 'none', styles)
      const changes = style !== undefined && style !== beard.style
      if ((style ?? beard.style) === 'none') {
        if (Object.keys(rest).length)
          issues.add('beard', `there is no beard to give ${Object.keys(rest).join(', ')}; add a style`)
        return changes
          ? [{command: 'beard.set', input: {style}, changes: [changeLine('beard', beard.style, 'none')], path: 'beard'}]
          : []
      }
      const all = readFields(issues, 'beard', rest, beardFields(beard))
      const some = changes ? all : differing(all)
      if (!changes && !some.length) return []
      const isZone = (key: string) => BEARD_ZONES.some(zone => zone === key)
      const zones = some.filter(({field}) => isZone(field.key))
      return [
        {
          command: 'beard.set',
          input: {
            ...(changes ? {style} : {}),
            ...valuesOf(some.filter(({field}) => !isZone(field.key))),
            ...(zones.length ? {values: valuesOf(zones)} : {}),
          },
          changes: changes ? [changeLine('beard.style', beard.style, style)] : linesOf(some),
          path: 'beard',
        },
      ]
    }),
  get: ({read}) =>
    Effect.map(read('hair.params', {}), ({beard}) =>
      beard.style === 'none' ? undefined : {style: beard.style, ...given(beardFields(beard))},
    ),
}

const STUBBLE = {mustache: 100, soul: 100, chin: 100, jaw: 100, cheeks: 70, neck: 45}

const stubbleFields = (stubble: any): ReadonlyArray<Field> => [
  {key: 'amount', ...PERCENT, now: stubble.amount, initial: 0},
  {key: 'scalp', ...PERCENT, now: stubble.scalp, initial: 0},
  {key: 'color', kind: 'color', choices: ['hair'], now: stubble.color, initial: 'hair'},
  ...Object.entries(STUBBLE).map(([key, initial]): Field => ({key, ...PERCENT, now: stubble.zones[key], initial})),
]

export const stubbleSection: Section = {
  plan: ({read, issues}, value) =>
    Effect.gen(function* () {
      const {stubble} = yield* read('hair.params', {})
      const wanted = readObject(
        issues,
        'stubble',
        value === null || value === 'none'
          ? {amount: 0, scalp: 0}
          : typeof value === 'number'
            ? {amount: value}
            : value,
      )
      if (wanted === undefined) return []
      const some = differing(readFields(issues, 'stubble', wanted, stubbleFields(stubble)))
      if (!some.length) return []
      const zones = some.filter(({field}) => field.key in STUBBLE)
      return [
        {
          command: 'stubble.set',
          input: {
            ...valuesOf(some.filter(({field}) => !(field.key in STUBBLE))),
            ...(zones.length ? {values: valuesOf(zones)} : {}),
          },
          changes: linesOf(some),
          path: 'stubble',
        },
      ]
    }),
  get: ({read}) =>
    Effect.map(read('hair.params', {}), ({stubble}) =>
      stubble.amount || stubble.scalp ? orNothing(given(stubbleFields(stubble))) : undefined,
    ),
}
