// Puts what is left into words an agent can act on: what is off, by how much, and the call that helps.
import {rangeOf} from '../head/ranges.ts'
import type {EditorState} from '../types/state.ts'
import {PARTS, ROWS, type Outlook, type Part, type PartTrust, type Worn} from './body.ts'
import {colorGap, dominantColors, hexOf, type FaceColors} from './colors.ts'
import type {FaceErrors} from './face.ts'
import type {LikenessNote} from './likeness.ts'
import {FEATURE_NAMES, type Feature} from './face-points.ts'
import type {Rgb} from './picture.ts'
import type {Placement} from './project.ts'
import type {Laid, PersonColors, ViewName} from './references.ts'
import type {Shot} from './stage.ts'

export interface ViewResult {
  readonly outlook: Outlook
  readonly name: ViewName
  readonly shot: Shot
  readonly placement: Placement
  readonly worn: Worn
  readonly overlap: number
}

const PART_LABEL: Readonly<Record<Part, string>> = {
  none: 'the rest',
  head: 'head and hair',
  neck: 'neck',
  torso: 'torso',
  upperArm: 'upper arms',
  forearm: 'forearms',
  hand: 'hands',
  thigh: 'thighs',
  calf: 'lower legs',
  foot: 'shoes',
}

const REASONS: Readonly<Record<NonNullable<PartTrust['reason']>, string>> = {
  cloth: 'under cloth the character does not wear',
  skirt: 'under a skirt or coat',
  hair: 'behind long hair',
  garment: "under the character's own loose clothes",
}

/** One line per reason, then the measurements no picture shows. */
export function trustNotes(
  hidden: ReadonlyArray<string>,
  trust: ReadonlyArray<ReadonlyArray<PartTrust>>,
  views: ReadonlyArray<Outlook>,
): string[] {
  const out: string[] = []
  if (hidden.length) out.push(`${hidden.join(', ')}: not visible enough, follows the rest of the body`)
  const seen = new Map<string, {parts: Set<string>; views: Set<string>}>()
  for (const [i, list] of trust.entries())
    for (const {part, reason} of list) {
      if (!reason || part === 'head' || part === 'hand' || part === 'foot') continue
      const entry = seen.get(reason) ?? {parts: new Set(), views: new Set()}
      entry.parts.add(PART_LABEL[part])
      entry.views.add(views[i]!.name)
      seen.set(reason, entry)
    }
  for (const [reason, {parts}] of seen)
    out.push(
      `${[...parts].join(', ')}: ${REASONS[reason as keyof typeof REASONS]}, ${reason === 'cloth' ? 'only taken as an upper limit' : 'not measured'}`,
    )
  return out
}

const FEATURE_CONTROLS: Readonly<Record<Feature, readonly string[]>> = {
  jaw: ['faceWidth', 'jawWidth', 'jawHeight', 'chinLength', 'chinWidth', 'cheekbone'],
  eyes: ['eyeSize', 'eyeSpace', 'eyeHeight', 'eyeTilt', 'eyeOpen', 'eyeWidth'],
  brows: ['browHeight', 'browArch'],
  nose: ['noseWidth', 'noseLength', 'bridge', 'tipAngle'],
  mouth: ['mouthWidth', 'mouthHeight', 'upperLip', 'lowerLip', 'cornerLift'],
}

export interface Remains {
  readonly what: string
  readonly next?: string | undefined
}

interface RemainsInput {
  readonly views: ReadonlyArray<ViewResult>
  readonly references: ReadonlyArray<Outlook>
  readonly face: FaceErrors | null
  /** Where the face was sculpted, what that left says more than the finder's points on a render. */
  readonly likeness?: LikenessNote | null
  readonly faceValues: EditorState
  readonly colors: (FaceColors & {readonly hair: Rgb | null}) | null
  readonly goal: PersonColors | null
  readonly hairWorn: boolean
  readonly limits: ReadonlyArray<string>
  readonly notes: ReadonlyArray<string>
  readonly parts: (view: ViewResult) => Uint8Array
}

