// The checks of `exh qa` that measure what is drawn. The limits were set on the built-in characters and
// outfits: each lies above what looks clean in close renders, and below what looks wrong.
import {hides} from '../clothing/tuck.ts'
import type {QaCode, QaFinding, QaSeverity} from '@exhuman/contracts'
import {
  at,
  boxOf,
  overlapping,
  patches,
  pointsInside,
  pointsOver,
  treeOf,
  vertexAreas,
  visible,
  type Crossing,
  type Shaded,
  type Surface,
  type Vec3,
} from './mesh.ts'
import {regionName, type Region} from './regions.ts'
import {inParts, type Drawn, type Skin, type Worn} from './scene.ts'

export interface Found extends QaFinding {
  /** Where the camera of a close look belongs, for the tests and for tuning. */
  readonly at?: Vec3
  /** Orders the findings of one severity. */
  readonly weight: number
}
type Check = (drawn: Drawn) => Found[]

export const mm = (metres: number): number => Math.round(metres * 1e4) / 10
export const cm2 = (area: number): number => Math.round(area * 1e5) / 10

const severe = (yes: boolean): QaSeverity => (yes ? 'error' : 'warning')

const found = (
  code: QaCode,
  severity: QaSeverity,
  message: string,
  where: string,
  got: string,
  fix: string,
  weight: number,
  position?: Vec3,
): Found => ({code, severity, message, where, got, fix, weight, ...(position && {at: position})})

const patchText = (area: number, depth: number) => `${cm2(area)} cm2, ${mm(depth)} mm deep`

const isHat = ({type}: Worn): boolean => type === 'beanie'

/** Cloth that lies on the body. Jewelry, glasses and clips only touch it. */
const cloth = ({worn}: Drawn): Worn[] => worn.filter(({jewelry}) => !jewelry)

/** Bent this far, a pose is the likely cause. */
const STANDING = ['a', 't', 'study', 'relaxed', 'asianFitted', 'asianReference']
export const bent = ({pose}: Drawn): boolean => !STANDING.includes(pose.name) && pose.amount > 50

/** Up to here more room helps. A garment that still fails then does not suit the body. */
const ROOMY = 30
/** The narrowest an ease can be. */
const TIGHT = -50

const wider = ({ref, slot, ease}: Worn, depth: number): string | null =>
  // The ease of a shoe widens its shaft, not its toe.
  slot !== 'feet' && ease !== undefined && ease < ROOMY
    ? `exh clothing.fit ${ref} ease=${Math.min(50, Math.round(ease + 10 + depth * 5000))}`
    : null

const narrower = ({ref, ease}: Worn): string | null =>
  ease !== undefined && ease > TIGHT ? `exh clothing.fit ${ref} ease=${Math.max(TIGHT, Math.round(ease - 25))}` : null

const straighter = (drawn: Drawn): string | null => (bent(drawn) ? 'exh pose.set --amount 50' : null)

const roomier = (drawn: Drawn, garment: Worn, depth: number): string =>
  wider(garment, depth) ?? straighter(drawn) ?? `exh clothing.remove ${garment.ref}`

/** Tights follow the foot wherever it goes, so there only the pose or the shoe can give way. */
const apart = (drawn: Drawn, under: Worn, over: Worn, depth: number): string =>
  wider(over, depth) ?? narrower(under) ?? straighter(drawn) ?? `exh clothing.remove ${over.ref}`

interface Spot {
  readonly region: string
  readonly area: number
  readonly depth: number
  readonly at: Vec3
}

/** One finding for all the regions where the same thing is wrong: one call repairs them together. */
function together(spots: readonly Spot[]): (Omit<Spot, 'region'> & {readonly where: string}) | null {
  const [first] = spots
  if (!first) return null
  return {
    where: spots.map(({region}) => region).join(', '),
    area: spots.reduce((sum, {area}) => sum + area, 0),
    depth: Math.max(...spots.map(({depth}) => depth)),
    at: first.at,
  }
}

/** Only these have sleeves. Anything else that an arm touches is beside it. */
const SLEEVED = ['top', 'base', 'coat']
const SLEEVED_DRESSES = ['flareDress']
const hasSleeves = ({slot, type}: Worn): boolean => SLEEVED.includes(slot ?? '') || SLEEVED_DRESSES.includes(type)

const SKIN = {reach: 0.012, least: 0.0005, area: 0.3e-4}

