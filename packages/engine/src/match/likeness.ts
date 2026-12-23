// The part of a person's face that the sliders cannot reach: looks at the character from where each picture
// was taken, sculpts it towards the pictures and looks again. A round that makes the real renders worse is
// never kept.
import {InvalidInput} from '@exhuman/contracts'
import {character, round} from '../commands/controls.ts'
import {packLikeness, likenessSize, unpackLikeness} from '../head/likeness.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {EditorState} from '../types/state.ts'
import type {FacePoint} from './body.ts'
import {
  CAMERA,
  cameraOf,
  cameraVariables,
  fitFace,
  pointOn,
  POINT_WEIGHTS,
  view,
  wayOut,
  type FaceModel,
  type Sight,
} from './face.ts'
import {FEATURES, faceLength, SKIN_POINTS, type Face} from './face-points.ts'
import {coveredPoints} from './colors.ts'
import {closeUp} from './portrait.ts'
import type {Person} from './references.ts'
import {curvePulls, ON_CURVES} from './curves.ts'
import {noseOff, noseRows, noseView, WINDOW, type NoseView} from './looks.ts'
import {meetRim, profileLook, profileOf, settleCamera, type Profile} from './profile.ts'
import {sculptStep, type HeadNow, type Look, type Loose, type Pull} from './sculpt.ts'
import {FRAME, findShifts, type Shift} from './dense.ts'
import {nearestTriangles, project} from './project.ts'
import type {Pixels} from './picture.ts'
import {ramp} from './planes.ts'
import {attach, canvasOf, HEAD_VERTICES, headTriangles, regionsOf, solved, type Shot} from './stage.ts'

/** A picture of the face. */
export interface Portrait {
  readonly name: string
  readonly face: Face
  /** Degrees around the head it was taken from, as far as known. */
  readonly azimuth: number
  readonly weight: number
  /** Points that hair covers in the picture. */
  readonly covered: ReadonlySet<number>
  readonly canvas: HTMLCanvasElement
}

interface Seen {
  readonly portrait: Portrait
  shot: Shot
  camera: number[]
  drawn: Face
  points: (FacePoint | null)[]
  /** The nose by its looks, where the picture is sharp enough. The finder's points then say nothing about it. */
  nose: NoseView | null
}

const likenessOf = (h: EngineApi) => {
  const {patches} = character(h).head.regions(),
    own = h.ctx.s.head.likeness
  return own
    ? unpackLikeness(own.data, patches).map(v => (v * own.strength) / 100)
    : new Float64Array(likenessSize(patches))
}

/** For each vertex of the head, how it moves in the solved body when its regions move by a centimetre. */
export function basisOf(h: EngineApi): Float32Array {
  const {patches} = character(h).head.regions()
  const now = likenessOf(h),
    base = Float32Array.from(solved(h, h.ctx.s).positions.subarray(0, 3 * HEAD_VERTICES)),
    out = new Float32Array(9 * HEAD_VERTICES),
    by = 1
  for (let k = 0; k < 3; k++) {
    const moved = Float64Array.from(now)
    let at = 0
    for (const {modes} of patches) {
      moved[at + k]! += by
      at += 7 + modes
    }
    const {positions} = solved(h, withLikeness(h.ctx.s, packLikeness(moved, patches)))
    for (let v = 0; v < HEAD_VERTICES; v++)
      for (let c = 0; c < 3; c++) out[9 * v + 3 * c + k] = (positions[3 * v + c]! - base[3 * v + c]!) / (0.1 * by)
  }
  h.ctx.draw()
  return out
}

const withLikeness = (s: EditorState, data: string): EditorState => ({
  ...s,
  solved: null,
  head: {...s.head, likeness: {version: 1, data, strength: 100, from: []}},
})

export const middleOf = (positions: ArrayLike<number>): [number, number, number] => {
  const mid = (axis: number) => (positions[3 * 2935 + axis]! + positions[3 * 16958 + axis]!) / 2
  return [0, mid(1), mid(2) - 0.06]
}

/** Degrees, share of the scale, and one over metres: how far a camera may move once the face is known. */
const SURE = {yaw: 6, pitch: 1, roll: 5, near: 0.1}

export interface Tune {
  readonly rounds?: number
  readonly loose?: Loose
  /** mm that a point of weight one may be off. */
  readonly sigma?: number
  /** How much an edge counts, and how much the finder's points still do beside the edges. */
  readonly edge?: number
  readonly trust?: number
  /** How much the nose counts that comes closest to the picture. */
  readonly nose?: number
  /** mm that nostrils and wings may be off. */
  readonly part?: number
  /** mm that the outline from the side may be off. */
  readonly side?: number
}

