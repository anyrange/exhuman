import {
  BEARD_RANGES,
  BEARD_ZONES,
  beardKey,
  beardReport,
  GROOM_RANGES,
  GROOM_ZONE_KEYS,
  InvalidInput,
  LASH_DEFAULTS,
  LASH_SHAPES,
} from '@exhuman/contracts'
import {linearToHex} from '~/components/inspector/color'
import type {Handlers, PresetName} from './document'

type GroomKey = keyof typeof GROOM_RANGES
type ZoneKey = (typeof GROOM_ZONE_KEYS)[number]
type Zone = 'fringe' | 'sides' | 'back'

interface FakeGroom {
  title: string
  libraryId: string
  renderMode: 'strands' | 'hybrid'
  rootColor: string | null
  rootLength: number
  rootFeather: number
  accent: string | null
  streaks: number
  values: Record<GroomKey, number>
  zones: Record<Zone, Partial<Record<ZoneKey, number>>>
}

export interface FakeHair {
  hairStyle: string
  hairColor: string
  groom: FakeGroom | null
  brows: {color: string; density: number; length: number; softness: number; lift: number}
  beard: Record<string, unknown>
  stubble: number
  lashShape: string
  creatorLashes: Record<string, number | Array<number>>
}

const BASE: Record<GroomKey, number> = {
  length: 100,
  volume: 0,
  curl: 0,
  part: 0,
  density: 12000,
  width: 100,
  coverage: 100,
  clump: 35,
  frizz: 14,
  gloss: 45,
  roots: 30,
  tips: 15,
  hold: 20,
  stiffness: 50,
  damping: 16,
  wind: 0,
  friction: 100,
  taper: 0,
  bangs: 0,
  fade: 0,
  fadeHeight: 50,
  lineUp: 0,
  flyaway: 0,
  waveSize: 66,
  tuckLeft: 0,
  tuckRight: 0,
  gray: 0,
  crown: 0,
  hairline: 0,
}

interface Style {
  readonly id: string
  readonly name: string
  readonly color: string | null
  readonly source: string
  readonly groom?: Partial<Record<GroomKey, number>>
}

const STUDIO = 'Studio groom'

const STYLES: ReadonlyArray<Style> = [
  {
    id: 'Hair_M_BobStraight',
    name: 'Bob Straight',
    color: '#452b21',
    source: STUDIO,
    groom: {density: 20000},
  },
  {
    id: 'Hair_S_Casual',
    name: 'Short Casual',
    color: '#2b211c',
    source: STUDIO,
    groom: {density: 20000, volume: 8},
  },
  {id: 'silk', name: 'Silk', color: null, source: 'procedural', groom: {gloss: 70}},
  {id: 'bob', name: 'Bob', color: null, source: 'procedural'},
  {id: 'shag', name: 'Flicked shag', color: null, source: 'procedural', groom: {clump: 68}},
  {id: 'pixie', name: 'Pixie', color: null, source: 'procedural', groom: {clump: 60, part: 55}},
  {id: 'lob', name: 'Long bob', color: null, source: 'procedural', groom: {clump: 45, part: 30}},
  {id: 'waves', name: 'Waves', color: null, source: 'procedural', groom: {curl: 35}},
  {id: 'coils', name: 'Coils', color: null, source: 'procedural', groom: {curl: 82}},
  {id: 'tail', name: 'Ponytail', color: null, source: 'procedural', groom: {hold: 45}},
  {id: 'braid', name: 'Braid', color: null, source: 'procedural', groom: {clump: 70}},
  {id: 'tousled', name: 'Loose waves', color: null, source: 'procedural', groom: {curl: 55, part: 55}},
  {id: 'softBob', name: 'Soft bob', color: null, source: 'procedural', groom: {curl: 30, part: 45}},
  {id: 'long', name: 'Long straight', color: null, source: 'procedural', groom: {bangs: 60}},
  {id: 'swept', name: 'Short swept', color: null, source: 'procedural', groom: {part: 30}},
  {id: 'curlyCrop', name: 'Curly crop', color: null, source: 'procedural', groom: {curl: 70, fade: 80}},
  {id: 'coily', name: 'Short coils', color: null, source: 'procedural', groom: {curl: 80}},
]

const groomFor = (style: Style): FakeGroom => ({
  title: style.name,
  libraryId: style.source === STUDIO ? `studio:${style.id}` : '',
  renderMode: 'hybrid',
  rootColor: null,
  rootLength: 20,
  rootFeather: 14,
  accent: null,
  streaks: 0,
  values: {...BASE, ...style.groom},
  zones: {fringe: {}, sides: {}, back: {}},
})

