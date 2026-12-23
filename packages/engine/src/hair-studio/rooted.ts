import {hairline} from '../portrait/scalp.ts'
import {lerp, random, smooth} from '../portrait/surface.ts'
import type {ContactField, HairGroom} from '../types/strands.ts'

const {abs, acos, asin, atan2, cos, exp, floor, hypot, max, min, sin, sqrt, PI} = Math
const TAU = 2 * PI
/** The centre of the skull in portrait metres; directions and latitudes are measured around it. */
const centreY = 1.61,
  centreZ = 0.01

/** Skull radius in metres toward an azimuth (0 is the face) and a latitude. */
export type Skull = (azimuth: number, latitude: number) => number
const ellipsoid: Skull = (a, b) => 1 / hypot((sin(a) * cos(b)) / 0.0805, sin(b) / 0.1105, (cos(a) * cos(b)) / 0.0985)

/**
 * A cut whose strands grow all over the scalp, inside the hairline. Every strand leaves its own root, follows
 * the comb over the skull, then hangs; strands of a lock draw together on the way. Metres and radians.
 */
export interface RootedCut {
  /** Where the hair goes: away from a parting, or out from the whorl at the crown. */
  comb: 'part' | 'whorl'
  /** Strand length, or (`hang`) the height the ends are cut at, over the centre of the skull. */
  length: number
  hang: boolean
  /** Share of the length left at the sides and the nape. */
  sides: number
  /** Spread of the lengths: along one lock's strands, and from lock to lock. */
  uneven: readonly [strand: number, lock: number]
  /** Depth of the hair over the skull, and how steeply it rises from the root (0..1). */
  lift: number
  rise: number
  /** Azimuth the front hair is combed to before it may fall: on the full side of the parting, and on the other. */
  open: readonly [full: number, other: number]
  /** How far hanging hair stands out at the sides, and how far its ends turn in to the neck. */
  flare: number
  tuck: number
  /** Sideways sweep of a combed-forward front. */
  sweep: number
  /** How much the locks ignore the comb, radians. */
  tangle: number
  /** Wave length and height at `curl` 100. */
  waveSize: number
  waveHeight: number
  /** How alike neighbouring locks wave, 0..1, and how far the strands inside a lock are out of step. */
  waveUnison: number
  waveSplit: number
  /** Finer strands of hair in one lock. */
  split: number
  /** Distance between the strands at their ends, as a share of the distance at the roots. */
  gather: number
  /** Widens the bare corners of a man's hairline. */
  temples: number
  /** How far the front of a parted cut leans forward instead of back, 0..1. */
  forward?: number
  /** Long hair rooted beside the ear falls in front of the shoulder. */
  drape?: number
}