/** Mean distance in mm per feature, for each picture. */
export type Off = Readonly<Record<string, number>>

interface Judged {
  /** Points and edges together, and the points alone. */
  readonly cost: number
  readonly points: number
  readonly off: ReadonlyArray<Off>
  /** The outline from the side, when a picture shows it. */
  readonly profile: Off | null
  /** Points, edges and outline as one distance in mm. */
  readonly mean: number
}

export interface Sculpted {
  readonly before: Judged
  readonly after: Judged
  /** The numbers of the best round, or null when none was better than the start. */
  readonly data: string | null
  readonly seen: ReadonlyArray<Seen>
  readonly laid: ReadonlyArray<Laid | null>
  /** The side view as it was found, and where the cameras are told from. */
  readonly profile: Profile | null
  readonly center: HeadNow['center']
}

/**
 * Sculpts the character as it is shown towards the pictures, the first of which counts most. Leaves the best
 * round on the character.
 */
export async function sculptLikeness(
  h: EngineApi,
  portraits: ReadonlyArray<Portrait>,
  aside: ReadonlyArray<Aside> = [],
  tune: Tune = {},
  report: (text: string) => void = () => {},
): Promise<Sculpted | null> {
  const {rounds = 4, loose, nose: noseTrust = 0.03, side = 0.8} = tune
  const triangles = headTriangles(h)
  const positionsNow = () => Float32Array.from(solved(h, h.ctx.s).positions.subarray(0, 3 * HEAD_VERTICES))
  // The cameras are told from here, wherever the face goes.
  const center = middleOf(positionsNow())
  /** Looks at the character as each picture does, twice: the second time from the camera that the first one found. */
  const look = async (before: ReadonlyArray<Seen> | null): Promise<Seen[] | null> => {
    const out: Seen[] = [],
      positions = positionsNow(),
      still: FaceModel = {center, shape: () => positions}
    for (const [i, portrait] of portraits.entries()) {
      let camera = before?.[i]?.camera
      for (let pass = before ? 1 : 0; pass < 2; pass++) {
        const from = camera ? cameraOf(camera) : {azimuth: portrait.azimuth, elevation: 0, distance: 1.6}
        const {shot, face: drawn} = await closeUp(h, from)
        if (!drawn) return null
        const points = attach(shot, drawn, positions, triangles).map((p, k) => (portrait.covered.has(k) ? null : p))
        const sight: Sight = {...portrait, weight: 1, points}
        // Later the camera and the face are solved together: alone, the camera would make up for the face.
        camera = before ? camera! : fitFace(still, [], [sight], 0).cameras[0]!
        out[i] = {portrait, shot, camera, drawn, points, nose: null}
      }
      const {face} = portrait
      if (faceLength(face) >= SHARP && Math.abs(face.turn) < 12)
        out[i]!.nose = noseView(h, {...portrait, ...out[i]!, center, positions, triangles})
    }
    return out
  }
  /** The edges, for the pictures that are sharp enough. */
  const lay = (seen: ReadonlyArray<Seen>) => {
    const positions = positionsNow()
    return seen.map(s => (faceLength(s.portrait.face) >= SHARP ? layOver(s, positions, triangles, center) : null))
  }
  const judge = (seen: ReadonlyArray<Seen>, laid: ReadonlyArray<Laid | null>, profile: Profile | null): Judged => {
    const positions = positionsNow(),
      {cost, off} = pointsOff(seen, positions, center),
      outline = profile && profileOff(profile, positions, triangles, center, regions)
    // The edges count as much as the points: they see what the finder reads differently on a render.
    const edges = laid[0] ? EDGE_FEATURES.reduce((sum, name) => sum + (laid[0]!.off[name] ?? 0), 0) / 4 : 0
    report(
      `cost ${cost.toFixed(3)} edges ${edges.toFixed(3)}\n` +
        off.map((o, i) => `${seen[i]!.portrait.name} ${told(o)}`).join('\n') +
        laid.map(l => (l ? `\nedges ${told(l.off)}` : '')).join('') +
        (outline ? `\nprofile ${told(outline)}` : ''),
    )
    const parts = outline ? Object.values(outline) : []
    const fromSide = parts.reduce((sum, d) => sum + d, 0) / Math.max(1, parts.length)
    const whole = cost + edges + 0.5 * fromSide
    return {
      cost: whole,
      points: cost,
      off,
      profile: outline,
      mean: whole / (1 + (laid[0] ? 1 : 0) + (parts.length ? 0.5 : 0)),
    }
  }

  const {patches} = character(h).head.regions()
  let seen = await look(null)
  if (!seen) return null
  let laid = lay(seen)
  const regions = regionsOf(patches)
  let profile: Profile | null = null
  for (const {person, scale} of aside) profile ??= profileOf(person, positionsNow(), triangles, center, scale)
  const before = judge(seen, laid, profile)
  const from = likenessOf(h)
  let best = {after: before, data: null as string | null, seen, laid, profile, state: h.ctx.snapshot()}
  for (let round = 0; round < rounds; round++) {
    const now = likenessOf(h),
      positions = positionsNow()
    const head: HeadNow = {...character(h).head.regions(h.ctx.s.head), positions, basis: basisOf(h), center}
    const looks = seen.map((s, i) => lookOf(s, placeOf(s.camera, positions, center), laid[i] ?? null, tune))
    if (profile) looks.push(profileLook(profile, positions, triangles, center, side, v => regions[v] === 'neck'))
    const {nose, shot} = seen[0]!
    const rows = nose ? await noseRows(h, shot, nose, now, SPREADS[round] ?? 0.8, noseTrust) : []
    const step = sculptStep(head, looks, now, loose, [], rows)
    if (!step) break
    const data = packLikeness(step.likeness, patches)
    await h.edit(s => {
      s.head.likeness = {version: 1, data, strength: 100, from: []}
    })
    const next = await look(seen.map((s, i) => ({...s, camera: step.cameras[i]!})))
    if (!next) break
    seen = next
    laid = lay(next)
    if (profile) profile = settleCamera({...profile, camera: step.cameras.at(-1)!}, positionsNow(), triangles, center)
    const after = judge(seen, laid, profile),
      gain = best.after.cost - after.cost
    // Better edges do not make up for points that went astray.
    if (gain > 0 && after.points < before.points) best = {after, data, seen, laid, profile, state: h.ctx.snapshot()}
    // One round may overshoot and the next come back; two in a row do not.
    if (gain < 0.01 * before.cost && best.after !== after && round > 1) break
  }
  // A feature that is worse than before is not paid for by the others: its regions go back, half or all the way.
  for (const [feature, ids] of Object.entries(MOVED_BY))
    for (const share of [0.5, 0]) {
      const rose = riseOf(feature, before, best.after)
      if (!best.data || rose <= SMALL) break
      const numbers = unpackLikeness(best.data, patches)
      let at = 0
      for (const {id, modes} of patches) {
        const next = at + 7 + modes
        if (ids.some(name => id.startsWith(name)))
          for (let k = at; k < next; k++) numbers[k] = from[k]! + share * (numbers[k]! - from[k]!)
        at = next
      }
      const data = packLikeness(numbers, patches)
      await h.edit(s => {
        s.head.likeness = {version: 1, data, strength: 100, from: []}
      })
      const next = await look(best.seen)
      if (!next) break
      const nextLaid = lay(next),
        aside = best.profile && settleCamera(best.profile, positionsNow(), triangles, center),
        after = judge(next, nextLaid, aside)
      report(`${feature} rose ${rose.toFixed(2)}, at ${share} ${riseOf(feature, before, after).toFixed(2)}`)
      if (riseOf(feature, before, after) < rose - 0.02 && after.cost < Math.min(1.05 * best.after.cost, before.cost))
        best = {after, data, seen: next, laid: nextLaid, profile: aside, state: h.ctx.snapshot()}
    }
  await h.restore(best.state)
  return {before, center, ...best}
}

