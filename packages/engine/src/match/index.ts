// match: fits the character to reference pictures. The fit works on the solved mesh, renders only to see what
// the clothes and hair add, and measures its success on real renders: worse is never kept.
import {InvalidInput, type MatchPart} from '@exhuman/contracts'
import {character, keyOf, round} from '../commands/controls.ts'
import {faceHandlers} from '../commands/face.ts'
import {hairHandlers} from '../commands/hair.ts'
import {packPhoto} from '../skin/photo-map.ts'
import type {CommandHandlers} from '../commands/handler.ts'
import {anatomy} from '../head/anatomy.ts'
import {rangeOf, within} from '../head/ranges.ts'
import {axisOf, compareOutlines, type Outline} from '../host/outline.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {EditorState, Vec3} from '../types/state.ts'
import {armSwing, armTurns} from './arms.ts'
import {
  fitOutlines,
  gridTop,
  outlineGap,
  ROWS,
  wantedField,
  type BodyModel,
  type FacePoint,
  type Outlook,
  type PartTrust,
  type Worn,
} from './body.ts'
import {colorGap, corrected, faceColors, hairColor, hexOf, rgbOf, skinAndHair, type FaceColors} from './colors.ts'
import {alignPoints, fitFace, pointErrors, type Camera, type Sight} from './face.ts'
import {CHIN, FEATURE_NAMES, type Face} from './face-points.ts'
import {browWidth} from './brows.ts'
import {boxOf, resample, type Mask} from './mask.ts'
import type {Pixels, Rgb} from './picture.ts'
import {portraitOf, takeLikeness, type LikenessNote} from './likeness.ts'
import {matchHair, type HairMatchRequest} from './hair.ts'
import {compareFace, type CompareRequest} from './face-compare.ts'
import {closeUp, showsSkin, skinOf} from './portrait.ts'
import {silhouette, project, type Orbit, type Placement} from './project.ts'
import {
  coverOf,
  drapedRows,
  layOut,
  personColors,
  readPictures,
  type Laid,
  type Person,
  type PictureInput,
  type ViewName,
} from './references.ts'
import {describeRemains, outfitOf, trustNotes, type ViewResult} from './report.ts'
import {isMesh, takeScan} from './scan.ts'
import {drawSheet, type FacePanel} from './sheet.ts'
import type {Link, Variable} from './solve.ts'
import {
  attach,
  canvasOf,
  HEAD_VERTICES,
  headTriangles,
  limbTurns,
  partsOf,
  shoot,
  solved,
  type LimbTurn,
  type Shot,
} from './stage.ts'

interface MatchRequest {
  readonly pictures: ReadonlyArray<PictureInput>
  readonly rounds: number
  readonly only?: ReadonlyArray<MatchPart>
  readonly height?: number
}

/** Measurements an outline can show, and how far each may plausibly go, as a share of its value or in units. */
const MEASURES: Readonly<Record<string, number>> = {
  height: 0.06,
  'across-shoulder': 0.12,
  chest: 0.2,
  underbust: 0.2,
  waist: 0.25,
  'high-hip': 0.22,
  hip: 0.2,
  neck: 0.14,
  'neck-length': 0.15,
  'neck-to-waist': 0.08,
  'upper-arm-length': 0.07,
  'lower-arm-length': 0.07,
  bicep: 0.22,
  forearm: 0.18,
  wrist: 0.12,
  inseam: 0.07,
  thigh: 0.2,
  knee: 0.16,
  calf: 0.18,
}
/** In cm. Matching again and again must not make a person smaller each time. */
const SHORTEST = 155
/** Neighbours grow and shrink together: how far apart their relative changes usually are. */
const TOGETHER: ReadonlyArray<readonly [string, string, number]> = [
  ['neck', 'chest', 0.08],
  ['neck', 'wrist', 0.07],
  ['forearm', 'wrist', 0.06],
  ['forearm', 'bicep', 0.06],
  ['bicep', 'chest', 0.09],
  ['chest', 'underbust', 0.06],
  ['underbust', 'waist', 0.08],
  ['waist', 'high-hip', 0.07],
  ['high-hip', 'hip', 0.05],
  ['hip', 'thigh', 0.06],
  ['thigh', 'knee', 0.06],
  ['knee', 'calf', 0.05],
  ['wrist', 'knee', 0.07],
  ['upper-arm-length', 'lower-arm-length', 0.03],
  ['upper-arm-length', 'height', 0.035],
  ['inseam', 'height', 0.03],
  ['neck-to-waist', 'height', 0.04],
  ['neck-length', 'height', 0.12],
  ['across-shoulder', 'height', 0.07],
]
/** Degrees by which the two sides of a pose usually differ. */
const UNEVEN = 6
/** Sliders without a unit: build shows in the shape between the measurements. */
const BUILD: Readonly<Record<string, number>> = {'masculine-feminine': 0.7, muscularity: 0.5, fat: 0.6}
/** Loose clothes look like muscle or fat: one match moves these no further than this. */
const BUILD_REACH: Readonly<Record<string, number>> = {muscularity: 1, fat: 1.2}
const LIMB_SPREAD = {clavicle: 4, upperarm: 22, lowerarm: 7, thigh: 8, calf: 4} as const

/** Anatomy rows that a face finder's points can tell apart; the shape sliders come first. */
const ANATOMY = [
  'upperWidth',
  'taper',
  'jawFlare',
  'jawSlope',
  'angleSpan',
  'masseter',
  'preJaw',
  'cheekPeak',
  'cheekLift',
  'lowerPad',
  'chinSquare',
  'chinPoint',
  'chinRise',
  'bridgeSpan',
  'tipSpan',
  'tipLift',
  'alarSpan',
  'nasalDrop',
  'lipSpan',
  'lipLevel',
  'bow',
  'upperEdge',
  'upperArc',
  'lowerEdge',
  'lowerPadLip',
  'cornerRise',
]
/** Ears are not among the points, and depth hardly shows from the front. */
const UNSEEN = /^ear|^skullDepth$/

const outlineOfMask = (mask: Mask): Outline => ({
  ...(boxOf(mask) ?? {left: 0, right: 1, top: 0, bottom: 1}),
  width: mask.width,
  height: mask.height,
  mask: mask.data,
})