/** Skin that shows through the garment over it. */
export const skinThroughGarment: Check = drawn => {
  const {skin, worn} = drawn,
    solid = [skin.surface, ...worn.map(({surface}) => surface)]
  // Where an arm lies on the body, cloth and skin of both cross without anyone seeing it.
  const seen = (crossings: Crossing[]) =>
    crossings.filter(({vertex}) => visible(at(skin.surface.positions, vertex), at(skin.normals, vertex), solid))
  // A hand only ever touches cloth, or is inside it, which is another finding. Hats sit on hair.
  const body = ['neck', 'chest', 'waist', 'hips', 'thigh', 'calf', 'foot'] as const,
    withArms = inParts(skin, [...body, 'upper arm', 'forearm']),
    withoutArms = inParts(skin, body)
  return cloth(drawn)
    .filter(garment => !isHat(garment))
    .flatMap(garment => {
      const crossings = seen(
        pointsOver(skin, garment.surface, {...SKIN, pick: hasSleeves(garment) ? withArms : withoutArms}),
      )
      const spot = together(
        patches(crossings, skin.areas, v => skin.region[v]!)
          .filter(({area}) => area >= SKIN.area)
          .map(({region, area, depth, vertex}) => ({
            region: regionName(skin.regions[region]!),
            area,
            depth,
            at: at(skin.surface.positions, vertex),
          })),
      )
      if (!spot) return []
      const {where, area, depth} = spot
      return found(
        'skin-through-garment',
        severe(area >= 4e-4 || (depth >= 0.005 && area >= 1e-4)),
        `Skin shows through ${garment.name}`,
        where,
        patchText(area, depth),
        roomier(drawn, garment, depth),
        area,
        spot.at,
      )
    })
}

const LAYERS = {reach: 0.012, least: 0.002, area: 1.5e-4, points: 5000}

/** Belts run through loops and necklaces lie over or under a collar: both sides are right for them. */
const threaded = ['belt', 'collar', 'neck', 'hat', 'eyes']

interface Side {
  readonly vertex: number
  readonly out: number
}

/**
 * On which side of another garment each point lies, by region of the body. Inside and outside are the body's,
 * because the lining of a garment faces the other way than its shell.
 */
function sidesOf({surface}: Worn, other: Worn, step: number, skin: Skin): Map<number, Side[]> {
  const {positions: p} = surface,
    body = treeOf(skin.surface),
    cover = treeOf(other.surface),
    {min, max} = boxOf(other.surface.positions),
    r = LAYERS.reach,
    regions = new Map<number, Side[]>()
  for (let v = 0; 3 * v < p.length; v += step) {
    const [x, y, z] = at(p, v)
    if (x < min[0] - r || x > max[0] + r || y < min[1] - r || y > max[1] + r || z < min[2] - r || z > max[2] + r)
      continue
    if (!cover.closest(x, y, z, r)) continue
    const {dx, dy, dz} = cover
    if (!body.closest(x, y, z, 0.08)) continue
    const out = dx * body.nx + dy * body.ny + dz * body.nz
    if (Math.abs(out) < 0.8 * Math.hypot(dx, dy, dz)) continue
    const region = skin.region[skin.surface.indices[body.face]!]!
    let sides = regions.get(region)
    if (!sides) regions.set(region, (sides = []))
    sides.push({vertex: v, out})
  }
  return regions
}

/** The points of a garment that come out through another one, with their region of the body. */
interface Poking {
  readonly crossings: Crossing[]
  readonly regionOf: Map<number, number>
}

/**
 * An inner garment that comes out through an outer one. The outfit says which one is the outer one, but the
 * meshes have the last word in each region: a sweater can be tucked in at the front only.
 */