/** The regions of the head that make a feature. */
const MOVED_BY: Readonly<Record<string, readonly string[]>> = {
  nose: ['nose'],
  mouth: ['mouth'],
  eyes: ['eye_'],
  brows: ['forhead_'],
  jaw: ['jaw', 'chin'],
}
/** mm that a feature may be further off than before: less than what two looks at the same face differ by. */
const SMALL = 0.1
/** How much further off a feature is than before, in mm, from the front or from the side. */
const riseOf = (feature: string, before: Judged, after: Judged) => {
  const rise = (a: Off | null | undefined, b: Off | null | undefined, name: string) =>
    a?.[name] === undefined || b?.[name] === undefined ? 0 : b[name] - a[name]
  return Math.max(
    rise(before.off[0], after.off[0], feature),
    // A side view is small: an eighth of its pixel is a quarter of a millimetre.
    rise(before.profile, after.profile, feature === 'jaw' ? 'chin' : feature) - 0.15,
  )
}

const EDGE_FEATURES = ['eyes', 'nose', 'mouth', 'brows'] as const
const told = (off: Off) =>
  Object.entries(off)
    .map(([k, v]) => `${k} ${v.toFixed(2)}`)
    .join(' ')

/** How far the face is from its places in the pictures, where the mesh itself or the finder says so. */
function pointsOff(seen: ReadonlyArray<Seen>, positions: Float32Array, center: HeadNow['center']) {
  let sum = 0,
    total = 0
  const off = seen.map(({portrait: {face, weight, covered}, camera, points, nose}): Off => {
    const place = view(camera, center),
      out = wayOut(face),
      mm = mmOf(face)
    const found = new Map(curvePulls(face, placeOf(camera, positions, center), covered).map(c => [c.point, c.off * mm]))
    for (const [i, at] of points.entries()) {
      if (!at || ON_CURVES.has(i) || WINGS.has(i) || (nose && NOSE.has(i))) continue
      const [x, y] = place(...pointOn(positions, at)),
        [dx, dy] = [x - face.points[i]![0], y - face.points[i]![1]],
        way = out.get(i)
      found.set(i, (way ? Math.abs(way[0] * dx + way[1] * dy) : Math.hypot(dx, dy)) * mm)
    }
    const byLooks = nose?.shifts ? noseOff(nose.shifts) : null
    if (byLooks !== null) {
      // As much as the finder's points would count.
      const share = 8 * weight
      sum += share * byLooks ** 2
      total += share
    }
    return Object.fromEntries(
      Object.entries(FEATURES).flatMap(([feature, ids]) => {
        if (feature === 'nose' && nose) return byLooks === null ? [] : [[feature, byLooks]]
        const all = ids.flatMap(i => {
          const d = found.get(i)
          if (d === undefined) return []
          sum += weight * POINT_WEIGHTS[i]! * d * d
          total += weight * POINT_WEIGHTS[i]!
          return [d]
        })
        // One or two points that show do not tell about a feature.
        return all.length < 4 ? [] : [[feature, all.reduce((s, d) => s + d, 0) / all.length]]
      }),
    )
  })
  return {cost: Math.sqrt(sum / Math.max(1e-9, total)), off}
}