const overlapOf = (wanted: Mask, drawn: Mask) => compareOutlines(outlineOfMask(wanted), outlineOfMask(drawn)).overlap

interface Reference {
  readonly person: Person
  readonly laid: Laid
  readonly outlook: Outlook
  readonly name: ViewName
  /** Where the picture was taken from, in degrees around the person. */
  readonly azimuth: number
}

const AZIMUTH: Readonly<Record<ViewName, number>> = {front: 0, 'three-quarter': 38, left: 90, right: -90, back: 180}
const VIEW_WEIGHT: Readonly<Record<ViewName, number>> = {
  front: 1,
  'three-quarter': 0.45,
  left: 0.8,
  right: 0.8,
  back: 0.5,
}

const SHOT = [750, 1000] as const

/** Colours closer than this may be one garment in different light. */
const SAME = 20

/** The dressed character of a shot on the grid of a view, when its picture plane lies at `placement`. */
function dress(shot: Shot, laid: Laid, placement: Placement, own: OwnColors): Worn {
  const scale = shot.placement.scale / placement.scale,
    left = shot.placement.x - placement.x * scale,
    top = shot.placement.y - placement.y * scale
  const mask = resample(shot.mask, left, top, scale, laid.width, laid.height)
  if (!own) return {mask, bare: null, same: null, placement}
  const {g} = canvasOf(laid.width, laid.height)
  g.drawImage(shot.canvas, left, top, laid.width * scale, laid.height * scale, 0, 0, laid.width, laid.height)
  const pixels = g.getImageData(0, 0, laid.width, laid.height)
  const {bare} = skinAndHair(pixels, mask, own.skin, own.hair)
  const same = new Uint8Array(mask.data.length)
  const at = ({data}: Pixels, i: number): Rgb => [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!]
  for (let i = 0; i < same.length; i++)
    if (mask.data[i] && laid.mask.data[i] && !bare[i] && colorGap(at(pixels, i), at(laid.pixels, i)) < SAME) same[i] = 1
  return {mask, bare, same, placement}
}

type OwnColors = {readonly skin: Rgb; readonly hair: Rgb | null} | null

/** Where a shot's figure lies when it is as tall as the picture's and on the same axis. */
function placeByHeight(shot: Shot, laid: Laid): Placement {
  const own = outlineOfMask(shot.mask),
    wanted = outlineOfMask(laid.mask)
  const k = ROWS / (own.bottom - own.top)
  return {
    scale: shot.placement.scale * k,
    x: axisOf(wanted) + (shot.placement.x - axisOf(own)) * k,
    y: gridTop + (shot.placement.y - own.top) * k,
  }
}

/** How far to move the drawn figure sideways so that both cover each other best: long hair moves the axis. */
function bestShift(wanted: Mask, drawn: Mask): number {
  const {width, height} = wanted
  let best = 0,
    most = -1
  for (let shift = -24; shift <= 24; shift++) {
    let both = 0
    for (let y = 0; y < height; y += 2)
      for (let x = Math.max(0, shift); x < Math.min(width, width + shift); x++)
        both += wanted.data[y * width + x]! & drawn.data[y * width + x - shift]!
    if (both > most || (both === most && Math.abs(shift) < Math.abs(best))) {
      most = both
      best = shift
    }
  }
  return best
}