export const garmentThroughGarment: Check = drawn => {
  const {skin} = drawn,
    list = cloth(drawn)
      .filter(({slot}) => !threaded.includes(slot ?? ''))
      .map(garment => ({garment, box: boxOf(garment.surface.positions)})),
    solid = [skin.surface, ...drawn.worn.map(({surface}) => surface)]
  const stepOf = ({surface}: Worn) => Math.max(1, Math.floor(surface.positions.length / 3 / LAYERS.points))
  /** An arm next to a skirt is beside it, not under it. */
  const beside = (region: number, ...pair: Worn[]) =>
    /arm|hand/.test(skin.regions[region]!.part) && !pair.every(hasSleeves)

  function poking(under: Worn, sides: Map<number, Side[]>, regions: (region: number) => boolean): Poking {
    const crossings: Crossing[] = [],
      regionOf = new Map<number, number>()
    for (const [region, points] of sides) {
      if (!regions(region)) continue
      for (const {vertex, out} of points) {
        if (out < LAYERS.least) continue
        if (!visible(at(under.surface.positions, vertex), at(under.normals, vertex), solid)) continue
        crossings.push({vertex, depth: out, face: 0})
        regionOf.set(vertex, region)
      }
    }
    return {crossings, regionOf}
  }

  function report(under: Worn, over: Worn, {crossings, regionOf}: Poking): Found[] {
    if (!crossings.length) return []
    const spot = together(
      patches(crossings, vertexAreas(under.surface), v => regionOf.get(v)!)
        .map(patch => ({...patch, area: patch.area * stepOf(under)}))
        .filter(({area}) => area >= LAYERS.area)
        .map(({region, area, depth, vertex}) => ({
          region: regionName(skin.regions[region]!),
          area,
          depth,
          at: at(under.surface.positions, vertex),
        })),
    )
    if (!spot) return []
    const {where, area, depth} = spot
    return [
      found(
        'garment-through-garment',
        severe(area >= 6e-4 && depth >= 0.004),
        `${under.name} comes through ${over.name}`,
        where,
        patchText(area, depth),
        apart(drawn, under, over, depth),
        area,
        spot.at,
      ),
    ]
  }

  return list.flatMap(({garment: over, box}, i) =>
    list.slice(i + 1).flatMap(({garment: under, box: underBox}) => {
      if (!overlapping(box, underBox)) return []
      const sides = sidesOf(under, over, stepOf(under), skin)
      const outside = (region: number) => {
        const points = sides.get(region) ?? []
        return points.filter(({out}) => out > 0).length / Math.max(1, points.length)
      }
      const direct = poking(under, sides, region => !beside(region, over, under) && outside(region) <= 0.6),
        // A jacket or an open shirt lies over the top in it by its cut. What the opening shows stands out past
        // the front edges, which is no sign that the two are the other way round.
        swapped = hides(over.type, under.type)
          ? []
          : [...sides.keys()].filter(region => !beside(region, over, under) && outside(region) > 0.8)
      return [
        ...report(under, over, direct),
        ...(swapped.length
          ? report(
              over,
              under,
              poking(over, sidesOf(over, under, stepOf(over), skin), region => swapped.includes(region)),
            )
          : []),
      ]
    }),
  )
}

const FLOATING = {all: 0.02, edge: 0.02, points: 1500}

const quantile = (values: number[], share: number): number =>
  values.sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(share * values.length))] ?? Infinity

/** A garment that nothing holds: it touches the body nowhere, or not at the edge that carries it. */
export const garmentFloating: Check = drawn =>
  cloth(drawn)
    .filter(garment => !isHat(garment))
    .flatMap(garment => {
      const {positions: p} = garment.surface,
        tree = treeOf(drawn.skin.surface),
        box = boxOf(p),
        top = box.max[1] - 0.12 * (box.max[1] - box.min[1]),
        step = Math.max(1, Math.floor(p.length / 3 / FLOATING.points))
      const gaps: number[] = [],
        edge: number[] = []
      for (let v = 0; 3 * v < p.length; v += step) {
        const [x, y, z] = at(p, v)
        const gap = tree.closest(x, y, z, 0.3) ? Math.hypot(tree.dx, tree.dy, tree.dz) : 0.3
        gaps.push(gap)
        if (y >= top) edge.push(gap)
      }
      const hangs = ['top', 'base', 'bottom', 'dress'].includes(garment.slot ?? ''),
        near = quantile(gaps, 0.05),
        held = hangs ? quantile(edge, 0.1) : 0
      if (near <= FLOATING.all && held <= FLOATING.edge) return []
      const gap = Math.max(near, held)
      return found(
        'garment-floating',
        severe(gap >= 0.035),
        near > FLOATING.all
          ? `${garment.name} touches the body nowhere`
          : `The top edge of ${garment.name} stands off the body`,
        near > FLOATING.all ? 'whole garment' : 'top edge',
        `${mm(gap)} mm off the skin`,
        garment.ease !== undefined
          ? `exh clothing.fit ${garment.ref} ease=${Math.max(-50, Math.round(garment.ease - gap * 1000))}`
          : `exh clothing.remove ${garment.ref}`,
        gap,
      )
    })

const FLOOR = 0.004

/** The lowest point of the skin and the shoes against the floor. */
export const feetOnFloor: Check = ({skin, worn, floor}) => {
  let lowest = Infinity
  for (const {surface} of [skin, ...worn.filter(({jewelry}) => !jewelry)])
    lowest = Math.min(lowest, boxOf(surface.positions).min[1])
  const gap = lowest - floor
  if (Math.abs(gap) <= FLOOR) return []
  return [
    found(
      gap > 0 ? 'feet-above-floor' : 'feet-below-floor',
      'error',
      gap > 0 ? 'The character floats above the floor' : 'The character sinks into the floor',
      'feet',
      `${mm(Math.abs(gap))} mm ${gap > 0 ? 'above' : 'below'} the floor`,
      'exh pose.clear',
      Math.abs(gap),
    ),
  ]
}