/** Smaller faces show too little to tell people apart. */
const LIKE_FACE = 130
const FRONT = 20
type FacePerson = Person & {readonly face: Face}

/** The portrait to go by, or null when no picture shows the face large enough and from the front. */
export const portraitOf = <P extends FacePerson>(people: ReadonlyArray<P>): P | null =>
  people
    .filter(p => Math.abs(p.face.turn) < FRONT && faceLength(p.face) >= LIKE_FACE)
    .sort((a, b) => faceLength(b.face) - faceLength(a.face))[0] ?? null

function portraitsFrom(people: ReadonlyArray<FacePerson>, main: FacePerson): Portrait[] {
  const size = faceLength(main.face)
  const others = people
    .filter(p => p !== main && Math.abs(p.face.turn) < 56 && faceLength(p.face) >= 50)
    // Another side says more than the same again.
    .sort((a, b) => +(turned(b.face) - turned(a.face)) || faceLength(b.face) - faceLength(a.face))
  return [main, ...others.slice(0, 3)].map(p => {
    const share = Math.min(1, faceLength(p.face) / size)
    return {
      name: p.from,
      face: p.face,
      canvas: p.canvas,
      azimuth: turned(p.face) * Math.sign(p.face.turn) * 38,
      weight: p === main ? 1 : turned(p.face) ? 0.35 : Math.max(0.1, 0.8 * share ** 1.5),
      covered: coveredPoints(p.pixels, p.face),
    }
  })
}
/** A person who may be seen from the side, and how many pixels a metre has there. */
export interface Aside {
  readonly person: Person
  readonly scale: number
}
export function asideFrom(people: ReadonlyArray<Person>): Aside[] {
  return people
    .filter(p => p.figure && !p.figure.cropped && p.said !== 'back' && !(p.face && Math.abs(p.face.turn) < 50))
    .map(person => {
      const {top, bottom} = person.figure!
      const same = people.find(p => p.canvas === person.canvas && p.face && !turned(p.face))
      return {person, scale: same ? faceLength(same.face!) / 0.112 : (bottom - top) / 1.7}
    })
}
/** How far the outline from the side is off, in mm, per part of the face. */
function profileOff(
  {rim, camera}: Profile,
  positions: Float32Array,
  triangles: Uint32Array,
  center: HeadNow['center'],
  regions: ReadonlyArray<string>,
): Off {
  const parts = new Map<string, number[]>()
  for (const {edge, off} of meetRim(rim, positions, triangles, camera, center, 8)) {
    const region = regions[edge.at.vertices[0]]!,
      part = PARTS_ASIDE[region]
    if (part) parts.set(part, [...(parts.get(part) ?? []), Math.abs((1000 / camera[3]!) * off)])
  }
  return Object.fromEntries(
    [...parts]
      .filter(([, all]) => all.length > 3)
      .map(([part, all]) => [part, all.reduce((s, d) => s + d, 0) / all.length]),
  )
}
const PARTS_ASIDE: Readonly<Record<string, string>> = {
  forehead: 'forehead',
  nose: 'nose',
  mouth: 'mouth',
  chin: 'chin',
  jaw: 'chin',
}