export const initialHair = (preset: PresetName): FakeHair => {
  const style = preset === 'asian' ? STYLES[0] : undefined
  return {
    hairStyle: style?.id ?? 'none',
    hairColor: style?.color ?? '#3b2a20',
    groom: style === undefined ? null : groomFor(style),
    brows: {color: '#3a2620', density: 68, length: 0, softness: 0, lift: 0},
    beard: {},
    stubble: 0,
    lashShape: 'default',
    creatorLashes: {},
  }
}

const reject = (command: string, path: string, reason: string, message: string, hint?: string) =>
  new InvalidInput({
    reason,
    command,
    issues: [{path, message}],
    ...(hint !== undefined ? {hint} : {}),
  })

const loose = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const isGroomKey = (key: string): key is GroomKey => key in GROOM_RANGES
const isZoneKey = (key: string): key is ZoneKey => GROOM_ZONE_KEYS.some(candidate => candidate === key)

const toLinear = (hex: string) => [
  ...[1, 3, 5].map(start => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }),
  1,
]

const PERCENT: readonly [number, number] = [0, 100]

const zoneValues = (zone: Partial<Record<ZoneKey, number>>) => ({
  length: zone.length ?? null,
  curl: zone.curl ?? null,
  part: zone.part ?? null,
  volume: zone.volume ?? null,
  hold: zone.hold ?? null,
})

const lashNumbers = (lashes: FakeHair['creatorLashes']) =>
  Object.fromEntries(
    Object.entries(LASH_DEFAULTS).map(([key, initial]) => {
      const value = lashes[key]
      return [key, typeof value === 'number' ? value : initial]
    }),
  )