const cuts = {
  tousled: {
    comb: 'part',
    length: -0.19,
    hang: true,
    sides: 1,
    uneven: [0.028, 0.05],
    lift: 0.034,
    rise: 0.9,
    open: [0.28, 0.95],
    flare: 0.26,
    tuck: 0.2,
    sweep: 0,
    tangle: 0.2,
    waveSize: 0.082,
    waveHeight: 0.026,
    waveUnison: 0.75,
    waveSplit: 0.22,
    split: 5,
    gather: 0.22,
    temples: 0,
  },
  softBob: {
    comb: 'part',
    length: -0.108,
    hang: true,
    sides: 1,
    uneven: [0.014, 0.022],
    lift: 0.038,
    rise: 0.9,
    open: [0.34, 0.95],
    flare: 0.24,
    tuck: 1.5,
    sweep: 0,
    tangle: 0.2,
    waveSize: 0.1,
    waveHeight: 0.026,
    waveUnison: 0.4,
    waveSplit: 0.9,
    split: 5,
    gather: 0.3,
    temples: 0,
  },
  long: {
    comb: 'part',
    length: -0.5,
    hang: true,
    sides: 1,
    uneven: [0.03, 0.03],
    lift: 0.01,
    rise: 0.9,
    open: [0.95, 0.95],
    flare: 0.16,
    tuck: 0,
    sweep: 0,
    tangle: 0.05,
    waveSize: 0.2,
    waveHeight: 0.02,
    waveUnison: 0.7,
    waveSplit: 0.5,
    split: 6,
    gather: 0.5,
    temples: 0,
    drape: 1,
  },
  swept: {
    comb: 'whorl',
    length: 0.054,
    hang: false,
    sides: 0.5,
    uneven: [0.1, 0.16],
    lift: 0.015,
    rise: 0.6,
    open: [0, 0],
    flare: 0,
    tuck: 0,
    sweep: 0.55,
    tangle: 0.4,
    waveSize: 0.07,
    waveHeight: 0.01,
    waveUnison: 0.4,
    waveSplit: 1,
    split: 6,
    gather: 0.3,
    temples: 0.3,
  },
  sidePart: {
    comb: 'part',
    length: 0.056,
    hang: false,
    sides: 0.34,
    uneven: [0.12, 0.14],
    lift: 0.013,
    rise: 0.75,
    open: [1.15, 1.1],
    flare: 0,
    tuck: 0,
    sweep: 0,
    tangle: 0.3,
    waveSize: 0.08,
    waveHeight: 0.008,
    waveUnison: 0.4,
    waveSplit: 1,
    split: 7,
    gather: 0.4,
    temples: 0.35,
    forward: 0.65,
  },
  curlyCrop: {
    comb: 'whorl',
    length: 0.034,
    hang: false,
    sides: 0.5,
    uneven: [0.15, 0.2],
    lift: 0.018,
    rise: 0.9,
    open: [0, 0],
    flare: 0,
    tuck: 0,
    sweep: 0.2,
    tangle: 1.5,
    waveSize: 0.011,
    waveHeight: 0.005,
    waveUnison: 0,
    waveSplit: TAU,
    split: 5,
    gather: 0.25,
    temples: 0.8,
  },
  coily: {
    comb: 'whorl',
    length: 0.025,
    hang: false,
    sides: 0.75,
    uneven: [0.15, 0.12],
    lift: 0.015,
    rise: 0.95,
    open: [0, 0],
    flare: 0,
    tuck: 0,
    sweep: 0,
    tangle: 2.2,
    waveSize: 0.0062,
    waveHeight: 0.0034,
    waveUnison: 0,
    waveSplit: TAU,
    split: 8,
    gather: 0.25,
    temples: 0.2,
  },
} as const satisfies Record<string, RootedCut>

export type RootedName = keyof typeof cuts
export const rootedNames = Object.keys(cuts) as RootedName[]
export const isRooted = (cut: string | undefined): cut is RootedName => Object.hasOwn(cuts, cut!)
/** Short cuts keep to the skin; the long ones are laid over the shoulders. */
export const isCropped = (cut: RootedName): boolean => !cuts[cut].hang
/** The groom values that grow a rooted cut again. */
export const rootedKeys = [
  'length',
  'volume',
  'curl',
  'part',
  'clump',
  'density',
  'zones',
  'bangs',
  'fade',
  'waveSize',
  'tuckLeft',
  'tuckRight',
  'fadeHeight',
  'lineUp',
  'flyaway',
  'crown',
  'hairline',
] as const

/** Latitude of a barber's line across the forehead, square at the temples, at `u` degrees from the face. */
const boxed = (u: number) =>
  u < 34 ? 0.5 - 0.00002 * u * u : lerp(lerp(0.477, 0.27, smooth(34, 50, u)), 0.1, smooth(47, 66, u))

/** Room for the ear under hanging hair, spread wide so that the hair passes it in one smooth sheet. */
const overEar = (a: number, b: number) => 0.017 * exp(-(((abs(a) - 1.62) / 0.62) ** 2) - ((b + 0.16) / 0.42) ** 2)

/** Where along long hair a station sits: closer together at the root, so that no straight piece cuts the scalp. */
const spaced = (u: number) => (u - 0.056 * (1 - exp(-u / 0.08))) / 0.944

/** Smooth noise over the skull, about −1..1. */
const drift = (x: number, y: number, z: number, f: number, phase: number) =>
  0.5 * (sin(f * x + phase) * cos(0.9 * f * y + 1.7 * phase) + sin(1.1 * f * z + 2.3 * phase + f * 0.6 * x))

/** How far out of the neck a place around the centre of the skull is: below 1 it is inside. */
const inNeck = (x: number, y: number, z: number) =>
  max(0.2, hypot(x / 0.064, (z + 0.012) / 0.074) / smooth(0.03, -0.07, y))

interface Root {
  x: number
  y: number
  z: number
  azimuth: number
  /** Latitude above the hairline. */
  inside: number
  /** Combed down over the forehead. */
  bang: boolean
  /** The side of the parting, −1 or 1. */
  side: number
  /** Distance over the skull from the parting or the crown behind it. */
  far: number
  /** 0 where the clipper went to the skin, 1 at full length. */
  kept: number
}
/** What a whole lock shares. */
interface Lock {
  length: number
  lift: number
  phase: number
  size: number
  turn: number
}