async function match(h: EngineApi, {pictures, rounds, only, height}: MatchRequest) {
  const {ctx} = h
  character(h)
  if (ctx.fixed && (!only || only.includes('body')))
    throw new InvalidInput({
      reason: 'This body is a fixed shape without measurements, so match cannot change it.',
      hint: 'Add --only face,colors, or start from a preset.',
    })
  if (ctx.motion.active)
    throw new InvalidInput({reason: 'A clip is playing.', hint: 'exh animation.stop, then match again.'})
  const wants = (part: MatchPart) => !only?.length || only.includes(part)
  const {people, notes} = await readPictures(pictures)
  const colorGoal = personColors(people)
  const start = ctx.snapshot()

  const orbitOf = (azimuth: number): Orbit => {
    const tall = character(h).model.stature / 100
    return {azimuth, target: [0, tall / 2, 0], distance: 3.36 * Math.max(1.5, tall)}
  }
  const triangles = headTriangles(h)
  // Where the portrait was taken from. The character's own portrait is taken from there too, or a low camera
  // would pass for a long nose.
  let camera: Camera = {azimuth: 0, elevation: 0, distance: 1.3}
  const ownColors = ({shot, face}: {shot: Shot; face: Face | null}): (FaceColors & {hair: Rgb | null}) | null => {
    const found = face && faceColors(shot.pixels, face)
    return found
      ? {...found, hair: ctx.s.look.hair === 'none' ? null : hairColor(shot.pixels, shot.mask, face, found.skin)}
      : null
  }

  // What each figure shows. The pictures of a sheet share the person, so one front view gives its colours to all.
  const first = await closeUp(h, camera)
  if (!first.face)
    throw new InvalidInput({
      reason: "The character's own face is hidden, so match cannot compare it.",
      hint: 'Take off hats, masks and glasses (exh clothing.list), then match again.',
    })
  let own = ownColors(first)

  const whole = people.filter(p => p.figure && !p.figure.cropped && p.said !== 'face')
  const laidOut = whole.map(person => ({person, laid: layOut(person)}))
  const bodyParts = partsOf(h)
  const shots = new Map<number, Shot>()
  const shotAt = async (azimuth: number) => {
    const found = shots.get(azimuth)
    if (found) return found
    const shot = await shoot(h, orbitOf(azimuth), ...SHOT)
    shots.set(azimuth, shot)
    return shot
  }
  const references: Reference[] = []
  for (const {person, laid} of laidOut) {
    const name = await nameView(person, laid)
    // Three quarters may show either side.
    const azimuth = AZIMUTH[name] * (name === 'three-quarter' && person.face && person.face.turn < 0 ? -1 : 1)
    // Two pictures of one side say the same thing twice, but not worse.
    const {bare, hair} = coverOf(laid, colorGoal)
    references.push({
      person,
      laid,
      name,
      azimuth,
      outlook: {
        name: references.some(r => r.name === name) ? `${name} ${references.length + 1}` : name,
        azimuth,
        width: laid.width,
        height: laid.height,
        wanted: laid.mask,
        bare,
        hair,
        draped: drapedRows(laid),
        weight: VIEW_WEIGHT[name],
        anchors: [],
      },
    })
  }
  // A skirt that parts from the legs in front hides the same rows from the side.
  const draped = references.map(r => r.outlook.draped).find(d => d) ?? null
  for (const [i, r] of references.entries())
    references[i] = {...r, outlook: {...r.outlook, draped: r.outlook.draped ?? draped}}

  async function nameView({said, face}: Person, laid: Laid): Promise<ViewName> {
    if (said && said !== 'side' && said in AZIMUTH) return said as ViewName
    const candidates: ViewName[] =
      said === 'side'
        ? ['left', 'right']
        : face && Math.abs(face.turn) < 16
          ? ['front']
          : face && Math.abs(face.turn) < 58
            ? // The finder sees a profile as less than it is.
              Math.abs(face.turn) < 33
              ? ['three-quarter']
              : ['three-quarter', face.turn > 0 ? 'left' : 'right']
            : ['back', 'left', 'right']
    if (candidates.length === 1) return candidates[0]!
    const field = wantedField({wanted: laid.mask} as Outlook)
    let best = candidates[0]!,
      least = Infinity
    for (const name of candidates) {
      const shot = await shotAt(AZIMUTH[name] * (name === 'three-quarter' && face && face.turn < 0 ? -1 : 1))
      const worn = dress(shot, laid, placeByHeight(shot, laid), null)
      const drawn = wantedField({wanted: worn.mask} as Outlook)
      let gap = 0
      for (let i = 0; i < field.length; i++) gap += Math.min(12, Math.abs(field[i]! - drawn[i]!))
      if (gap < least) {
        least = gap
        best = name
      }
    }
    return best
  }

  const faces = people
    .filter(
      (p): p is Person & {face: Face} =>
        p.face !== null &&
        Math.abs(p.face.turn) < 58 &&
        !references.some(r => r.person === p && (r.name === 'left' || r.name === 'right')),
    )
    .sort((a, b) => sharpness(b.face) - sharpness(a.face))
  const main = faces.find(p => Math.abs(p.face.turn) < 20)
  if (!references.length && !main)
    throw new InvalidInput({
      reason: 'The pictures show neither a whole person nor a face from the front.',
      hint: 'Add a front view or a portrait: exh match front.png face.png.',
    })

  /** Measures everything, or only the head when the views are still good from before. */
  const measure = async (views?: ReadonlyArray<ViewResult>) => {
    if (!views) shots.clear()
    const results: ViewResult[] = [...(views ?? [])]
    for (const {outlook, name, laid, azimuth} of views ? [] : references) {
      const shot = await shotAt(azimuth)
      const by = placeByHeight(shot, laid),
        placement = {...by, x: by.x + bestShift(laid.mask, dress(shot, laid, by, null).mask)}
      const worn = dress(shot, laid, placement, own)
      results.push({outlook, name, shot, placement, worn, overlap: overlapOf(laid.mask, worn.mask)})
    }
    const near = await closeUp(h, camera)
    const face = main && near.face ? pointErrors(main.face, alignPoints(main.face.points, near.face.points)) : null
    own = ownColors(near) ?? own
    return {views: results, face, near, colors: own}
  }
  type Measured = Awaited<ReturnType<typeof measure>>

  let before = await measure()
  /** Where the portrait was taken from, judged by the face as it is now. */
  const findCamera = async (at: Measured): Promise<Measured> => {
    const {sights} = await sightsOf(at)
    if (!sights.length) return at
    const variables = faceVariables(h)
    ;({camera} = fitFace(faceModel(h, variables, new Map()), variables, sights.slice(0, 1), 0))
    return measure(at.views)
  }
  if (main) before = await findCamera(before)

  // The face first: the body is then scaled by a face of the right length.
  let now: Measured = before
  let likeness: LikenessNote | null = null
  if (main && wants('face')) {
    const changes = new Map<string, Float32Array>()
    // The camera found with another person's face is a little off, so it is looked for again with the new one.
    for (let look = 0; look < 2; look++) {
      if (look) now = await findCamera(now)
      for (let pass = 0; pass < rounds; pass++) {
        const undo = ctx.snapshot()
        const {sights, points} = await sightsOf(now)
        if (!points) break
        const variables = faceVariables(h)
        const fit = fitFace(faceModel(h, variables, changes), variables, sights, rounds)
        await h.edit(s => writeFace(s, variables, fit.values))
        const next = await measure(now.views)
        if (next.face && now.face && next.face.cost < now.face.cost) {
          now = next
        } else {
          await h.restore(undo)
          break
        }
      }
    }
    // Then what the sliders cannot reach.
    likeness = await takeLikeness(h, people, {rounds})
    if (likeness) now = await findCamera(await measure(now.views))
    await refresh()
  }

  async function refresh() {
    now = await measure()
  }

  /** Every picture of the face, with the finder's points on the character seen from the same side. */
  async function sightsOf(at: Measured) {
    const sights: Sight[] = []
    let points: (FacePoint | null)[] | null = null
    const {model} = character(h)
    for (const {face, from} of faces.slice(0, 4)) {
      const turned = Math.abs(face.turn) >= 20
      const azimuth = turned ? Math.sign(face.turn) * 38 : 0
      const seen = turned ? await closeUp(h, {...camera, azimuth, elevation: 0}) : at.near
      if (!seen.face) continue
      const lying = attach(seen.shot, seen.face, model.positions, triangles)
      if (!turned) points ??= lying
      const share = sharpness(face) / sharpness(main!.face)
      sights.push({
        name: `${from} ${sights.length}`,
        face,
        azimuth: azimuth + (turned ? face.turn - seen.face.turn : 0),
        weight: (turned ? 0.35 : 1) * Math.min(1, share) ** 1.5,
        points: lying,
      })
    }
    sights.sort((a, b) => Math.abs(a.azimuth) - Math.abs(b.azimuth) || b.weight - a.weight)
    return {sights, points}
  }

  let trust: ReadonlyArray<ReadonlyArray<PartTrust>> = []
  let hidden: string[] = []
  let limits: string[] = []
  if (references.length && (wants('body') || wants('pose'))) {
    const {points} = main ? await sightsOf(now) : {points: null}
    if (points)
      for (const [i, {person, laid, outlook}] of references.entries()) {
        const {face} = person
        if (!face || Math.abs(face.turn) > 25) continue
        references[i] = {
          ...references[i]!,
          outlook: {
            ...outlook,
            // Eyes, nose, mouth and chin: with them the length of the body is measured in faces.
            anchors: [33, 263, 1, 61, 291, CHIN].flatMap(k => {
              const [x, y] = laid.toGrid(...face.points[k]!)
              const at = points[k]
              return at ? [{x, y, at}] : []
            }),
          },
        }
      }
    const fitted = await fitBody()
    trust = fitted.trust
    hidden = fitted.hidden
    limits = fitted.limits
    if (wants('pose')) await hangArms()
  }

  /** Turns the arms until the hands and forearms beside the body are where the pictures have them. */
  async function hangArms() {
    const facing = references.findIndex(r => r.name === 'front' || r.name === 'back'),
      slanted = references.findIndex(r => r.name === 'three-quarter')
    const {jointNames} = character(h).body
    const joints = ['upperarm_l', 'upperarm_r'] as const
    const look = (index: number) => {
      const {laid, azimuth} = references[index]!,
        {worn, placement} = now.views[index]!
      const {joints: at} = solved(h, ctx.s)
      const [left, right] = joints.map(joint => {
        const k = 3 * jointNames.indexOf(joint)
        const [x, y] = project([at[k]!, at[k + 1]!, at[k + 2]!], orbitOf(azimuth), placement)
        return [x!, y!] as const
      }) as [readonly [number, number], readonly [number, number]]
      return {wanted: laid.mask, drawn: worn.mask, azimuth, left, right}
    }
    /** Degrees to the right of the picture for the left and the right arm. */
    const outwards = () => {
      if (facing < 0) return [null, null]
      const {wanted, drawn, azimuth, left, right} = look(facing)
      const axis = axisOf(outlineOfMask(wanted))
      // From the front the left arm is on the right.
      return azimuth === 0
        ? armTurns(wanted, drawn, axis, [right, left]).reverse()
        : armTurns(wanted, drawn, axis, [left, right])
    }
    const backwards = () => {
      if (slanted < 0) return 0
      const {wanted, drawn, azimuth, left, right} = look(slanted)
      const swing = armSwing(wanted, drawn, (left[1] + right[1]) / 2) ?? 0
      return Math.max(-20, Math.min(20, swing / Math.sin((azimuth * Math.PI) / 180)))
    }
    for (let pass = 0; pass < 4; pass++) {
      const out = outwards(),
        back = backwards()
      if ([...out, back].every(turn => Math.abs(turn ?? 0) < 0.7)) return
      const sideways = facing < 0 ? [] : limbTurns(h, ctx.s, references[facing]!.azimuth),
        fromSide = limbTurns(h, ctx.s, 90)
      const undo = ctx.snapshot()
      await h.edit(s => {
        for (const [i, joint] of joints.entries()) {
          const from = (s.angles[joint] as Vec3 | undefined) ?? [0, 0, 0],
            [a, b] = [sideways, fromSide].map(limbs => limbs.find(l => l.joint === joint)?.angles ?? [0, 0, 0])
          s.angles[joint] = from.map((v, c) => round(v + (out[i] ?? 0) * a![c]! + back * b![c]!, 3)) as Vec3
        }
      })
      const next = await measure(),
        gain = next.views.reduce((sum, v, k) => sum + v.overlap - now.views[k]!.overlap, 0)
      if (gain <= 0) {
        await h.restore(undo)
        shots.clear()
        return
      }
      now = next
    }
  }

  async function fitBody() {
    const base = ctx.snapshot()
    const {body} = character(h)
    const bounds = ctx.bounds
    const front = references.find(r => r.name === 'front' || r.name === 'back') ?? references[0]!
    const turns = wants('pose') ? limbTurns(h, base, front.outlook.azimuth) : []
    const fittedNow = character(h).model.creatorValues ?? character(h).model.values
    const variables: (Variable & {readonly control?: number; readonly turn?: LimbTurn})[] = []
    if (wants('body'))
      for (const control of body.controls) {
        const key = keyOf(control.label),
          share = MEASURES[key],
          build = BUILD[key]
        if ((share === undefined && build === undefined) || control.diagnostic) continue
        const at = base.targets[control.id] ?? fittedNow[control.id]!
        const {min, max} = bounds[control.id] ?? control
        const known = key === 'height' && height !== undefined
        const value = known ? height : at,
          spread = build ?? at * share!,
          // The live range is where the solver is at ease; a real body may lie a little outside.
          beyond = build ? 0 : 0.04 * at,
          reach = BUILD_REACH[key] ?? Infinity
        variables.push({
          key,
          control: control.id,
          start: value,
          // A picture shows proportions, not centimetres: a large head must not make a very short person.
          min: known
            ? value
            : Math.max(
                key === 'height' ? Math.max(0.92 * at, Math.min(at, SHORTEST)) : at - reach,
                Math.min(min - beyond, at),
              ),
          max: known ? value : Math.min(key === 'height' ? 1.08 * at : at + reach, Math.max(max + beyond, at)),
          spread: known ? 1e-3 : spread,
          step: build ? 0.25 : Math.max(0.5, 0.05 * at),
        })
      }
    for (const turn of turns) {
      const spread = LIMB_SPREAD[turn.limb]
      variables.push({key: turn.joint, turn, start: 0, min: -4 * spread, max: 4 * spread, spread, step: 3})
    }
    const linksOf = (active: typeof variables): Link[] => {
      const at = (key: string) => active.findIndex(v => v.key === key)
      const pairs = TOGETHER.flatMap(([a, b, apart]): Link[] => {
        const [first, second] = [at(a), at(b)]
        if (first < 0 || second < 0) return []
        return [{first, second, a: 1 / (apart * active[first]!.start), b: 1 / (apart * active[second]!.start)}]
      })
      const sides = active.flatMap(({turn}, first): Link[] => {
        const second = turn?.joint.endsWith('_l') ? at(turn.joint.replace(/_l$/, '_r')) : -1
        // The same turn in the picture opens one arm and closes the other.
        return second < 0 ? [] : [{first, second, a: 1 / UNEVEN, b: -1 / UNEVEN}]
      })
      return [...pairs, ...sides]
    }
    const write = (s: EditorState, active: typeof variables, values: ReadonlyArray<number>) => {
      s.targets = {...base.targets}
      s.angles = {...base.angles}
      for (const [i, {control, turn}] of active.entries()) {
        const value = values[i]!
        if (control !== undefined) s.targets[control] = value
        if (turn) {
          const from = (base.angles[turn.joint] as Vec3 | undefined) ?? [0, 0, 0]
          s.angles[turn.joint] = from.map((v, c) => round(v + value * turn.angles[c]!, 3)) as Vec3
        }
      }
    }
    // How each variable moves the body hardly depends on the others, so it is measured once.
    const changes = new Map<string, Float32Array>()
    const modelFor = (active: typeof variables): BodyModel => ({
      triangles: body.triangles,
      parts: bodyParts,
      orbit: orbitFixed,
      pose: values => {
        const state = {...base, solved: null} as EditorState
        write(state, active, values)
        return solved(h, state).positions
      },
      changes,
    })
    // The camera stays where the first shots were taken, whatever becomes of the height.
    const orbits = new Map(references.map(({azimuth}) => [azimuth, orbitOf(azimuth)]))
    const [{target, distance}] = [...orbits.values()] as [Orbit]
    const orbitFixed = (azimuth: number): Orbit => ({azimuth, target, distance})

    let active = variables
    let values = active.map(v => v.start)
    // Arms and legs that are far from the picture's are out of reach of a step by step fit: look around first.
    if (turns.length) values = searchPose(modelFor(active), active, values, front, now)
    const apply = async (at: ReadonlyArray<number>) => {
      await h.edit(s => write(s, active, at), {measure: true, resetFit: true})
      shots.clear()
    }
    const wornBy = async (placements?: ReadonlyArray<Placement>): Promise<Worn[]> => {
      const out: Worn[] = []
      for (const [i, {azimuth, laid}] of references.entries()) {
        const shot = await shoot(h, orbitFixed(azimuth), ...SHOT)
        out.push(dress(shot, laid, placements?.[i] ?? placeByHeight(shot, laid), own))
      }
      return out
    }
    const outlooks = references.map(r => r.outlook)
    const undo = ctx.snapshot()
    await apply(values)
    let worn = await wornBy()
    let fit = fitOutlines(modelFor(active), active, outlooks, worn, {
      rounds: 4,
      trust: 1,
      links: linksOf(active),
      from: extended(values, worn),
    })
    // A measurement the pictures hardly show keeps following the others instead of being pinned to a guess.
    // A neck behind hair or a collar only seems to show in the shoulders beside it.
    const neckless = references.every(
      (r, i) => (r.name !== 'front' && r.name !== 'back') || fit.trust[i]!.some(t => t.part === 'neck' && t.reason),
    )
    const seen = active.map(
      (v, i) =>
        v.turn !== undefined ||
        (fit.known[i]! > 0.3 && !(neckless && v.key === 'neck')) ||
        (v.key === 'height' && height !== undefined),
    )
    const hiddenKeys = active.filter((_, i) => !seen[i]).map(v => v.key)
    values = fit.values.slice(0, active.length).filter((_, i) => seen[i])
    active = active.filter((_, i) => seen[i])
    for (let round = 0; round < rounds; round++) {
      await apply(values)
      worn = await wornBy(fit.placements)
      // The live range of one measurement follows the others.
      active = active.map(v => {
        const range = v.control === undefined || v.min === v.max ? null : ctx.bounds[v.control]
        return range && v.key !== 'height'
          ? {...v, min: Math.min(v.min, range.min), max: Math.max(v.max, range.max)}
          : v
      })
      fit = fitOutlines(modelFor(active), active, outlooks, worn, {
        rounds: 3,
        trust: 1,
        links: linksOf(active),
        from: extended(values, worn),
      })
      const moved = Math.max(...active.map((v, i) => Math.abs(fit.values[i]! - values[i]!) / v.spread))
      values = fit.values.slice(0, active.length)
      if (moved < 0.02) break
    }
    await apply(values)
    // Ask for the body that was reached, not for the one that pulled it there.
    const {model} = character(h),
      reached = model.creatorValues ?? model.values
    await h.edit(
      s => {
        for (const {control, key} of active)
          if (control !== undefined && !(key === 'height' && height !== undefined)) {
            s.targets[control] = round(reached[control]!, 2)
            // Read from a picture, not asked for: the solver may miss it without a fault.
            ;(s.fitTargets ??= {})[control] = s.targets[control]
          }
      },
      {measure: true, resetFit: true},
    )
    shots.clear()
    const next = await measure()
    if (score(next) > score(now)) now = next
    else {
      await h.restore(undo)
      now = await measure()
    }
    const atLimit = active.filter(
      (v, i) =>
        v.control !== undefined &&
        Math.abs(values[i]! - v.start) > 0.01 * Math.abs(v.start) &&
        (values[i]! >= v.max - 1e-6 || values[i]! <= v.min + 1e-6),
    )
    return {trust: fit.trust, hidden: hiddenKeys, limits: atLimit.map(v => v.key)}
  }

  // Colours last: thicker brows move the finder's points a little, and the lips are read between those.
  if (main && wants('face')) await fitBrows(main)
  const skinFrom = wants('skin') ? faces.filter(showsSkin) : []
  const ownSkin = skinFrom.length ? await takeSkin() : null
  if (colorGoal && wants('colors')) {
    await fitColors(colorGoal)
  }

  /** The person's freckles, moles and blush, from every picture that is close enough to show them. */
  async function takeSkin() {
    const planes = await skinOf(h, skinFrom)
    if (!planes) return null
    const from = [...new Map(skinFrom.flatMap(({source}) => (source ? [[source.sha256, source]] : []))).values()]
    const map = packPhoto(planes)
    await h.edit(
      s => {
        s.look.photoSkin = {version: 1, map, strength: s.look.photoSkin?.strength || 100, from}
      },
      {scene: true},
    )
    now = await measure(now.views)
    return {from: skinFrom.map(p => p.from), strength: ctx.s.look.photoSkin!.strength}
  }

  /** Thicker or thinner brows, until they are as wide as in the picture. A thickness that was set stays. */
  async function fitBrows({pixels, face}: Person & {face: Face}) {
    if (ctx.s.look.browThickness !== undefined) return
    const seen = faceColors(pixels, face)
    const goal = seen?.brows && browWidth(pixels, face, seen.skin, seen.brows)
    if (!goal) return
    let value = 50
    for (let pass = 0; pass < 2; pass++) {
      const {near, colors} = now
      const drawn = near.face && colors?.brows && browWidth(near.shot.pixels, near.face, colors.skin, colors.brows)
      if (!drawn) return
      // 50 more doubles the height of the brow. Grey brows and folded lids are easy to misread, so not to the ends.
      const next = Math.round(Math.max(35, Math.min(95, value + 50 * Math.log2(goal / drawn))))
      if (Math.abs(next - value) < 5) return
      value = next
      await h.edit(s => {
        s.look.browThickness = value
      })
      now = await measure(now.views)
    }
  }

  async function fitColors(goal: NonNullable<typeof colorGoal>) {
    let best = now,
      undo = ctx.snapshot()
    for (let pass = 0; pass < 4; pass++) {
      const seen = now.colors
      if (!seen) break
      const look = ctx.s.look
      const tone = hexOf(corrected(rgbOf(look.skin), seen.skin, goal.skin))
      if (colorGap(seen.skin, goal.skin) > 1.5) await faceHandlers['skin.set'](h, {tone})
      if (goal.lips && seen.lips) {
        const lip = hexOf(corrected(rgbOf(look.lipColor ?? '#af565f'), seen.lips, goal.lips))
        await faceHandlers['lips.set'](h, {
          values: {lipColor: lip, lipLowerColor: lip, lipTint: Math.max(70, look.lipTint ?? 0)},
        })
      }
      if (goal.eyes && seen.eyes && look.eyeSource !== 'creator' && look.eyeColor)
        await faceHandlers['eyes.set'](h, {
          side: 'both',
          values: {eyeColor: hexOf(corrected(rgbOf(look.eyeColor), seen.eyes, goal.eyes))},
        })
      const brow =
        goal.brows && seen.brows ? hexOf(corrected(rgbOf(look.browColor ?? '#392322'), seen.brows, goal.brows)) : null
      if (brow)
        await h.edit(s => {
          s.look.browColor = brow
        })
      if (goal.hair && seen.hair && look.hair !== 'none' && look.hairColor)
        await hairHandlers['hair.color'](h, {color: hexOf(corrected(rgbOf(look.hairColor), seen.hair, goal.hair))})
      now = await measure(now.views)
      if (colorOff(now, goal) >= colorOff(best, goal)) {
        await h.restore(undo)
        now = best
        break
      }
      best = now
      undo = ctx.snapshot()
    }
  }

  // The views were drawn before the colours changed.
  if (colorGoal && wants('colors') && references.length) now = await measure()

  /** The finder reads some places differently on a render. After sculpting, the mesh itself says where they are. */
  function sculptedErrors(face: Measured['face'], note: LikenessNote): Measured['face'] {
    if (!face) return null
    const features = {...face.features}
    // The length from brows to chin is taken as 112 mm.
    for (const name of FEATURE_NAMES) features[name] = (note.off.front?.[name]?.[1] ?? 1.12 * features[name]) / 1.12
    return {...face, features, all: FEATURE_NAMES.reduce((sum, name) => sum + features[name], 0) / FEATURE_NAMES.length}
  }

  function score(at: Measured): number {
    const parts: [number, number][] = []
    if (at.views.length) parts.push([at.views.reduce((sum, v) => sum + v.overlap, 0) / at.views.length, 1])
    if (at.face) parts.push([Math.max(0, 1 - at.face.all / 10), 1.5])
    if (colorGoal && at.colors) parts.push([Math.max(0, 1 - colorOff(at, colorGoal) / 40), 0.5])
    return parts.reduce((sum, [v, w]) => sum + v * w, 0) / parts.reduce((sum, [, w]) => sum + w, 0)
  }

  const facePanel: FacePanel | null =
    main && now.near.face
      ? {wanted: {canvas: main.canvas, face: main.face}, drawn: {canvas: now.near.shot.canvas, face: now.near.face}}
      : null
  const imageBase64 = await drawSheet(
    facePanel,
    now.views.map(({outlook, shot, placement, worn}, i) => {
      const {person, laid} = references[i]!
      const [x, y] = [
        person.figure!.left - laid.toGrid(person.figure!.left, 0)[0] * laid.scale,
        person.figure!.top - gridTop * laid.scale,
      ]
      return {view: outlook, source: person.canvas, from: {x, y, scale: laid.scale}, shot, drawn: worn.mask, placement}
    }),
  )
  const end = ctx.snapshot()
  if (likeness) now = {...now, face: sculptedErrors(now.face, likeness)}
  const pair = (a: number, b: number, digits = 2): [number, number] => [round(a, digits), round(b, digits)]
  const colorNames = ['skin', 'lips', 'eyes', 'brows', 'hair'] as const
  return {
    score: pair(score(before), score(now)),
    outline: Object.fromEntries(
      now.views.map((v, i) => [v.outlook.name, pair(before.views[i]!.overlap, v.overlap, 3)]),
    ),
    ...(before.face && now.face
      ? {
          face: Object.fromEntries([
            ['all', pair(before.face.all, now.face.all)],
            ...FEATURE_NAMES.map(name => [name, pair(before.face!.features[name], now.face!.features[name])]),
          ]),
        }
      : {}),
    ...(colorGoal
      ? {
          colors: Object.fromEntries(
            colorNames.flatMap(name => {
              const [wanted, a, b] = [colorGoal[name], before.colors?.[name], now.colors?.[name]]
              return wanted && a && b
                ? [[name, {wanted: hexOf(wanted), off: pair(colorGap(a, wanted), colorGap(b, wanted), 1)}]]
                : []
            }),
          ),
        }
      : {}),
    ...(likeness ? {likeness} : {}),
    ...(ownSkin ? {skin: ownSkin} : {}),
    set: changesBetween(h, start, end),
    leftAlone: trustNotes(
      hidden,
      trust,
      references.map(r => r.outlook),
    ),
    ...outfit(),
    remains: describeRemains({
      views: now.views,
      references: references.map(r => r.outlook),
      face: now.face,
      likeness,
      faceValues: end,
      colors: now.colors,
      goal: colorGoal,
      hairWorn: end.look.hair !== 'none',
      limits,
      notes,
      parts: partsOnGrid,
    }),
    imageBase64,
  }

  function partsOnGrid(view: ViewResult): Uint8Array {
    const {model} = character(h)
    const projected = project(model.positions, view.shot.orbit, view.placement)
    const out = new Uint8Array(view.outlook.width * view.outlook.height)
    const one = {width: view.outlook.width, height: view.outlook.height, data: new Uint8Array(out.length)}
    const tri = body3(h)
    for (let part = 1; part < 10; part++) {
      const own: number[] = []
      for (let t = 0; t < tri.length; t += 3)
        if (bodyParts[tri[t]!] === part) own.push(tri[t]!, tri[t + 1]!, tri[t + 2]!)
      silhouette(projected, own, one.width, one.height, one)
      for (let i = 0; i < out.length; i++) if (one.data[i]) out[i] = part
    }
    return out
  }

  function outfit() {
    const at = now.views.findIndex(v => v.name === 'front')
    if (at < 0 || !colorGoal) return {}
    const {laid, outlook} = references[at]!
    const wears = outfitOf(laid, outlook, partsOnGrid(now.views[at]!), colorGoal)
    return Object.keys(wears).length ? {wears} : {}
  }
}