const HAND = {reach: 0.06, least: 0.003, area: 0.8e-4, cloth: 0.005, clothArea: 1.5e-4}
/** A cuff reaches this far over the hand. */
const CUFF = 0.05
const near = (a: Vec3, b: Vec3, reach: number): boolean => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < reach
const armOf = ({side}: Region): string => (side === 'right' ? 'r' : 'l')

/** Swings the arm out until the hand is clear. y- moves an arm away from the middle, on both sides. */
function armOut({pose}: Drawn, region: Region, depth: number): string {
  const joint = `upperarm_${armOf(region)}`,
    turned = pose.angles[joint],
    [x = 0, y = 0, z = 0] = Array.isArray(turned) ? turned : [],
    swing = 4 + (180 * depth) / Math.PI / 0.5
  return `exh pose.joint ${joint} --rotation ${[x, y - swing, z].map(Math.round).join(',')}`
}

/** Hands and forearms inside the body, or under clothes other than their own sleeve. */
export const handsInside: Check = drawn => {
  const {skin, core} = drawn,
    arms = inParts(skin, ['hand', 'forearm']),
    hands = (vertex: number) =>
      inParts(skin, ['hand'])(vertex) &&
      !drawn.wrists.some(wrist => near(wrist, at(skin.surface.positions, vertex), CUFF))
  const byRegion = (crossings: Crossing[], least: number) =>
    patches(crossings, skin.areas, v => skin.region[v]!).filter(({area}) => area >= least)
  const inBody = byRegion(pointsInside(skin.surface.positions, core, {...HAND, pick: arms}), HAND.area).map(
    ({region, area, depth, vertex}) => {
      const arm = skin.regions[region]!
      return found(
        'hand-in-body',
        severe(depth >= 0.008),
        `The ${regionName(arm)} goes into the body`,
        regionName(arm),
        patchText(area, depth),
        armOut(drawn, arm, depth),
        area,
        at(skin.surface.positions, vertex),
      )
    },
  )
  const taken = new Set(inBody.map(({where}) => where))
  const inCloth = cloth(drawn).flatMap(garment =>
    byRegion(underCloth(skin, core, garment, hands), HAND.clothArea).flatMap(({region, area, depth, vertex}) => {
      const hand = skin.regions[region]!
      if (taken.has(regionName(hand))) return []
      return found(
        'hand-in-garment',
        severe(depth >= 0.012 && area >= 6e-4),
        `The ${regionName(hand)} goes into ${garment.name}`,
        regionName(hand),
        patchText(area, depth),
        armOut(drawn, hand, depth),
        area,
        at(skin.surface.positions, vertex),
      )
    }),
  )
  return [...inBody, ...inCloth]
}

/** The points of a hand between a garment and the body under it. */
function underCloth(skin: Skin, core: Surface, garment: Worn, hands: (vertex: number) => boolean): Crossing[] {
  const {positions: p} = skin.surface,
    cover = treeOf(garment.surface),
    body = treeOf(core),
    box = boxOf(garment.surface.positions),
    found: Crossing[] = []
  for (let v = 0; 3 * v < p.length; v++) {
    if (!hands(v)) continue
    const [x, y, z] = at(p, v)
    if (x < box.min[0] || x > box.max[0] || y < box.min[1] || y > box.max[1] || z < box.min[2] || z > box.max[2])
      continue
    if (!cover.closest(x, y, z, 0.03)) continue
    const {dx, dy, dz, face} = cover,
      depth = Math.hypot(dx, dy, dz)
    if (depth < HAND.cloth || !body.closest(x, y, z, 0.12)) continue
    const {nx, ny, nz} = body
    // The cloth has to be on the far side of the hand, seen from the body.
    if (-(dx * nx + dy * ny + dz * nz) < 0.8 * depth) continue
    // Cloth on both sides of the hand is its own sleeve.
    const far = Math.hypot(body.dx, body.dy, body.dz)
    if (
      cover.sweep(x, y, z, -far * nx, -far * ny, -far * nz, 0) < 1 ||
      cover.sweep(x - far * nx, y - far * ny, z - far * nz, far * nx, far * ny, far * nz, 0) < 1
    )
      continue
    found.push({vertex: v, depth, face})
  }
  return found
}