export interface RootedOptions {
  skull?: Skull | undefined
  /** The groom values at a place on the head (its zones). */
  at?: ((x: number, z: number) => HairGroom) | undefined
  /** Only the hair combed over the forehead, to lay over another cut. */
  fringe?: boolean | undefined
}

/** Share of the length the clipper leaves at a place (portrait metres): skin at the ears and the nape. */
export function fadeAt(fade: number | undefined, y: number, z: number, height = 50): number {
  if (!fade) return 1
  const strength = min(1, fade / 100)
  // The line runs higher at the temples than at the nape.
  const low = lerp(-0.05, 0.004, smooth(-0.09, 0.04, z)) - 0.06 * (1 - strength) + 0.0009 * (height - 50)
  // The hair over the forehead belongs to the top, though the line is no higher than the sides there.
  const front = 0.55 * smooth(0.05, 0.075, z - centreZ) * smooth(0.02, 0.04, y - centreY)
  return max(front, smooth(low, low + 0.105, y - centreY))
}

export interface RootedSource {
  src: Float32Array
  fibers: Float32Array
  links: Uint16Array
  widths: Uint8Array
  /** What the waves add to every station, laid on after the hair has settled on the shoulders. */
  waves: Float32Array
  guideWaves: Float32Array
}

/** The strands of a rooted cut and the guides that carry them, `N` stations each. */
export function rooted(
  name: RootedName,
  groom: HairGroom,
  guides: number,
  N: number,
  options: RootedOptions = {},
): RootedSource {
  const {at = () => groom, fringe} = options
  let {skull = ellipsoid} = options
  const cut: RootedCut = cuts[name]
  const bare = skull
  // Nothing passes over an ear the hair is tucked behind.
  const shown = (a: number) => 1 - (((a > 0 ? groom.tuckLeft : groom.tuckRight) ?? 0) / 100) * smooth(1.95, 1.6, abs(a))
  if (cut.hang) skull = (a, b) => bare(a, b) + overEar(a, b) * shown(a)
  const bangs = (groom.bangs ?? 0) / 100,
    lined = (groom.lineUp ?? 0) / 100,
    flyaway = (groom.flyaway ?? 0) / 100
  const part = (groom.part ?? 0) / 100,
    partX = part * 0.62,
    full = part < 0 ? 1 : -1
  const {hang} = cut
  // Combed up at the top, or flat: the sides keep their depth.
  const crownUp = (groom.crown ?? 0) / 100

  /** The lateral position of the parting on the unit sphere, from the forehead to the crown. */
  const partAt = (z: number) =>
    partX * smooth(-0.75, 0.35, z) + 0.013 * sin(9 * z) + 0.008 * sin(37 * z) + 0.005 * sin(83 * z)
  function plant(x: number, y: number, z: number, rng?: () => number): Root | undefined {
    const azimuth = atan2(x, z),
      a = abs(azimuth)
    const u = (a * 180) / PI
    const corner = cut.temples
      ? (1 - lined) * cut.temples * (0.05 * smooth(70, 50, u) + 0.09 * exp(-(((u - 33) / 12) ** 2)))
      : 0
    // No hairline is a drawn curve: it dips and rises by a few millimetres.
    const rough =
      (1 - lined) * smooth(100, 70, u) * (0.016 * sin(5.3 * azimuth + 0.7) + 0.012 * sin(17 * azimuth + 2.1))
    const raised = ((groom.hairline ?? 0) / 100) * 0.13 * smooth(85, 45, u)
    const inside =
      asin(y) - raised - lerp(hairline(azimuth, false), boxed(u), lined * smooth(66, 58, u)) - corner - rough
    if (inside < 0) return
    // The last millimetres before the skin thin out.
    const thin = lerp(0.13, 0.02, lined)
    if (rng && rng() > lerp(0.12, 0.7, lined) + 0.88 * smooth(0, thin, inside)) return
    const blur = rng ? rng() - 0.5 : 0
    const reach = (0.44 - 0.34 * smooth(0.25, 0.8, a)) * (0.75 + 0.35 * bangs) + 0.3 * blur
    const bang = bangs > 0 && a < 0.85 + 0.34 * blur && inside < reach
    if (fringe && !bang) return
    // Skin shows through a fringe: it is one thin layer.
    if (rng && bang && rng() < 0.3 * smooth(0.02, 0.1, reach - inside)) return
    const line = x - partAt(z),
      offset = line + (hang ? 0.035 : 0.26) * blur
    // More roots where the hair moves apart: along the parting, behind the fringe and at the front edge.
    if (rng && hang) {
      const seam = max(
        smooth(0.13, 0.03, abs(line)) * smooth(-0.75, -0.4, z),
        bangs > 0 && a < 1.1 ? 1.8 * smooth(0.24, 0.06, abs(inside - reach)) : 0,
        smooth(0.12, 0.04, inside),
      )
      if (rng() > 0.4 + 0.6 * seam) return
    }
    const kept = fadeAt(groom.fade, centreY + y * 0.105, centreZ + z * 0.095, groom.fadeHeight)
    // Nothing is left where the clipper reached the skin.
    if (rng && kept < 1 && rng() > 6 * kept) return
    const pz = max(-0.45, min(0.8, z)),
      px = partAt(pz),
      far = 0.1 * acos(min(1, x * px + y * sqrt(max(0, 1 - px * px - pz * pz)) + z * pz))
    return {x, y, z, azimuth, inside, bang, side: offset < 0 ? -1 : 1, far, kept}
  }

  const steps = 72,
    line = new Float64Array((steps + 1) * 3),
    travelled = new Float64Array(steps + 1)
  const crown = 0.1
  /** Grow one strand into `out` and its waves into `waves`, `N` stations at equal distances. */
  function grow(
    root: Root,
    lock: Lock,
    phase: number,
    loose: number,
    wild: number,
    out: Float32Array,
    waves: Float32Array,
    start: number,
    away = 0,
  ): void {
    const {side, bang, kept} = root
    let nx = root.x,
      ny = root.y,
      nz = root.z
    const own = at(nx * 0.09, centreZ + nz * 0.1)
    const scale = own.length / 100
    const depth = max(
      0.0015,
      cut.lift *
        (hang ? 1 : lerp(0.5, 1, smooth(0.1, 0.7, ny))) *
        (1 + (1.1 * own.volume) / 100) *
        lock.lift *
        (hang ? 0.9 + 0.2 * loose : 0.8 + 0.4 * loose) *
        (hang ? 1 : lerp(0.12, 1, kept)) *
        (1 + 0.4 * away * loose),
    )
    const tuck = ((side > 0 ? groom.tuckLeft : groom.tuckRight) ?? 0) / 100
    const open = max(cut.open[side === full ? 0 : 1] - 0.25 * min(1, 2 * bangs), tuck * 1.95)
    const spread = cut.uneven[0] * (loose - 0.5) * 2 + cut.uneven[1] * (lock.length - 0.5) * 2
    // Where a hanging strand ends, or how long a short one is.
    let end = hang ? crown - (crown - cut.length) * scale + spread * min(1.6, scale) : -9
    // The lower layers of a cut that turns in stay under it.
    if (hang) end += 0.022 * smooth(1, 1.5, cut.tuck) * smooth(0.07, 0.14, root.far)
    let total = 1.4
    if (!hang) {
      const low = lerp(cut.sides, 1, smooth(-0.1, cut.comb === 'part' ? 0.75 : 0.62, ny))
      total = cut.length * scale * low * (1 + spread) * (0.5 + 0.5 * smooth(0, 0.18, root.inside))
    }
    if (!hang) {
      // Clipped around the ear, a little longer in front of it.
      const ear = smooth(1.02, 1.24, abs(root.azimuth)) * smooth(2.05, 1.85, abs(root.azimuth))
      total = lerp(total, min(total, 0.005 + 0.085 * root.inside), ear)
      // The nape tapers, and tight curls keep behind the hairline instead of hanging over it.
      const nape = smooth(2.0, 2.3, abs(root.azimuth))
      total = lerp(total, min(total, 0.009 + 0.1 * root.inside), nape)
      if (cut.tangle > 1) total = min(total, 0.0045 + 0.09 * root.inside)
    }
    if (bang) {
      // Brow length, longer toward the temples.
      end =
        0.02 -
        0.07 * smooth(0.3, 0.9, abs(root.azimuth)) -
        0.1 * (scale - 1) +
        0.024 * (loose - 0.5) +
        0.007 * (lock.length - 0.5)
      total = 0.2
    }
    if (kept < 1) total = min(total, lerp(0.0016, hang ? 0.3 : total, kept ** 1.9))
    let h = 0.0003,
      s = 0,
      n = 0,
      free = false
    let r = skull(root.azimuth, asin(ny)) + h
    let px = nx * r,
      py = ny * r,
      pz = nz * r
    let vx = 0,
      vy = 0,
      vz = 0
    line[0] = px
    line[1] = py
    line[2] = pz
    const falls = hang || bang
    const ahead = bang ? 0 : 0.2 * (cut.drape ?? 0) * smooth(2.1, 1.7, abs(root.azimuth))
    // The hair lies low along the parting, or its two sides leave a notch; the full side of a deep one stands up.
    const near = min(1, max(0.006 / depth, side === full ? 0.5 * abs(part) : 0))
    // Short steps over the skull; `pace` grows for the rest of the way once the strand hangs.
    let pace = bang ? 0.004 : hang ? 0.006 : max(0.0002, total / 40)
    const partHair = cut.comb === 'part'
    while (n < steps && s < total) {
      const step = min(pace, total - s)
      if (!free) {
        const top = smooth(0.5, 0.95, ny)
        // Straight down along the skull.
        const dx = ny * nx,
          dy = ny * ny - 1,
          dz = ny * nz
        let fx: number, fy: number, fz: number
        if (bang) {
          const a = 0.3 * nx + 0.12 * lock.turn,
            b = 0.9 * top,
            m = a * nx + b * nz
          fx = dx + a - m * nx
          fy = dy - m * ny
          fz = dz + b - m * nz
        } else if (partHair) {
          const azimuth = abs(atan2(nx, nz))
          const hold = 1 - smooth(open - 0.28, open + 0.12, azimuth)
          const front = hold * smooth(-0.2, 0.25, nz) * smooth(-0.35, -0.05, ny)
          const a = side * (0.9 * top + 1.25 * front) * smooth(-0.6, 0.1, nz + 0.35 * top),
            b = -(0.18 * top + front * (0.3 + tuck * 0.6)) + (cut.forward ?? 0) * front * 1.4,
            g = (1 - 0.93 * front) * (0.35 + 0.65 * smooth(1, 0.6, ny)),
            m = a * nx + b * nz
          fx = dx * g + a - m * nx
          fy = dy * g - m * ny
          fz = dz * g + b - m * nz
        } else {
          // Out from the whorl, then down the sides.
          const wx = nx - 0.12,
            wy = ny - 0.86,
            wz = nz + 0.5,
            wm = wx * nx + wy * ny + wz * nz
          const ox = wx - wm * nx,
            oy = wy - wm * ny,
            oz = wz - wm * nz,
            o = 1 / max(0.12, hypot(ox, oy, oz))
          const g = 0.9 * smooth(0.75, 0.2, ny)
          const a = full * cut.sweep * smooth(0.1, 0.6, nz),
            m = a * nx
          fx = ox * o + dx * g + a - m * nx
          fy = oy * o + dy * g - m * ny
          fz = oz * o + dz * g - m * nz
        }
        let l = 1 / (hypot(fx, fy, fz) || 1)
        fx *= l
        fy *= l
        fz *= l
        const turn = 0.16 * drift(nx, ny, nz, 7, 3.1) + cut.tangle * lock.turn + wild
        const cx = ny * fz - nz * fy,
          cy = nz * fx - nx * fz,
          cz = nx * fy - ny * fx
        const ct = cos(turn),
          st = sin(turn)
        fx = fx * ct + cx * st
        fy = fy * ct + cy * st
        fz = fz * ct + cz * st
        l = 1 / (hypot(fx, fy, fz) || 1)
        // The hair thickens away from the parting, and what has come further lies on top: a new root starts below it.
        const from = root.far + s
        const goal =
          depth *
          (1 + 1.1 * crownUp * smooth(0.45, 0.9, ny)) *
          (bang
            ? 0.4 + 0.3 * smooth(0, 0.05, s)
            : hang
              ? (near + (1 - near) * smooth(0, 0.13, from)) * sqrt(s / (from + 0.004))
              : 1)
        const climb = step * (kept < 1 ? max(cut.rise, 0.8) : cut.rise) * max(-0.6, 1 - h / max(goal, 0.0004))
        h = max(0.0003, h + climb)
        const go = sqrt(max(0, step * step - climb * climb)) * l
        px += fx * go
        py += fy * go
        pz += fz * go
        vx = fx * l
        vy = fy * l
        vz = fz * l
        r = 1 / hypot(px, py, pz)
        nx = px * r
        ny = py * r
        nz = pz * r
        const target = skull(atan2(nx, nz), asin(max(-1, min(1, ny)))) + h
        px = nx * target
        py = ny * target
        pz = nz * target
        // Hair that hangs does not follow the head back in below its widest place.
        if (hang && !bang && ny < 0.25) {
          const wide = hypot(px, pz) || 1,
            was = hypot(line[3 * n]!, line[3 * n + 2]!)
          if (wide < was) {
            px *= was / wide
            pz *= was / wide
          }
        }
        if (falls && (ny < -0.3 || (ny < (bang ? 0.5 : 0) && fy * l < -0.75))) {
          free = true
          if (!bang) pace = max(0.004, (0.03 + 0.05 * cut.tuck + max(0, py - end)) / (steps - n))
        }
      } else {
        const left = max(0, py - end)
        const inward = bang ? 0 : 1.6 * cut.tuck * smooth(0.08, 0.015, left) * (1 - 0.45 * smooth(0.0, -0.05, pz))
        const outward = bang ? 0 : (cut.flare + 0.7 * away * loose) * smooth(-0.15, -0.05, py) * smooth(0.05, 0.1, left)
        const flat = 1 / (hypot(px, pz) || 1)
        const wx = px * flat * (outward - inward),
          wz = pz * flat * (0.6 * outward - inward) + ahead * smooth(0.02, -0.08, py) * smooth(-0.32, -0.2, py),
          l = 1 / hypot(wx, 1, wz)
        const mix = bang ? 0.4 : 0.25 + (inward ? 0.2 : 0)
        vx = lerp(vx, wx * l, mix)
        vy = lerp(vy, -l, mix)
        vz = lerp(vz, wz * l, mix)
        const go = step / (hypot(vx, vy, vz) || 1)
        px += vx * go
        py += vy * go
        pz += vz * go
        // Never into the head, nor into the neck below it.
        if (py > -0.1) {
          r = hypot(px, py, pz)
          const wall = skull(atan2(px, pz), asin(py / r)) + min(h, 0.004 + 0.6 * h)
          if (r < wall) {
            const by = wall / r
            px *= by
            py *= by
            pz *= by
          }
        }
        if (!bang) {
          const e = inNeck(px, py, pz)
          if (e < 1) {
            px /= e
            pz = (pz + 0.012) / e - 0.012
          }
        }
      }
      // Hair combed over from a parting frames the face: none of it hangs before the eyes.
      if (hang && !bang && pz > 0 && py < 0.06) {
        const least = 0.5 * smooth(0.06, 0.0, py),
          flat = hypot(px, pz)
        if (side * atan2(px, pz) < least) {
          px = side * flat * sin(least)
          pz = flat * cos(least)
        }
      }
      n++
      const k = 3 * n
      line[k] = px
      line[k + 1] = py
      line[k + 2] = pz
      s = travelled[n] = s + hypot(px - line[k - 3]!, py - line[k - 2]!, pz - line[k - 1]!)
      if (free && py < end) break
    }
    const length = max(1e-6, travelled[n]!)
    // Waves and curls run across the strand and along the way out of the head.
    const size = max(0.003, (own.waveSize ? own.waveSize / 1000 : cut.waveSize) * lock.size)
    const height =
      (own.curl / 100) *
      cut.waveHeight *
      (bang ? 0.25 : 1) *
      kept *
      (own.waveSize ? sqrt(own.waveSize / 1000 / cut.waveSize) : 1)
    // Waves of hanging hair are counted from one height, so that they lie in step from layer to layer.
    const origin = hang ? length + line[3 * n + 1]! : 0,
      calm = hang ? 0.55 * min(1, cut.tuck) : 0
    // Hair that hangs in one place waves in step from the top layer to the lowest, apart from the locks beside it.
    const round = hang ? atan2(px, pz) : 0,
      cell = floor((round * 22) / TAU + 0.12 * loose),
      dice = abs(43758.5453 * sin(12.9898 * ((cell + 22) % 22) + 4.1)) % 1,
      ripple = hang ? 5.2 * dice : 0
    const from = hang ? 0.015 : 0,
      to = hang ? 0.075 : min(0.3 * length, 0.6 * size)
    for (let j = 0, k = 0; j < N; j++) {
      const t = length * (hang ? spaced(j / (N - 1)) : j / (N - 1))
      while (k < n - 1 && travelled[k + 1]! < t) k++
      const m = min(1, max(0, (t - travelled[k]!) / max(1e-9, travelled[k + 1]! - travelled[k]!)))
      const a = 3 * k,
        b = a + 3,
        o = start + 3 * j
      const x = lerp(line[a]!, line[b]!, m),
        y = lerp(line[a + 1]!, line[b + 1]!, m),
        z = lerp(line[a + 2]!, line[b + 2]!, m)
      out[o] = x
      out[o + 1] = centreY + y
      out[o + 2] = centreZ + z
      if (!height || !j) continue
      const up = max(-0.03, y),
        l = 1 / hypot(x, up, z),
        ax = x * l,
        ay = up * l,
        az = z * l
      const qx = line[b]! - line[a]!,
        qy = line[b + 1]! - line[a + 1]!,
        qz = line[b + 2]! - line[a + 2]!
      let cx = ay * qz - az * qy,
        cy = az * qx - ax * qz,
        cz = ax * qy - ay * qx
      const c = 1 / (hypot(cx, cy, cz) || 1)
      cx *= c
      cy *= c
      cz *= c
      const w =
          height *
          smooth(from, to, t) *
          (hang ? 0.2 + 0.8 * smooth(0.06, -0.03, y) : 1) *
          (1 - calm * smooth(0.05, 0.01, length - t)),
        angle = phase + ripple + (TAU * (t - origin)) / size,
        across = w * sin(angle),
        outward = w * (hang ? 0.3 * cos(angle) + 0.3 : 0.9 * cos(angle) + 0.75)
      waves[o] = cx * across + ax * outward
      waves[o + 1] = cy * across + ay * outward
      waves[o + 2] = cz * across + az * outward
    }
  }

  // Guides first: one per lock, on an even lattice over the hair-bearing skin.
  const rng = random(60413)
  let sites: Root[] = []
  for (let total = floor(guides * 1.2); sites.length < guides; total += 24) {
    sites = []
    for (let i = 0; i < total; i++) {
      const y = 1 - (2 * (i + 0.5)) / total,
        a = i * 2.399963229728653,
        r = sqrt(1 - y * y)
      const site = plant(r * sin(a), y, r * cos(a))
      if (site) sites.push(site)
    }
  }
  // An even subset, when the lattice gives a few too many.
  const chosen = Array.from({length: guides}, (_, i) => sites[floor((i * sites.length) / guides)]!)
  const locks: Lock[] = chosen.map(() => ({
    length: rng(),
    lift: 0.84 + 0.32 * rng(),
    phase: TAU * rng() * (1 - cut.waveUnison),
    size: 1 + 0.3 * (rng() - 0.5) * (1.1 - cut.waveUnison),
    turn: rng() - 0.5,
  }))
  const stride = 3 * N,
    src = new Float32Array(guides * stride),
    guideWaves = new Float32Array(src.length)
  const at3 = new Float64Array(guides * 3),
    group = new Int8Array(guides)
  // A fringe has no parting: its locks close over the middle of the forehead.
  const groupOf = (root: Root) => (root.bang ? 4 : partHair(root) ? root.side : 0)
  const partHair = (root: Root) => cut.comb === 'part' && root.z > -0.3
  for (let i = 0; i < guides; i++) {
    const root = chosen[i]!,
      lock = locks[i]!
    grow(root, lock, lock.phase, 0.5, 0, src, guideWaves, i * stride)
    at3.set([root.x, root.y, root.z], 3 * i)
    group[i] = groupOf(root)
  }

  const count = max(1, floor(groom.density))
  const fibers = new Float32Array(count * stride),
    waves = new Float32Array(fibers.length),
    links = new Uint16Array(count),
    widths = new Uint8Array(count * N)
  const clump = min(1.15, 0.55 + max(0, groom.clump) / 100)
  // The first strand of each finer lock leads the others.
  const {split} = cut
  const leaders = new Int32Array(guides * split).fill(-1)
  for (let i = 0; i < count; i++) {
    let root: Root | undefined
    while (!root) {
      const y = 1 - 1.85 * rng(),
        a = TAU * rng(),
        r = sqrt(1 - y * y)
      root = plant(r * sin(a), y, r * cos(a), rng)
    }
    const mine = groupOf(root)
    let best = Infinity,
      link = 0
    for (let g = 0, k = 0; g < guides; g++, k += 3) {
      const near = 1 - at3[k]! * root.x - at3[k + 1]! * root.y - at3[k + 2]! * root.z + (group[g] === mine ? 0 : 0.12)
      if (near < best) {
        best = near
        link = g
      }
    }
    links[i] = link
    const p = i * stride,
      q = link * stride,
      lock = locks[link]!
    const sub = min(split - 1, floor(rng() * split)),
      slot = link * split + sub,
      leader = leaders[slot]!
    if (leader < 0) leaders[slot] = i
    const phase = lock.phase + cut.waveSplit * (((sub + 1) * 0.618034) % 1)
    const stray = rng() < 0.03 + 0.12 * flyaway && root.kept === 1 && root.z < (flyaway ? 0.75 : 0.45)
    grow(root, lock, phase, rng(), (rng() - 0.5) * (stray ? 0.7 : 0.12), fibers, waves, p, stray ? flyaway : 0)
    // Strands draw to their leader and with it, less, to the lock's own line; each keeps its place in the lock.
    const own = clump * root.kept * (stray ? 0.25 : 0.8 + 0.3 * rng())
    const tight = root.bang ? 0.62 : min(0.96, (1 - cut.gather) * own),
      wide = min(0.9, 0.45 * (1 - cut.gather) * own)
    const target = leader < 0 ? q : leader * stride,
      paths = leader < 0 ? src : fibers,
      swings = leader < 0 ? guideWaves : waves,
      weight = leader < 0 ? wide : tight
    for (let j = 1; j < N; j++) {
      const t = j / (N - 1),
        w = weight * smooth(0.03, 0.6, t) * (1 - 0.15 * smooth(0.7, 1, t))
      for (let k = 3 * j; k < 3 * j + 3; k++) {
        fibers[p + k]! += (paths[target + k]! - fibers[p + k]!) * w
        if (leader >= 0) waves[p + k]! += (swings[target + k]! - waves[p + k]!) * w
      }
    }
    // The short way to its lock can lead through the neck.
    if (hang && !root.bang)
      for (let k = p + 3; k < p + stride; k += 3) {
        const z = fibers[k + 2]! - centreZ,
          e = inNeck(fibers[k]!, fibers[k + 1]! - centreY, z)
        if (e >= 1) continue
        fibers[k]! /= e
        fibers[k + 2] = (z + 0.012) / e - 0.012 + centreZ
      }
    const thin =
      (stray ? 0.55 : 1) * (0.6 + 0.4 * smooth(0, 0.1, root.inside)) * (0.2 + 0.8 * smooth(0, 0.8, root.kept))
    widths.fill(max(1, floor(255 * thin)), i * N, i * N + N)
  }
  return {src, fibers, links, widths, waves, guideWaves}
}