const turned = (face: Face) => (Math.abs(face.turn) >= FRONT ? 1 : 0)

/** How wide the irises are for the distance between the eyes. */
function irisWidth({points}: Face): number {
  const far = (a: number, b: number) => Math.hypot(points[a]![0] - points[b]![0], points[a]![1] - points[b]![1])
  return (far(469, 471) + far(474, 476)) / 2 / far(468, 473)
}

/** The iris size that looks like the portrait's, or null when it cannot be told. */
async function irisSize(h: EngineApi, portrait: Portrait, from: ReadonlyArray<number>): Promise<number | null> {
  const wanted = irisWidth(portrait.face),
    tried: [size: number, width: number][] = []
  for (const size of [20, 50, 80]) {
    await h.edit(
      s => {
        s.look.eyeIris = size
      },
      {scene: true},
    )
    const {face} = await closeUp(h, cameraOf(from))
    if (!face) return null
    tried.push([size, irisWidth(face)])
  }
  for (const [i, [size, width]] of tried.slice(1).entries()) {
    const [less, narrow] = tried[i]!
    if (width <= narrow) return null
    if (wanted < width || i === tried.length - 2) {
      const at = less + ((wanted - narrow) / (width - narrow)) * (size - less)
      return Math.round(Math.max(10, Math.min(90, at)))
    }
  }
  return null
}

export interface LikenessNote {
  readonly from: string[]
  readonly strength: number
  /** mm per feature before and after, for each picture. */
  readonly off: Record<string, Record<string, [number, number]>>
}

/** Shows the face without what hides it or draws lines on it that are not its shape. */
function barely(s: EditorState) {
  s.look.hair = 'none'
  s.look.light = 'even'
  s.look.skinFreckles = 0
  s.look.skinVariation = Math.min(30, Number(s.look.skinVariation ?? 30))
  delete s.look.photoSkin
  for (const item of s.wardrobe?.items ?? [])
    if (item.type === 'glasses' || item.type === 'beanie') item.visible = false
}

const viewName = ({turn}: Face) => (Math.abs(turn) >= FRONT ? 'three-quarter' : 'front')

/** One picture of the face, and how far the character is off in it. */
export interface SeenFace {
  readonly name: string
  readonly person: Person
  /** As `view` takes it. */
  readonly camera: ReadonlyArray<number>
  readonly off: Off
}

/** How far the character's face is from the people in the pictures, or null when they show no face to compare. */
export async function seeLikeness(h: EngineApi, everybody: ReadonlyArray<Person>) {
  const people = everybody.filter((p): p is FacePerson => p.face !== null)
  const main =
    portraitOf(people) ??
    people
      .filter(p => Math.abs(p.face.turn) < 56 && faceLength(p.face) >= 50)
      .sort((a, b) => faceLength(b.face) - faceLength(a.face))[0]
  if (!main) return null
  const portraits = portraitsFrom(people, main),
    aside = asideFrom(everybody),
    start = h.ctx.snapshot()
  let found: Sculpted | null
  try {
    await h.edit(barely, {scene: true})
    found = await sculptLikeness(h, portraits, aside, {rounds: 0})
  } finally {
    await h.restore(start)
  }
  if (!found)
    throw new InvalidInput({
      reason: "The character's own face cannot be seen, so it cannot be compared.",
      hint: 'Look at it: exh render face. An unusual pose or something before the face hides it.',
    })
  const {before, seen, profile, center} = found
  const faces: SeenFace[] = [],
    names = new Set<string>()
  const add = (from: string, side: string, face: Omit<SeenFace, 'name'>) => {
    let name = `${from} ${side}`
    for (let n = 2; names.has(name); n++) name = `${from} ${side} ${n}`
    names.add(name)
    faces.push({name, ...face})
  }
  for (const [i, {portrait, camera}] of seen.entries()) {
    const person = people.find(p => p.face === portrait.face)!
    add(portrait.name, viewName(portrait.face), {person, camera, off: before.off[i]!})
  }
  const side = profile && aside.find(({person}) => person === profile.person)
  if (side && before.profile)
    add(profile.name, 'side', {person: side.person, camera: profile.camera, off: before.profile})
  return {faces, mean: before.mean, center}
}