export function describeRemains({
  views,
  face,
  likeness,
  faceValues,
  colors,
  goal,
  hairWorn,
  limits,
  notes,
  parts,
}: RemainsInput): Remains[] {
  const out: (Remains & {readonly weight: number})[] = notes.map(what => ({what, weight: 100}))
  if (goal?.hair && !hairWorn)
    out.push({
      what: `The person has hair (${hexOf(goal.hair)}), the character none.`,
      next: `exh catalog.list hairstyles, then exh hair.set STYLE --color ${hexOf(goal.hair)}`,
      weight: 60,
    })
  if (goal?.beard && !faceValues.look.beard)
    out.push({
      what: `The person has a beard (${hexOf(goal.beard)}); the jaw was fitted to its outline.`,
      next: `exh beard.set short --color ${hexOf(goal.beard)}`,
      weight: 55,
    })
  // The front says most; other views only when it is missing.
  const main = views.find(v => v.name === 'front') ?? views[0]
  if (main) {
    const own = parts(main),
      {wanted, width} = main.outlook,
      drawn = main.worn.mask
    const more = new Float64Array(PARTS.length),
      less = new Float64Array(PARTS.length),
      size = new Float64Array(PARTS.length)
    for (let i = 0; i < own.length; i++) {
      const [a, b] = [wanted.data[i]!, drawn.data[i]!]
      if (!a && !b) continue
      const part = own[i] || nearest(own, i, width)
      size[part]!++
      if (a && !b) more[part]!++
      if (b && !a) less[part]!++
    }
    const all = size.reduce((sum, v) => sum + v, 0)
    const body: string[] = []
    let bodyOff = 0
    for (const [p, part] of PARTS.entries()) {
      const off = more[p]! + less[p]!
      if (part === 'none' || off < 0.014 * all || (part === 'head' && !hairWorn)) continue
      if (part !== 'head' && part !== 'hand' && part !== 'foot') {
        body.push(
          `${PART_LABEL[part]} ${more[p]! >= less[p]! ? '+' : '-'}${Math.round((100 * off) / Math.max(1, size[p]!))} %`,
        )
        bodyOff += off
        continue
      }
      const wider = more[p]! > 1.6 * less[p]!,
        narrower = less[p]! > 1.6 * more[p]!
      const how = wider ? 'is larger in the picture' : narrower ? 'is smaller in the picture' : 'has another outline'
      out.push({
        what: `${main.outlook.name}: ${PART_LABEL[part]} ${how} (${Math.round((100 * off) / Math.max(1, size[p]!))} % of its area)`,
        next:
          part === 'head'
            ? 'exh catalog.list hairstyles, or exh hair.groom volume=.. length=..'
            : part === 'hand'
              ? // Hands that were posed are off because the arms are.
                Object.keys(faceValues.digits ?? {}).length
                ? undefined
                : 'exh hands.set grip=25 fingerSpread=10'
              : 'exh catalog.list garments (shoes)',
        weight: (100 * off) / all,
      })
    }
    if (body.length)
      out.push({
        what: `${main.outlook.name}: outline off at ${body.join(', ')} (+ is larger in the picture)`,
        next: 'dress it like the picture (exh catalog.list garments), then match again with --only body,pose',
        weight: (100 * bodyOff) / all,
      })
  }
  if (face)
    for (const name of FEATURE_NAMES) {
      const left = likeness?.off.front?.[name]?.[1],
        off = face.features[name]
      if (likeness ? (left ?? 0) < 1.5 : off < 2) continue
      const values = faceValues.head.values ?? {}
      const ends = FEATURE_CONTROLS[name].filter(key => {
        const [min, max] = rangeOf(key),
          at = Number(values[key] ?? 0)
        return at <= min + 1 || at >= max - 1
      })
      out.push({
        what: `face: ${name} ${left === undefined ? `${off.toFixed(1)} %` : `${left.toFixed(1)} mm`} off${ends.length ? `; ${ends.join(', ')} at the end of the range` : ''}`,
        next: `exh face.params anatomy --group ${name === 'jaw' ? 'Outline' : name === 'mouth' ? 'Lips' : name === 'eyes' ? 'Eyes' : name === 'nose' ? 'Nose' : 'Brows'}`,
        weight: 6 * off,
      })
    }
  if (limits.length)
    out.push({
      what: `body: ${limits.join(', ')} at the end of the range`,
      next: 'exh body.set KEY=VALUE --force true',
      weight: 12,
    })
  if (goal && colors)
    for (const [name, call] of [
      ['skin', 'exh skin.set'],
      ['lips', 'exh lips.set'],
      ['eyes', 'exh eyes.set'],
      ['brows', 'exh brows.set'],
      ['hair', 'exh hair.color'],
    ] as const) {
      const [a, b] = [colors[name], goal[name]]
      if (!a || !b) continue
      const off = colorGap(a, b)
      if (off > 8) out.push({what: `${name} is ${hexOf(a)}, in the picture ${hexOf(b)}`, next: call, weight: off / 3})
    }
  return out
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 8)
    .map(({what, next}) => (next === undefined ? {what} : {what, next}))
}