/** Hair combed over the forehead, to lay over a cut that has none: strands of `N` stations. */
export function fringeOver(
  groom: HairGroom,
  count: number,
  N: number,
  skull?: Skull,
): Pick<RootedSource, 'fibers' | 'waves'> {
  return rooted('long', {...groom, density: count, part: 0, fade: 0, length: 100, zones: {}}, 40, N, {
    skull,
    fringe: true,
  })
}

/** Lay the waves on hair that has settled, and keep them off the clothes. */
export function layWaves(
  {waves, guideWaves}: {waves?: Float32Array | undefined; guideWaves?: Float32Array | undefined},
  guidePaths: Float32Array,
  paths: Float32Array,
  field: Pick<ContactField, 'project'> | null,
): void {
  for (const [out, add] of [
    [guidePaths, guideWaves],
    [paths, waves],
  ] as const) {
    if (!add || add.length !== out.length) continue
    for (let i = 0; i < out.length; i += 3) {
      if (!add[i] && !add[i + 1] && !add[i + 2]) continue
      out[i]! += add[i]!
      out[i + 1]! += add[i + 1]!
      out[i + 2]! += add[i + 2]!
      if (field && out[i + 1]! < 1.53) field.project(out, i, 0.006)
    }
  }
}

/** Marks the gray hairs. They come in at the temples and the top first; the nape stays darker. */
export function grayHairs(gray: number | undefined, out: Float32Array, stride: number): Uint8Array | undefined {
  if (!gray) return
  const rng = random(33191),
    marks = new Uint8Array(out.length / stride)
  for (let i = 0; i < marks.length; i++) {
    const y = out[i * stride + 1]! - centreY,
      z = out[i * stride + 2]! - centreZ
    const share = (gray / 100) * lerp(1, 0.45, smooth(0.035, -0.055, y) * smooth(0.0, -0.05, z))
    marks[i] = rng() < share ? 1 : 0
  }
  return marks
}
/** Linear colour of a gray hair. */
export const grayPigment = [0.45, 0.45, 0.465] as const