/** Sculpts the face after the people in the pictures. Null, and nothing changed, when that does not help. */
export async function takeLikeness(
  h: EngineApi,
  everybody: ReadonlyArray<Person>,
  {rounds, strength = 100}: {readonly rounds: number; readonly strength?: number | undefined},
): Promise<LikenessNote | null> {
  const people = everybody.filter((p): p is FacePerson => p.face !== null)
  const main = portraitOf(people)
  if (!main) return null
  const portraits = portraitsFrom(people, main),
    start = h.ctx.snapshot()
  await h.edit(barely, {scene: true})
  const aside = asideFrom(everybody)
  const found = await sculptLikeness(h, portraits, aside, {rounds: rounds + 2})
  // A size that was set stays.
  const iris =
    found?.data && start.look.eyeSource !== 'creator' && start.look.eyeIris === 50
      ? await irisSize(h, portraits[0]!, found.seen[0]!.camera)
      : null
  await h.restore(start)
  if (!found?.data || found.after.cost > 0.98 * found.before.cost) return null
  const {data, before, after} = found
  const used = everybody.filter(
    p => portraits.some(q => q.canvas === p.canvas) || (after.profile && aside.some(q => q.person === p)),
  )
  const from = [...new Map(used.flatMap(({source}) => (source ? [[source.sha256, source]] : []))).values()]
  await h.edit(
    s => {
      s.head.likeness = {version: 1, data, strength, from}
      if (iris !== null) s.look.eyeIris = iris
    },
    {scene: true},
  )
  const off: LikenessNote['off'] = {}
  for (const [i, {azimuth}] of portraits.entries()) {
    const view = azimuth ? 'three-quarter' : i ? 'front again' : 'front'
    if (off[view]) continue
    off[view] = Object.fromEntries(
      Object.entries(after.off[i]!).map(([k, v]) => [k, [round(before.off[i]![k] ?? v, 2), round(v, 2)]]),
    )
  }
  if (after.profile && before.profile)
    off.side = Object.fromEntries(
      Object.entries(after.profile).map(([k, v]) => [k, [round(before.profile![k] ?? v, 2), round(v, 2)]]),
    )
  return {from: from.map(f => f.picture), strength, off}
}

/** Millimetres per pixel of a picture, from the usual length between brows and chin. */
const mmOf = (face: Face) => 112 / faceLength(face)

type Place = (vertex: number) => [number, number]
const placeOf = (camera: ReadonlyArray<number>, positions: ArrayLike<number>, center: HeadNow['center']): Place => {
  const place = view(camera, center)
  return v => place(positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!)
}

function lookOf(
  {portrait: {face, weight, name, azimuth, covered}, camera, points, nose}: Seen,
  place: Place,
  laid: Laid | null,
  {sigma = 0.5, edge = 0.7, trust: rest = 0.15, part = 0.15}: Tune,
): Look {
  const out = wayOut(face),
    mm = mmOf(face),
    variables = cameraVariables({name, face, azimuth, weight, points})
  const pulls: Pull[] = []
  for (let i = 0; i < SKIN_POINTS; i++) {
    const at = points[i]
    if (!at || WINGS.has(i) || ON_CURVES.has(i) || (nose && NOSE.has(i))) continue
    const way = out.get(i),
      // Edges are truer than points, but only the points know the outline.
      trust = laid && !way ? rest : 1,
      w = (mm / sigma) * Math.sqrt((trust * (NOSE.has(i) ? 0.3 : 1) * weight * POINT_WEIGHTS[i]!) / 2)
    pulls.push({
      at,
      to: face.points[i]!,
      along: way
        ? [
            [way[0], way[1], w],
            [-way[1], way[0], 0.2 * w],
          ]
        : [
            [1, 0, w],
            [0, 1, w],
          ],
    })
  }
  for (const {point, at, to, across} of curvePulls(face, place, covered)) {
    const w = (mm / sigma) * Math.sqrt((weight * POINT_WEIGHTS[point]!) / 2)
    pulls.push({
      at,
      to,
      along: across
        ? [
            [...across, w],
            [-across[1], across[0], 0.1 * w],
          ]
        : [
            [1, 0, w],
            [0, 1, w],
          ],
    })
  }
  if (!nose && Math.abs(face.turn) < 12)
    for (const [i, vertex] of WIDEST)
      if (points[i])
        pulls.push({
          at: {vertices: [vertex, vertex, vertex], weights: [1, 0, 0]},
          to: face.points[i]!,
          along: [[1, 0, 2.5 * mm * Math.sqrt(weight)]],
        })
  for (const {vertices, by, upright} of nose?.shifts ?? []) {
    const some = vertices.filter((_, i) => i % 4 === 0),
      w = (mm / part) * Math.sqrt(weight / some.length)
    for (const v of some) {
      const [x, y] = place(v)
      pulls.push({
        at: {vertices: [v, v, v], weights: [1, 0, 0]},
        to: [x + by[0] * nose!.toPicture, y + by[1] * nose!.toPicture],
        along: upright
          ? [
              [1, 0, w],
              [0, 1, w],
            ]
          : [[1, 0, w]],
      })
    }
  }
  // Neighbouring places see mostly the same pixels.
  for (const {at, to, along} of laid?.shifts ?? []) {
    // There the whole nose is compared, which knows better than its edges one by one.
    if (nose && onNose(nose, at)) continue
    pulls.push({
      at,
      to,
      along: along.map(([x, y, sure]) => [x, y, edge * sure * ramp(0.2, 0.8, sure) * mm * Math.sqrt(weight)] as const),
    })
  }
  return {
    camera,
    usual: [camera[0]!, 0, ...camera.slice(2, 6), 0.55],
    step: variables.map(v => v.step),
    spread: [SURE.yaw, SURE.pitch, SURE.roll, ...variables.slice(3, 6).map(v => v.spread), SURE.near].slice(0, CAMERA),
    pulls,
  }
}