function nearest(parts: Uint8Array, i: number, width: number): number {
  for (let d = 1; d < 30; d++)
    for (const j of [i - d, i + d, i - d * width, i + d * width])
      if (j >= 0 && j < parts.length && parts[j]) return parts[j]!
  return 0
}

/** Colours and extent of what the person wears, read off the parts of the fitted body. */
export function outfitOf(
  laid: Laid,
  view: Outlook,
  parts: Uint8Array,
  goal: {readonly hair: Rgb | null},
): Record<string, string> {
  const samples = new Map<Part, Rgb[]>(),
    covered = new Map<Part, [number, number]>()
  let waist = Infinity,
    crotch = 0
  for (let i = 0; i < parts.length; i++) {
    const part = PARTS[parts[i]!]!
    const y = Math.floor(i / laid.width)
    if (part === 'thigh') waist = Math.min(waist, y)
    if (part === 'torso') crotch = Math.max(crotch, y)
  }
  for (let i = 0; i < parts.length; i++) {
    if (!laid.mask.data[i] || !parts[i]) continue
    const y = Math.floor(i / laid.width)
    let part = PARTS[parts[i]!]!
    if (view.hair?.[i]) continue
    // The lower torso wears what the legs wear.
    if (part === 'torso' && y > waist - 0.02 * ROWS) part = 'thigh'
    const count = covered.get(part) ?? [0, 0]
    count[1]++
    if (!view.bare?.[i]) {
      count[0]++
      const list = samples.get(part) ?? []
      list.push([laid.pixels.data[4 * i]!, laid.pixels.data[4 * i + 1]!, laid.pixels.data[4 * i + 2]!])
      samples.set(part, list)
    }
    covered.set(part, count)
  }
  const share = (part: Part) => {
    const [a, b] = covered.get(part) ?? [0, 0]
    return b > 20 ? a / b : 0
  }
  const paint = (...from: Part[]) =>
    dominantColors(from.flatMap(part => samples.get(part) ?? []))
      .map(({color}) => hexOf(color))
      .join(' and ')
  const out: Record<string, string> = {}
  if (share('torso') > 0.25) {
    const [upper, fore] = [share('upperArm'), share('forearm')]
    const sleeves =
      fore > 0.7
        ? 'long sleeves'
        : fore > 0.25
          ? 'sleeves to the forearm'
          : upper > 0.35
            ? 'short sleeves'
            : 'no sleeves'
    out.top = `${paint('torso', 'upperArm')}, ${sleeves}`
  }
  if (share('thigh') > 0.25) {
    const calf = share('calf')
    out.bottom = view.draped
      ? `${paint('thigh')}, a skirt to ${Math.round(100 * view.draped[1])} % of the height`
      : `${paint('thigh', 'calf')}, ${calf > 0.8 ? 'to the ankle' : calf > 0.3 ? 'to the calf' : 'above the knee'}`
    if (view.draped && calf > 0.8) out.legs = `${paint('calf')}, covered`
  }
  if (share('foot') > 0.4) out.shoes = paint('foot')
  if (goal.hair) out.hair = hexOf(goal.hair)
  return out
}
