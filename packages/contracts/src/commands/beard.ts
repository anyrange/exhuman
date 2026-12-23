import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {HexColor, withDefault} from '../primitives.ts'

export const BEARD_ZONES = ['mustache', 'soul', 'chin', 'jaw', 'cheeks', 'neck'] as const
export type BeardZone = (typeof BEARD_ZONES)[number]

/** What a style sets: lengths in millimetres, everything else 0..100. */
export type BeardValues = Record<BeardZone | 'length' | 'mustacheLength' | 'density' | 'curl', number>

const style = (
  length: number,
  mustacheLength: number,
  [mustache, soul, chin, jaw, cheeks, neck]: readonly [number, number, number, number, number, number],
  curl = 15,
  density = 75,
): BeardValues => ({length, mustacheLength, density, curl, mustache, soul, chin, jaw, cheeks, neck})

/** Every beard style with the values it starts from. */
export const BEARD_STYLES = {
  short: style(6, 5, [100, 90, 100, 100, 75, 30]),
  full: style(20, 9, [100, 100, 100, 100, 85, 55], 25, 85),
  long: style(50, 13, [100, 100, 100, 100, 90, 60], 30, 90),
  goatee: style(9, 6, [100, 100, 100, 0, 0, 0]),
  vandyke: style(24, 11, [100, 100, 100, 0, 0, 0], 10),
  chinstrap: style(5, 5, [0, 0, 100, 100, 0, 0]),
  muttonchops: style(14, 7, [0, 0, 0, 100, 100, 0], 25),
  mustache: style(8, 8, [100, 0, 0, 0, 0, 0], 5, 90),
  handlebar: style(18, 18, [100, 0, 0, 0, 0, 0], 0, 90),
  soulpatch: style(7, 7, [0, 100, 0, 0, 0, 0]),
} as const satisfies Record<string, BeardValues>
export type BeardStyle = keyof typeof BEARD_STYLES
export const BEARD_STYLE_NAMES = Object.keys(BEARD_STYLES) as BeardStyle[]
export const isBeardStyle = (name: unknown): name is BeardStyle =>
  typeof name === 'string' && Object.hasOwn(BEARD_STYLES, name)

export const BEARD_RANGES = {
  length: [1, 80],
  mustacheLength: [1, 25],
  density: [0, 100],
  curl: [0, 100],
  gray: [0, 100],
  thickness: [0, 100],
  edge: [0, 100],
} as const satisfies Record<string, readonly [number, number]>

/** The look field that holds a value: `beardLength`, `beardSoul`. */
export const beardKey = (name: string) => 'beard' + name[0]!.toUpperCase() + name.slice(1)

/** The beard of a look: the style's own values under the edited ones. Null without a beard. */
export function beardOf(look: Readonly<Record<string, unknown>>) {
  if (!isBeardStyle(look.beard)) return null
  const base: BeardValues = BEARD_STYLES[look.beard]
  const own = (name: keyof BeardValues) => {
    const value = look[beardKey(name)]
    return typeof value === 'number' ? value : base[name]
  }
  const length = own('length')
  // The mustache grows and is cut with the beard until it gets a length of its own.
  const linked = Math.min(BEARD_RANGES.mustacheLength[1], (base.mustacheLength * length) / base.length)
  const cut = look[beardKey('mustacheLength')]
  return {
    style: look.beard,
    color: typeof look.beardColor === 'string' ? look.beardColor : 'hair',
    length,
    mustacheLength: typeof cut === 'number' ? cut : Math.round(linked * 10) / 10,
    density: own('density'),
    curl: own('curl'),
    gray: typeof look.beardGray === 'number' ? look.beardGray : 0,
    thickness: typeof look.beardThickness === 'number' ? look.beardThickness : 50,
    edge: typeof look.beardEdge === 'number' ? look.beardEdge : 0,
    zones: {
      mustache: own('mustache'),
      soul: own('soul'),
      chin: own('chin'),
      jaw: own('jaw'),
      cheeks: own('cheeks'),
      neck: own('neck'),
    },
  }
}

const Percent = Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100}))
const Range = Schema.Tuple([Schema.Finite, Schema.Finite])
const [shortest, longest] = BEARD_RANGES.length
const [shortestMustache, longestMustache] = BEARD_RANGES.mustacheLength