/** The finder reads a third of how wide or tilted a nose is, and half of how high it sits. */
const NOSE: ReadonlySet<number> = new Set([...FEATURES.nose, 3, 5, 51, 195, 197, 281, 248])
/** mm by which the looks of a nose are smoothed, round by round. */
const SPREADS = [1.8, 1.2, 0.8]

const onNose = ({nose, place}: NoseView, at: FacePoint) => {
  const [x, y] = place(at.vertices[0]).map(Math.round) as [number, number]
  return x >= 0 && y >= 0 && x < WINDOW.size && y < WINDOW.size && nose[y * WINDOW.size + x]! > 0.4
}
const JAW: ReadonlySet<number> = new Set(FEATURES.jaw)
/**
 * Around the wings of the nose the finder sees other places on a render than on a photo. Edges know better, and
 * the widest places of the wings are always the same vertices.
 */
const WINGS: ReadonlySet<number> = new Set([
  48, 49, 64, 98, 102, 115, 129, 131, 134, 203, 206, 209, 219, 220, 235, 240, 278, 279, 294, 327, 331, 344, 358, 360,
  363, 423, 426, 429, 439, 440, 455, 460,
])
const WIDEST = [
  [64, 17468],
  [294, 11424],
] as const

/** Smaller faces have no edges worth following, in pixels between brows and chin. */
const SHARP = 160

export type Similarity = readonly [a: number, b: number, x: number, y: number]
export const through = ([a, b, x, y]: Similarity, [u, v]: readonly [number, number]): [number, number] => [
  a * u - b * v + x,
  b * u + a * v + y,
]

/** The size, turn and place that lay the first points over the second. */
export function similarity(
  from: ReadonlyArray<readonly [number, number]>,
  to: ReadonlyArray<readonly [number, number]>,
): Similarity {
  const n = from.length,
    mean = (list: ReadonlyArray<readonly [number, number]>, c: 0 | 1) => list.reduce((s, p) => s + p[c], 0) / n
  const [fx, fy, tx, ty] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)]
  let re = 0,
    im = 0,
    size = 0
  for (const [i, p] of from.entries()) {
    const [u, v] = [p[0] - fx, p[1] - fy],
      [s, t] = [to[i]![0] - tx, to[i]![1] - ty]
    re += u * s + v * t
    im += u * t - v * s
    size += u * u + v * v
  }
  const [a, b] = [re / size, im / size]
  return [a, b, tx - a * fx + b * fy, ty - b * fx - a * fy]
}

const inFrame = (canvas: HTMLCanvasElement, [a, b, x, y]: Similarity): Pixels => {
  const {canvas: out, g} = canvasOf(FRAME.size, FRAME.size)
  g.fillStyle = '#808080'
  g.fillRect(0, 0, out.width, out.height)
  // Smoothed in halves: a browser skips pixels when it shrinks a picture a lot at once.
  g.setTransform(a, b, -b, a, x, y)
  g.drawImage(canvas, 0, 0)
  g.setTransform(1, 0, 0, 1, 0, 0)
  return g.getImageData(0, 0, out.width, out.height)
}