export const hairHandlers = {
  'hair.params': ({state: {look}}) => ({
    style:
      look.groom === null
        ? {id: 'none', name: null}
        : {id: look.hairStyle, name: look.groom.title, libraryId: look.groom.libraryId || null},
    color: look.groom === null ? null : look.hairColor,
    rootColor: look.groom?.rootColor ?? null,
    rootLength: look.groom?.rootColor ? look.groom.rootLength : null,
    rootFeather: look.groom?.rootColor ? look.groom.rootFeather : null,
    accent: look.groom?.accent ?? null,
    streaks: look.groom?.streaks ?? 0,
    renderMode: look.groom?.renderMode ?? null,
    groom:
      look.groom === null
        ? []
        : Object.entries(look.groom.values).map(([key, value]) => {
            const [min, max] = isGroomKey(key) ? GROOM_RANGES[key] : PERCENT
            return {key, min, max, value, zoned: isZoneKey(key)}
          }),
    zones:
      look.groom === null
        ? null
        : {
            fringe: zoneValues(look.groom.zones.fringe),
            sides: zoneValues(look.groom.zones.sides),
            back: zoneValues(look.groom.zones.back),
          },
    brows: {...look.brows, ranges: {density: PERCENT, length: PERCENT, softness: PERCENT, lift: PERCENT}},
    stubble: {
      amount: look.stubble,
      color: 'hair',
      scalp: 0,
      zones: {mustache: 100, chin: 100, jaw: 100, cheeks: 70, neck: 45},
      range: PERCENT,
    },
    beard: beardReport(look.beard),
    lashes: {
      shape: look.lashShape,
      shapes: LASH_SHAPES,
      values: lashNumbers(look.creatorLashes),
      defaults: LASH_DEFAULTS,
      dye: Array.isArray(look.creatorLashes.DyeColor) ? linearToHex(look.creatorLashes.DyeColor) : null,
      range: [0, 1],
    },
  }),
  'hair.set': ({state: {look}}, input) => {
    if (input.style === 'none') {
      look.hairStyle = 'none'
      look.groom = null
      return {style: 'none', name: null, color: null}
    }
    const style = STYLES.find(
      entry => loose(entry.id) === loose(input.style) || loose(entry.name) === loose(input.style),
    )
    if (style === undefined) {
      throw reject(
        'hair.set',
        'style',
        `Unknown hairstyle "${input.style}".`,
        'Unknown hairstyle',
        'See catalog.list hairstyles for the ids.',
      )
    }
    look.hairStyle = style.id
    look.hairColor = input.color ?? style.color ?? look.hairColor
    look.groom = groomFor(style)
    return {style: style.id, name: style.name, color: look.hairColor}
  },
  'hair.color': ({state: {look}}, input) => {
    if (look.groom === null) {
      throw reject(
        'hair.color',
        'color',
        'Apply a hairstyle (hair.set) before changing its color.',
        'No hairstyle to tint',
      )
    }
    look.hairColor = input.color
    if (input.rootColor !== undefined) look.groom.rootColor = input.rootColor === 'none' ? null : input.rootColor
    if (input.rootLength !== undefined) look.groom.rootLength = input.rootLength
    if (input.rootFeather !== undefined) look.groom.rootFeather = input.rootFeather
    if (input.accent !== undefined) look.groom.accent = input.accent
    if (input.streaks !== undefined) look.groom.streaks = input.streaks
    return {color: look.hairColor}
  },
  'hair.groom': ({state: {look}}, input) => {
    const {groom} = look
    if (groom === null) {
      throw reject('hair.groom', '', 'Apply a hairstyle (hair.set) first.', 'No hairstyle')
    }
    if (input.clear !== undefined && input.clear.length > 0) {
      if (input.zone === 'all') {
        throw reject('hair.groom', 'clear', 'clear needs a zone: fringe, sides or back.', 'Needs a zone')
      }
      for (const key of input.clear) delete groom.zones[input.zone][key]
    }
    for (const [key, value] of Object.entries(input.values)) {
      if (!isGroomKey(key)) {
        throw reject('hair.groom', `values.${key}`, `Unknown groom key "${key}".`, 'Unknown groom key')
      }
      const [min, max] = GROOM_RANGES[key]
      if (value < min || value > max) {
        throw reject(
          'hair.groom',
          `values.${key}`,
          `${key} must be within ${min}–${max}.`,
          `Must be within ${min}–${max}`,
        )
      }
      if (input.zone === 'all') groom.values[key] = value
      else if (isZoneKey(key)) groom.zones[input.zone][key] = value
      else {
        throw reject('hair.groom', `values.${key}`, `${key} cannot be set per zone.`, 'Whole head only')
      }
    }
    if (input.renderMode !== undefined) groom.renderMode = input.renderMode
    return {
      groom: {
        ...groom.values,
        cut: look.hairStyle,
        renderMode: groom.renderMode,
        zones: {1: groom.zones.fringe, 2: groom.zones.sides, 3: groom.zones.back},
      },
    }
  },
  'brows.set': ({state: {look}}, input) => {
    Object.assign(look.brows, input)
    return {brows: look.brows}
  },
  'beard.set': ({state: {look}}, {style, color, values, ...numbers}) => {
    if (style === undefined && look.beard.beard === undefined) {
      throw reject('beard.set', 'style', 'There is no beard yet. Give a style.', 'No beard')
    }
    if (style !== undefined) {
      for (const key of [...BEARD_ZONES, ...Object.keys(BEARD_RANGES)])
        if (key !== 'gray') delete look.beard[beardKey(key)]
      if (style === 'none') delete look.beard.beard
      else look.beard.beard = style
    }
    if (color === 'hair') delete look.beard.beardColor
    else if (color !== undefined) look.beard.beardColor = color
    for (const [key, value] of Object.entries({...numbers, ...values})) look.beard[beardKey(key)] = value
    return {beard: beardReport(look.beard)}
  },
  'stubble.set': ({state: {look}}, input) => {
    look.stubble = input.amount ?? look.stubble
    return {
      stubble: {
        amount: look.stubble,
        color: 'hair',
        scalp: 0,
        mustache: null,
        chin: null,
        jaw: null,
        cheeks: null,
        neck: null,
      },
    }
  },
  'lashes.set': ({state: {look}}, input) => {
    if (input.shape !== undefined) {
      if (!LASH_SHAPES.some(shape => shape === input.shape)) {
        throw reject('lashes.set', 'shape', 'Unknown lash shape.', 'Unknown lash shape')
      }
      look.lashShape = input.shape
    }
    for (const key of Object.keys(input.values ?? {})) {
      if (!(key in LASH_DEFAULTS)) {
        throw reject('lashes.set', `values.${key}`, `Unknown lash value "${key}".`, 'Unknown lash value')
      }
    }
    Object.assign(look.creatorLashes, input.values ?? {})
    if (input.color !== undefined) look.creatorLashes.DyeColor = toLinear(input.color)
    const {DyeColor} = look.creatorLashes
    return {
      lashes: {
        shape: look.lashShape,
        ...lashNumbers(look.creatorLashes),
        ...(Array.isArray(DyeColor) ? {DyeColor} : {}),
      },
    }
  },
} satisfies Handlers

export const hairCatalogs = {
  hairstyles: STYLES.map(({id, name, color, source}) => ({id, name, color, source})),
  lashes: [
    {id: 'default', name: 'Default'},
    {id: 'LongCurl', name: 'Long curl'},
    {id: 'LongSlightCurl', name: 'Long slight curl'},
    {id: 'LongThickCurl', name: 'Long thick curl'},
    {id: 'ShortFine', name: 'Short fine'},
    {id: 'ShortSparse', name: 'Short sparse'},
    {id: 'ShortThin', name: 'Short thin'},
    {id: 'none', name: 'None'},
  ],
}