export const Beard = Schema.Struct({
  style: Schema.Literals(['none', ...BEARD_STYLE_NAMES]),
  styles: Schema.Array(Schema.String),
  color: Schema.String.annotate({description: '#hex, or "hair" when it follows the hair colour'}),
  length: Schema.NullOr(Schema.Finite).annotate({description: 'Millimetres at the chin'}),
  mustacheLength: Schema.NullOr(Schema.Finite).annotate({description: 'Millimetres'}),
  density: Schema.NullOr(Schema.Finite),
  curl: Schema.NullOr(Schema.Finite),
  gray: Schema.Finite,
  thickness: Schema.NullOr(Schema.Finite),
  edge: Schema.NullOr(Schema.Finite),
  zones: Schema.NullOr(
    Schema.Struct({
      mustache: Schema.Finite,
      soul: Schema.Finite,
      chin: Schema.Finite,
      jaw: Schema.Finite,
      cheeks: Schema.Finite,
      neck: Schema.Finite,
    }),
  ),
  ranges: Schema.Struct({
    length: Range,
    mustacheLength: Range,
    density: Range,
    curl: Range,
    gray: Range,
    thickness: Range,
    edge: Range,
    zones: Range,
  }),
}).annotate({description: 'Values are null without a beard'})
export type Beard = typeof Beard.Type

/** The `beard` answer of beard.set and hair.params. */
export function beardReport(look: Readonly<Record<string, unknown>>): Beard {
  const beard = beardOf(look)
  return {
    style: beard?.style ?? 'none',
    styles: BEARD_STYLE_NAMES,
    color: beard?.color ?? (typeof look.beardColor === 'string' ? look.beardColor : 'hair'),
    length: beard?.length ?? null,
    mustacheLength: beard?.mustacheLength ?? null,
    density: beard?.density ?? null,
    curl: beard?.curl ?? null,
    gray: beard?.gray ?? 0,
    thickness: beard?.thickness ?? null,
    edge: beard?.edge ?? null,
    zones: beard?.zones ?? null,
    ranges: {...BEARD_RANGES, zones: [0, 100]},
  }
}

export const beardSet = defineCommand({
  name: 'beard.set',
  group: 'hair',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary: `Beard or mustache of real strands: a style (${BEARD_STYLE_NAMES.join(', ')}, none), then length in mm, density, color, curl, gray.`,
  description: [
    'The hairs are generated on the face, follow every expression and pose, and are exported in GLBs.',
    'Giving a style starts from its own values; without one the current beard is changed. "none" shaves it.',
    `--length ${shortest}..${longest} is in millimetres at the chin (the cheeks stay shorter), --mustache-length ${shortestMustache}..${longestMustache} cuts`,
    'the mustache on its own. The color follows the scalp hair unset; --gray turns that share of the hairs gray.',
    `Zone values (${BEARD_ZONES.join(', ')}, 0..100) thin or fill each area, e.g. mustache=0 for a beard without one.`,
    '--thickness is the width of the hairs (50 is normal, 90 for a dense, coarse beard); --edge shaves the borders to a clean line.',
    'For a five-o-clock shadow use stubble.set; both can be combined.',
  ].join('\n'),
  input: Schema.Struct({
    style: Schema.optionalKey(Schema.Literals(['none', ...BEARD_STYLE_NAMES])),
    length: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: shortest, maximum: longest})).annotate({
        description: 'Millimetres at the chin',
      }),
    ),
    mustacheLength: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: shortestMustache, maximum: longestMustache})).annotate({
        description: 'Millimetres; until set it follows --length',
      }),
    ),
    density: Schema.optionalKey(Percent),
    color: Schema.optionalKey(
      Schema.Union([HexColor, Schema.Literal('hair')]).annotate({
        description: '#hex, or "hair" to follow the hair colour',
      }),
    ),
    curl: Schema.optionalKey(Percent),
    gray: Schema.optionalKey(Percent.annotate({description: 'Share of gray hairs'})),
    thickness: Schema.optionalKey(Percent.annotate({description: 'Width of the hairs; 50 is normal'})),
    edge: Schema.optionalKey(Percent.annotate({description: 'Shaves the borders to a clean line'})),
    values: Schema.Record(Schema.String, Percent).pipe(withDefault({})),
  }),
  output: Schema.Struct({beard: Beard}),
  positional: ['style'],
  assignments: 'values',
  examples: [
    {cli: '--session hero beard.set full --length 25 --density 90', input: {style: 'full', length: 25, density: 90}},
    {cli: '--session hero beard.set goatee --color #2a2019'},
    {cli: '--session hero beard.set --gray 30 cheeks=40 mustache=0'},
    {cli: '--session hero beard.set none'},
  ],
})