export interface Laid {
  readonly shifts: ReadonlyArray<Shift & {readonly at: FacePoint; readonly to: readonly [number, number]}>
  /** Mean shift in mm of the places near each feature, those that are sure count more. */
  readonly off: Readonly<Record<string, number>>
  readonly pictures: {readonly own: Pixels; readonly wanted: Pixels}
}

/** Where the edges of the portrait lie against those of the character. */
export function layOver(
  {portrait: {face, canvas, covered}, shot, camera, points}: Seen,
  positions: Float32Array,
  triangles: Uint32Array,
  center: readonly [number, number, number],
): Laid {
  const mm = mmOf(face),
    {scale, size} = FRAME,
    k = scale * mm
  const [top, chin] = [face.points[168]!, face.points[152]!],
    middle = [(top[0] + chin[0]) / 2, (top[1] + chin[1]) / 2 - 0.05 * faceLength(face)] as const
  const wantedTo: Similarity = [k, 0, size / 2 - k * middle[0], size / 2 - k * middle[1]]
  const place = view(camera, center),
    drawn = project(positions, shot.orbit, shot.placement, undefined, HEAD_VERTICES)
  const seenAt = points.flatMap(p => (p ? [p] : []))
  const ownTo = similarity(
    seenAt.map(p => pointOn(drawn, p)).map(([x, y]) => [x, y] as const),
    seenAt.map(p => through(wantedTo, place(...pointOn(positions, p)))),
  )
  const onFrame = new Float32Array(3 * HEAD_VERTICES)
  for (let v = 0; v < HEAD_VERTICES; v++) {
    const [x, y] = through(ownTo, [drawn[3 * v]!, drawn[3 * v + 1]!])
    onFrame.set([x, y, drawn[3 * v + 2]!], 3 * v)
  }
  const ids = nearestTriangles(onFrame, triangles, size, size)
  const known = Uint8Array.from(ids, id => (id >= 0 ? 1 : 0)),
    clear = new Uint8Array(size * size),
    marks = face.points.slice(0, SKIN_POINTS).map(p => through(wantedTo, p)),
    cell = 4
  for (let y = 0; y < size; y += cell)
    for (let x = 0; x < size; x += cell) {
      let near = 0,
        least = Infinity
      for (const [i, [px, py]] of marks.entries()) {
        const d = (px - x) ** 2 + (py - y) ** 2
        if (d < least) {
          least = d
          near = i
        }
      }
      // The outline of the jaw is known from the finder's points; past it another surface follows.
      if (covered.has(near) || JAW.has(near) || least > (9 * scale) ** 2) continue
      for (let j = y; j < Math.min(size, y + cell); j++)
        clear.fill(1, j * size + x, j * size + Math.min(size, x + cell))
    }
  const own = inFrame(shot.canvas, ownTo),
    wanted = inFrame(canvas, wantedTo)
  const facing = Math.abs(camera[0]!) < 6,
    noseX = through(wantedTo, face.points[4]!)[0]
  const shifts = findShifts(own, wanted, known, clear, facing ? noseX : undefined).flatMap(shift => {
    const id = ids[shift.y * size + shift.x]!
    if (id < 0) return []
    const vertices = [triangles[3 * id]!, triangles[3 * id + 1]!, triangles[3 * id + 2]!] as const
    const [a, b, c] = vertices.map(v => [onFrame[3 * v]!, onFrame[3 * v + 1]!] as const) as [
      readonly [number, number],
      readonly [number, number],
      readonly [number, number],
    ]
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (Math.abs(area) < 1e-6) return []
    const v = ((shift.x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (shift.y - a[1])) / area,
      w = ((b[0] - a[0]) * (shift.y - a[1]) - (shift.x - a[0]) * (b[1] - a[1])) / area
    const to = [(shift.x + shift.dx - wantedTo[2]) / k, (shift.y + shift.dy - wantedTo[3]) / k] as const
    return [{...shift, at: {vertices, weights: [1 - v - w, v, w] as const}, to}]
  })
  const off = Object.fromEntries(
    Object.entries(FEATURES).map(([feature, ids]) => {
      let sum = 0,
        total = 0
      for (const {x, y, dx, dy, along} of shifts) {
        if (!ids.some(i => !covered.has(i) && Math.hypot(marks[i]![0] - x, marks[i]![1] - y) < 4 * scale)) continue
        for (const [ux, uy, how] of along) {
          const sure = how * ramp(0.2, 0.8, how)
          sum += sure * Math.abs(dx * ux + dy * uy)
          total += sure
        }
      }
      return [feature, sum / Math.max(1e-9, total) / scale]
    }),
  )
  return {shifts, off, pictures: {own, wanted}}
}