const body3 = (h: EngineApi) => character(h).body.triangles

const sharpness = (face: Face) => {
  const [a, b] = [face.points[168]!, face.points[CHIN]!]
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

/** Placement variables follow the body's in the fit; they start where the last render put the views. */
const extended = (values: ReadonlyArray<number>, worn: ReadonlyArray<Worn>) => [
  ...values,
  ...worn.flatMap(({placement}) => [placement.scale, placement.x, placement.y, 0]),
]

const colorOff = (
  at: {readonly colors: (FaceColors & {readonly hair: Rgb | null}) | null},
  goal: FaceColors & {readonly hair: Rgb | null},
) => {
  const gaps = (['skin', 'skin', 'lips', 'eyes', 'brows', 'hair'] as const).flatMap(name => {
    const [a, b] = [at.colors?.[name], goal[name]]
    return a && b ? [Math.min(40, colorGap(a, b))] : []
  })
  return gaps.length ? gaps.reduce((sum, v) => sum + v, 0) / gaps.length : 40
}

function searchPose(
  model: BodyModel,
  variables: ReadonlyArray<Variable & {readonly turn?: LimbTurn}>,
  values: number[],
  front: Reference,
  now: {readonly views: ReadonlyArray<ViewResult>},
): number[] {
  const view = now.views.find(v => v.outlook.name === front.outlook.name)
  if (!view) return values
  const field = wantedField(front.outlook)
  const gap = (at: number[]) => outlineGap(model, front.outlook, field, view.placement, at)
  let best = [...values],
    least = gap(best)
  const look = (limb: LimbTurn['limb'], turns: number[]) => {
    const ids = variables.flatMap((v, i) => (v.turn?.limb === limb ? [i] : []))
    const from = [...best]
    for (const turn of turns) {
      // Both sides open or close together, then each settles by itself in the fit.
      const next = [...from]
      for (const i of ids) next[i] = from[i]! + (variables[i]!.key.endsWith('_l') ? turn : -turn)
      const off = gap(next)
      if (off < least - 0.002) {
        least = off
        best = next
      }
    }
  }
  look('upperarm', [-50, -40, -30, -20, -10, 10, 20, 30, 40, 50])
  look('thigh', [-12, -8, -4, 4, 8, 12])
  look('lowerarm', [-10, 10])
  look('upperarm', [-5, 5])
  return best
}

type FaceVariable = Variable & {readonly row: boolean}

function faceVariables(h: EngineApi): FaceVariable[] {
  const {head} = character(h),
    s = h.ctx.s.head
  const sides = s.anatomy as {left?: Record<string, number>; right?: Record<string, number>} | undefined
  const rows = new Set(
    Object.values(anatomy)
      .flat()
      .map(r => r.id),
  )
  const slider = (key: string, now: number, spread: number, row: boolean): FaceVariable => ({
    key,
    row,
    start: 0,
    now,
    min: rangeOf(key)[0],
    max: rangeOf(key)[1],
    // The prior is about the neutral face, not about where an earlier match left off.
    spread,
    step: 20,
  })
  return [
    ...head.controls.filter(c => !UNSEEN.test(c.id)).map(c => slider(c.id, Number(s.values?.[c.id] ?? 0), 45, false)),
    ...ANATOMY.filter(id => rows.has(id)).map(id =>
      slider(id, ((sides?.left?.[id] ?? 0) + (sides?.right?.[id] ?? 0)) / 2, 38, true),
    ),
  ]
}

function writeFace(s: EditorState, variables: ReadonlyArray<FaceVariable>, values: ReadonlyArray<number>) {
  const shape = {...s.head.values},
    old = s.head.anatomy as {left?: Record<string, number>; right?: Record<string, number>} | undefined
  const sides = {left: {...old?.left}, right: {...old?.right}}
  for (const [i, {key, row, now = 0}] of variables.entries()) {
    const value = round(values[i]!, 1)
    if (!row) shape[key] = value
    else
      for (const side of ['left', 'right'] as const) {
        // Sides that differ keep their difference.
        const next = within(key, (sides[side][key] ?? 0) + value - now)
        if (Math.abs(next) >= 0.5) sides[side][key] = round(next, 1)
        else delete sides[side][key]
      }
  }
  s.head.values = shape
  s.head.anatomy = sides
}

function faceModel(h: EngineApi, variables: ReadonlyArray<FaceVariable>, changes: Map<string, Float32Array>) {
  const base = h.ctx.snapshot()
  const {positions} = character(h).model
  const mid = (axis: number) => (positions[3 * 2935 + axis]! + positions[3 * 16958 + axis]!) / 2
  return {
    center: [0, mid(1), mid(2) - 0.06] as const,
    changes,
    shape: (values: ReadonlyArray<number>) => {
      const state = {...base, head: {...base.head}} as EditorState
      writeFace(state, variables, values)
      return solved(h, state).positions.subarray(0, 3 * HEAD_VERTICES)
    },
  }
}

/** What the match changed, by the keys the other commands use. */
function changesBetween(h: EngineApi, before: EditorState, after: EditorState) {
  const {body, model} = character(h)
  const old = solved(h, before)
  const was = Array.from(old.creatorValues ?? old.values)
  const is = model.creatorValues ?? model.values
  // The solve above reused the shown frame's arrays: put the character back.
  h.ctx.draw()
  const pairs = <T>(entries: [string, T][]) => (entries.length ? Object.fromEntries(entries) : undefined)
  const measures = pairs(
    body.controls
      .filter(c => after.targets[c.id] !== before.targets[c.id])
      .map((c): [string, [number, number]] => [keyOf(c.label), [round(was[c.id]!, 1), round(is[c.id]!, 1)]]),
  )
  const pose = pairs(
    Object.keys(after.angles)
      .filter(id => JSON.stringify(after.angles[id]) !== JSON.stringify(before.angles[id]))
      .map((id): [string, number[]] => [id, after.angles[id]!.map(v => round(v, 1))]),
  )
  type Sides = {left?: Record<string, number>}
  const values = (s: EditorState): Record<string, number> => ({
    ...s.head.values,
    ...(s.head.anatomy as Sides | undefined)?.left,
  })
  const [faceWas, faceIs] = [values(before), values(after)]
  const face = pairs(
    [...new Set([...Object.keys(faceWas), ...Object.keys(faceIs)])]
      .map((id): [string, [number, number]] => [id, [Math.round(faceWas[id] ?? 0), Math.round(faceIs[id] ?? 0)]])
      .filter(([, [a, b]]) => Math.abs(a - b) >= 3)
      .sort(([, a], [, b]) => Math.abs(b[1] - b[0]) - Math.abs(a[1] - a[0]))
      .slice(0, 12),
  )
  const look = pairs(
    (['skin', 'lipColor', 'eyeColor', 'eyeIris', 'browColor', 'hairColor'] as const)
      .filter(key => after.look[key] !== before.look[key])
      .map((key): [string, string] => [key, String(after.look[key])]),
  )
  return {...(measures && {body: measures}), ...(pose && {pose}), ...(face && {face}), ...(look && {look})}
}

interface PhotoRequest {
  readonly pictures?: ReadonlyArray<PictureInput>
  readonly strength?: number
  readonly remove?: boolean
}

/** Only the complexion of the person in some portraits; or how strong it shows, or none. */
async function skinPhoto(h: EngineApi, {pictures, strength, remove}: PhotoRequest) {
  const {ctx} = h
  const old = ctx.s.look.photoSkin
  const answer = () => {
    const own = ctx.s.look.photoSkin
    return {photo: own ? {from: own.from.map(f => f.picture), strength: own.strength} : null}
  }
  if (remove) {
    if (old)
      await h.edit(
        s => {
          delete s.look.photoSkin
        },
        {scene: true},
      )
    return answer()
  }
  if (!pictures?.length) {
    if (!old)
      throw new InvalidInput({
        reason: 'This character has no skin from a picture yet.',
        hint: 'Give a portrait: exh skin.photo face.png',
      })
    await h.edit(
      s => {
        s.look.photoSkin = {...old, strength: strength ?? old.strength}
      },
      {scene: true},
    )
    return answer()
  }
  const {people} = await readPictures(pictures)
  const near = people.filter(showsSkin)
  const planes = near.length ? await skinOf(h, near) : null
  if (!planes)
    throw new InvalidInput({
      reason: near.length
        ? 'Too little bare skin shows in the picture.'
        : 'No picture shows a face that is large enough and turned to the camera.',
      hint: 'Use a sharp portrait in even light, from the front or three quarters, at least 400 pixels wide.',
    })
  const from = [...new Map(near.flatMap(({source}) => (source ? [[source.sha256, source]] : []))).values()]
  const map = packPhoto(planes)
  await h.edit(
    s => {
      s.look.shade = 'studio'
      s.look.photoSkin = {version: 1, map, strength: strength ?? old?.strength ?? 100, from}
    },
    {scene: true},
  )
  return answer()
}

/** Only the shape of the face, from the face as it is now; or how strong it shows, or none. */
async function faceLikeness(h: EngineApi, {pictures, strength, remove}: PhotoRequest) {
  const {ctx} = h
  const old = ctx.s.head.likeness
  const answer = (note?: LikenessNote) => {
    const own = ctx.s.head.likeness
    return {
      likeness: own
        ? {from: own.from.map(f => f.picture), strength: own.strength, ...(note ? {off: note.off} : {})}
        : null,
    }
  }
  if (remove) {
    if (old)
      await h.edit(s => {
        delete s.head.likeness
      })
    return answer()
  }
  if (!pictures?.length) {
    if (!old)
      throw new InvalidInput({
        reason: 'This face has no likeness from a picture yet.',
        hint: 'Give a portrait: exh face.likeness face.png',
      })
    await h.edit(s => {
      s.head.likeness = {...old, strength: strength ?? old.strength}
    })
    return answer()
  }
  const meshes = pictures.filter(isMesh)
  if (meshes.length) {
    if (pictures.length > 1)
      throw new InvalidInput({
        reason: 'A mesh already shows the face from all sides, so it goes alone.',
        hint: `exh face.likeness ${meshes[0]!.name}`,
      })
    return answer(await takeScan(h, meshes[0]!, {strength}))
  }
  const {people} = await readPictures(pictures)
  const faces = people.filter((p): p is Person & {face: Face} => p.face !== null)
  if (!portraitOf(faces))
    throw new InvalidInput({
      reason: 'No picture shows a face that is large enough and from the front.',
      hint: 'Use a sharp portrait from the front, at least 400 pixels wide; add three quarters with --also.',
    })
  const note = await takeLikeness(h, people, {rounds: 2, strength})
  if (!note)
    throw new InvalidInput({
      reason: 'The face could not be brought closer to the picture, so it stays as it was.',
      hint: 'Take off hats, masks and glasses, or run exh match, which fits the face sliders first.',
    })
  return answer(note)
}

export const matchHandlers = {
  'hair.match': (h: EngineApi, input: unknown) => matchHair(h, input as HairMatchRequest),
  'skin.photo': (h: EngineApi, input: unknown) => skinPhoto(h, input as PhotoRequest),
  'face.likeness': (h: EngineApi, input: unknown) => faceLikeness(h, input as PhotoRequest),
  'face.compare': (h: EngineApi, input: unknown) => compareFace(h, input as CompareRequest),
  match: (h: EngineApi, input: unknown) => match(h, input as MatchRequest),
} satisfies CommandHandlers