const HAIR = {reach: 0.05, least: 0.003, share: 0.06}

/** Strands that run through the head or the shoulders. Roots sit in the scalp: they do not count. */
export const hairInHead: Check = ({hair, core}) => {
  if (!hair) return []
  const {positions, points} = hair,
    strands = positions.length / 3 / points,
    inside = new Set<number>()
  let depth = 0
  for (const crossing of pointsInside(positions, core, {...HAIR, pick: v => v % points > 3 && v % 2 === 0})) {
    inside.add(Math.floor(crossing.vertex / points))
    depth = Math.max(depth, crossing.depth)
  }
  const share = inside.size / strands
  if (share < HAIR.share) return []
  return [
    found(
      'hair-in-head',
      severe(share >= 0.25),
      'Hair runs through the skin',
      'head',
      `${Math.round(share * 100)} % of the strands, up to ${mm(depth)} mm`,
      'exh hair.groom volume=30',
      share,
    ),
  ]
}

const EYE = {reach: 0.004, least: 0.0004, area: 0.02e-4}

/** The eyeball in front of the lid that should cover it, and lashes in the eyeball. */
export const eyesAndLids: Check = ({eyes, lashes, skin}) =>
  eyes.flatMap(eye => {
    const {side, surface} = eye,
      areas = vertexAreas(surface),
      where = `${side} eye`
    const through = pointsOver(eye, skin.surface, {...EYE, pick: v => facing(eye, skin.surface, v)})
    const [patch] = patches(through, areas, () => where)
    const list =
      patch && patch.area >= EYE.area
        ? [
            found(
              'eyelid-in-eye',
              severe(patch.depth >= 0.0008),
              `The ${side} eyeball comes through its lid`,
              where,
              patchText(patch.area, patch.depth),
              'exh face.set globeOut=0',
              patch.area,
              at(surface.positions, patch.vertex),
            ),
          ]
        : []
    const caught = lashes ? pointsInside(lashes, surface, {reach: 0.004, least: 0.0005}) : []
    if (lashes && caught.length >= 0.02 * (lashes.length / 6))
      list.push(
        found(
          'lashes-in-eye',
          'warning',
          `Lashes of the ${side} eye go into the eyeball`,
          where,
          `${Math.round((600 * caught.length) / lashes.length)} % of them, ${mm(Math.max(...caught.map(c => c.depth)))} mm deep`,
          'exh face.expression neutral',
          caught.length / lashes.length,
        ),
      )
    return list
  })

/** The socket behind the eyeball faces the other way: only skin that faces with the eye is a lid. */
function facing({surface, normals}: Shaded, skin: Surface, vertex: number): boolean {
  const tree = treeOf(skin),
    [x, y, z] = at(surface.positions, vertex),
    [nx, ny, nz] = at(normals, vertex)
  return tree.closest(x, y, z, EYE.reach) && nx * tree.nx + ny * tree.ny + nz * tree.nz > 0.5
}

const LIPS = {reach: 0.006, least: 0.0015, area: 0.2e-4}

export const lipsCross: Check = ({lips, skin}) => {
  if (!lips) return []
  const upper = new Set(lips.upper),
    cross = pointsInside(
      skin.surface.positions,
      {positions: skin.surface.positions, indices: lips.lower},
      {
        ...LIPS,
        pick: v => upper.has(v),
      },
    ),
    [patch] = patches(cross, skin.areas, () => 'mouth')
  if (!patch || patch.area < LIPS.area) return []
  return [
    found(
      'lips-cross',
      severe(patch.depth >= 0.0025),
      'The lips go through each other',
      'mouth',
      patchText(patch.area, patch.depth),
      'exh face.expression neutral',
      patch.area,
      at(skin.surface.positions, patch.vertex),
    ),
  ]
}

/** The checks by the codes they can report, so that `--only` skips the others. */
export const drawnChecks: readonly {readonly codes: readonly QaCode[]; readonly check: Check}[] = [
  {codes: ['skin-through-garment'], check: skinThroughGarment},
  {codes: ['garment-through-garment'], check: garmentThroughGarment},
  {codes: ['garment-floating'], check: garmentFloating},
  {codes: ['feet-above-floor', 'feet-below-floor'], check: feetOnFloor},
  {codes: ['hand-in-body', 'hand-in-garment'], check: handsInside},
  {codes: ['hair-in-head'], check: hairInHead},
  {codes: ['eyelid-in-eye', 'lashes-in-eye'], check: eyesAndLids},
  {codes: ['lips-cross'], check: lipsCross},
]
