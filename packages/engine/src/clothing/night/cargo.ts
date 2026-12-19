import type {Vector3} from 'three'
import type {
  CargoFit,
  CargoPatch,
  GridPanel,
  GridSample,
  NightBody,
  NightBuilder,
  NightCut,
  NightFrame,
  NightItem,
} from '../../types/B17.ts'
import {nickel} from './hipChain-hardware.ts'
import {cargoPockets} from './cargo-pockets.ts'
import {grid, bell, smooth, mix} from '../sand-finish.ts'
import {cargoWaist, trouserBreak, poseSide} from './cargo-waist.ts'

const {PI, sin, cos, abs, min, max} = Math
const denim = (name: string, color: string) => ({
  name,
  fabric: 'denim',
  color,
  material: {roughness: 0.87, weaveContrast: 0.115, weaveNormalStrength: 0.78},
})
export const regions = {
  whole: {...denim('Washed denim', '#383b3c'), fit: {length: 100, ease: 0}},
  waistband: denim('Waistband and loops', '#323537'),
  pockets: denim('Patch pockets', '#393c3e'),
  seams: denim('Rolled edges', '#4b4d4c'),
  stitches: {name: 'Topstitch', fabric: 'woven', color: '#948f84'},
  straps: {name: 'Webbing', fabric: 'leather', color: '#181a1b', material: {roughness: 0.61}},
  hardware: {...nickel, name: 'Pewter'},
}

export {finish} from './cargo-denim.ts'

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const waist = cargoWaist(b, body, frame),
    {rise} = waist
  const {ease, length} = item.regions.whole.fit as unknown as CargoFit
  const {point, hem} = waist.legs(max(-8, min(36, ease)), min(108, max(62, length)))
  for (const sign of [-1, 1]) {
    const P = (u: number, h: number, w = 0): Vector3 => point(sign, u, h, w)
    const W = (u: number, d: number, w: number): Vector3 => waist(sign * u * PI * 0.5, d, w)
    const H = (u: number, d: number): number => rise(u * PI * 0.5, d)
    const section = (name: string, n: number, m: number, sample: GridSample): GridPanel =>
      grid(b, name, n, m, sample, sign === 1) as unknown as GridPanel
    // Four quarters join at a common central rise until the fork, then each
    // front is joined to its own back at the inseam. Increase sampling over
    // the ankle to resolve the narrower stacked folds.
    const row = (u: number, v: number): number =>
      v < 40
        ? mix(H(u, -25), 361, v / 40)
        : v < 106
          ? mix(361, hem(u) - 216, (v - 40) / 66)
          : hem(u) - 216 + (v - 106) * 4
    const cloth = section('whole', 72, 160, (x, y, i, j) => P(2 * x, row(2 * x, j)))
    for (const [j, line] of cloth.entries())
      for (const [i, v] of line.entries()) {
        const u = i / 36,
          h = row(u, j)
        b.uv[2 * v.id] = sign * u * 0.3
        b.uv[2 * v.id + 1] = h * 0.001
        const pocket = (bell((h - 516) / 112) + bell((h - 715) / 97)) * bell((u - 1) / 0.238)
        const pull = h + 36 * smooth(abs(v.p.x) / 0.158) + sign * 6 * sin(u * PI) + 6 * cos(3 * u * PI + sign)
        const lap =
          (bell((pull - 251) / 8) + bell((pull - 285) / 9) + bell((pull - 327) / 11)) * bell((u - 0.36) / 0.365)
        const bend = h - cos(u * PI) * (139 - 39 * sign) - sin(u * PI) * (32 + 14 * sign)
        const pinch = bell((bend - 665) / 27) * sin(u * PI) ** 2 * (0.55 - 0.17 * sign)
        const out = -cos(u * PI),
          side = sin(u * PI)
        const fold = trouserBreak(h, side, out, u * PI, sign)
        const crease =
          0.83 *
            bell((h + out * (47 - 9 * side - 9 * sign) + 7 * side + 7 * sin(3 * u * PI + sign) + sign * 8 - 912) / 19) +
          2.28 * smooth((side + 0.03) / 0.63) * bell(fold / 12) +
          0.68 * bell((h - 35 * side + 28 * out - 1007) / 18) * smooth(-side / 0.58)
        b.occlusion[v.id] = min(
          0.94,
          0.48 * bell((u - 1) / 0.032) +
            0.81 * pocket +
            0.81 * crease +
            0.44 * lap +
            0.55 * pinch +
            0.72 * bell(min(u, 2 - u) / 0.19) * bell((h - 384) / 193) +
            0.55 * bell((h - H(u, 25)) / 6),
        )
      }

    // A narrow round, returned edge. Thread is separate so it takes dye
    // independently of the abraded denim.
    function welt(
      n: number,
      curve: (u: number, q: number, l: number) => Vector3,
      width = 3,
      base = 1,
      thread = true,
    ): void {
      const seam = section('seams', n, 4, (x, y) => curve(x, (y - 0.5) * width, base - 0.38 + 1.32 * sin(PI * y)))
      for (const j of [0, 4]) for (const v of seam[j]) b.occlusion[v.id] = 0.68
      if (thread) section('stitches', n, 1, (x, y) => curve(x, (y - 0.5) * 0.72, base + 1.14))
    }
    function button(patch: CargoPatch, x: number, y: number, r: number, offset: number): void {
      const center = patch(x, y, offset)
      const normal = patch(x, y, offset + 1)
        .sub(center)
        .normalize()
      const a = patch(x + 0.002, y, offset)
        .sub(center)
        .normalize()
      const c = normal.clone().cross(a).normalize()
      a.crossVectors(c, normal)
      // Roll the head back down into a dished centre so the perimeter
      // catches the studio at grazing angles. The recessed centre stays dark.
      const profile = [
        [1, -0.54, 0.67],
        [1, 0.16, 0.25],
        [0.89, 0.41, 0.04],
        [0.72, 0.48, 0],
        [0.57, 0.34, 0.13],
        [0.49, 0.07, 0.83],
        [0.26, 0.04, 0.97],
        [0.01, 0.04, 0.99],
      ]
      const head = grid(b, 'hardware', 14, profile.length - 1, (u: number, v: number, i: number, j: number) => {
        const [size, h] = profile[j],
          t = u * PI * 2
        return center
          .clone()
          .addScaledVector(normal, h * r)
          .addScaledVector(a, r * size * cos(t))
          .addScaledVector(c, r * size * sin(t))
      }) as unknown as GridPanel
      for (const [j, row] of head.entries()) for (const v of row) b.occlusion[v.id] = profile[j][2]
    }
    // Waist facing, roll and double topstitch at the lower edge.
    section('waistband', 68, 6, (u, v) => W(2 * u, -25 + 49 * v, 1.35))
    for (const d of [-24, 22]) welt(68, (u, q, l) => W(2 * u, d + q, l), 5, 1.45)
    for (const angle of [0.395, 2.038, ...(sign === 1 ? [PI] : [])]) {
      // Both ends of the loop dive into the facing outside the belt
      // channel. Return the folded edges along the belt to avoid a gap
      // through the loop when looking tangentially across the hips.
      const front = angle < 1
      const loop = (x: number, v: number, w = 0): Vector3 => {
        const d = -27 + 59 * v
        const free = smooth((d + 27) / 7) * smooth((30 - d) / 10)
        const lift = front ? 8.28 + 1.33 * sin(x * PI) : 6.32 + 0.41 * sin(x * PI)
        const drift = front ? 0 : 0.006 * sin(PI * v)
        return W((angle * 2) / PI + drift + (x - 0.5) * (front ? 0.073 : 0.066), d, 1.35 + free * lift + w)
      }
      section('waistband', 8, 21, (u, v) => loop(u, v))
      for (const edge of [0, 1]) {
        const turn = section('waistband', 21, 3, (v, u) =>
          loop(edge + 0.038 * (edge ? 1 : -1) * sin(u * PI), v, -0.62 * u),
        )
        for (const [j, line] of turn.entries()) for (const v of line) b.occlusion[v.id] = 0.18 + 0.21 * j
        welt(21, (v, q, l) => loop((edge ? 0.865 : 0.135) + q * 0.055, v, l), 2.8, 0.36)
      }
    }
    // Slanted hip opening, inset coin pocket and riveted ends.
    const opening = (x: number) => 0.308 + 0.665 * x
    const lip = (x: number) => H(opening(x), 24 + 66 * Math.pow(sin(PI * x * 0.51), 0.6) - 8 * x)
    const inset = section('pockets', 30, 7, (x, v) => P(opening(x), mix(H(opening(x), 22), lip(x), v), 0.84))
    for (const [j, line] of inset.entries())
      for (const v of line) {
        b.uv[2 * v.id] += 0.61
        b.uv[2 * v.id + 1] = j * 0.006
        b.occlusion[v.id] = 0.97 * bell((j - 6) / 2.75)
      }
    const roll = (x: number, q: number, l: number) => P(opening(x), lip(x) + q, l + 6.45 * sin(x * PI))
    section('seams', 32, 6, (u, v) => roll(u, 7 * v - 2, 1.5 + 0.81 * sin(v * PI)))
    for (const d of [0, 5.3]) welt(32, (x, q, w) => roll(x, q + d, w), 4, 2.2)
    for (const x of [0.023, 0.963]) button(P, opening(x), lip(x) + 1, 0.0043, 4.4)
    const coin = (x: number, v: number, l = 0): Vector3 => {
      const u = 0.51 + 0.338 * x + 0.053 * v
      return P(
        u,
        mix(H(u, 27 + 19 * x + 5 * sin(PI * x)), lip((u - 0.308) / 0.665) - 1, v),
        2.58 + l + 1.89 * sin(x * PI),
      )
    }
    const small = section('pockets', 19, 7, (x, v) => coin(x, v))
    for (const [j, line] of small.entries())
      for (const v of line) {
        b.uv[2 * v.id] += 0.83
        b.uv[2 * v.id + 1] = j * 0.0041
        b.occlusion[v.id] = 0.66 * bell((j - 7) / 3.8) + 0.29
      }
    for (const d of [0.02, 0.2]) welt(19, (x, q, w) => coin(x, d + 0.026 * q, w), 3.4, 0.96)
    welt(9, (x, q, w) => coin(0.024 + 0.013 * q, x, w), 3, 0.7)

    // A curved two-row fly shield lies under the turned centre placket.
    // The rolled left lip stands off the zipper bed, then draws in at
    // the bar tack. Keep both layers thin underneath the removable belt.
    if (sign > 0) {
      const fly = (x: number, v: number, l = 0): Vector3 => {
        const u = 0.126 * x * (1 - 0.95 * smooth((v - 0.68) / 0.32))
        const free = smooth(v / 0.13) * smooth((1 - v) / 0.16)
        return P(u, 174 + 151 * v, l + 1.12 + free * (2.32 * sin(PI * x) + 1.23 * sin(22 * v + 4 * x)))
      }
      const face = section('pockets', 10, 28, (x, v) => fly(x, v))
      for (const [j, line] of face.entries())
        for (const [i, v] of line.entries()) {
          b.uv[2 * v.id] = 2.1 + i * 0.0033
          b.uv[2 * v.id + 1] = j * 0.0054
          b.occlusion[v.id] = min(0.97, 0.35 + 0.57 * bell((i - 3) / 2.2) + 0.19 * bell((j - 25) / 4))
        }
      for (const edge of [0.77, 1]) welt(32, (v, q, w) => fly(edge + q * 0.03, v, w), 4.5, 0.84)
      welt(32, (x, q, w) => fly(0.044 + q * 0.035, x, w), 5, 1.45)
      button(P, 0.012, H(0, 0), 0.0075, 2.6)
    }
    welt(32, (x, q, w) => P(1 + x, 134 + q + 27 * x, w), 4.5, 1.38)
    welt(32, (x, q, w) => P(1 + x, 140 + q + 27 * x, w), 3, 1.05)
    const back = (x: number, v: number, w = 0): Vector3 =>
      P(
        1.16 + 0.64 * x + 0.057 * v,
        167 + 8 * x + v * (151 - 29 * abs(2 * x - 1)),
        1.9 + 2.3 * sin(PI * x) * sin(PI * v) + w,
      )
    const seat = section('pockets', 26, 23, (u, v) => back(u, v))
    for (const [j, line] of seat.entries())
      for (const [i, v] of line.entries()) {
        // Keep the measured grain scale, marking the back patch separately
        // from the bellows so its pressed double edges wear independently.
        b.uv[2 * v.id] += 3
        b.occlusion[v.id] = min(0.97, 0.53 + 0.34 * bell((j - 3) / 1.06) + 0.28 * bell((min(i, 26 - i) - 2) / 1.02))
      }
    for (const edge of [0.018, 0.982]) {
      welt(26, (x, q, l) => back(x, edge + q * 0.008, l), 4, 0.4)
      welt(23, (v, q, l) => back(edge + q * 0.007, v, l), 4, 0.4)
      welt(23, (v, q, l) => back(0.04 + 0.92 * edge + q * 0.007, v, l), 3, 0.4)
    }
    welt(26, (x, q, l) => back(x, 0.091 + q * 0.008, l), 3, 0.54)
    // Outer felled seam and a deep turned-up hem with a shadowed return.
    section('seams', 5, 151, (x, v) => P(0.984 + 0.032 * x, row(1, 8 + 151 * v), 0.72 + 0.67 * sin(PI * x)))
    for (const edge of [0.991, 1.009]) {
      welt(142, (v, q, l) => P(edge + q * 0.003, row(edge, 8 + 151 * v), l), 2.38, 1.24)
    }
    const rim = section('seams', 86, 8, (u, v) => P(2 * u, hem(2 * u) - 15 + 15 * v, 1.15 + 0.88 * sin(v * PI)))
    for (const [j, line] of rim.entries())
      for (const v of line) {
        b.uv[2 * v.id + 1] = 2 + j * 0.00188
        b.occlusion[v.id] = 0.11 + 0.46 * bell((j - 1) / 1.1)
      }
    section('seams', 68, 4, (u, v) => P(2 * u, hem(2 * u) + 1.6 * sin(v * PI), 1.3 - 3.85 * v))
    for (const h of [13, 3]) welt(86, (u, q, l) => P(2 * u, hem(2 * u) - h + q, l), 2.3, 1.8)
    cargoPockets({b, P, section, button, welt, sign, mm: waist.mm, ease: max(0, min(36, ease))})
    // Return the scooped hip opening into the shadowed pocket bag.
    const turn = section('pockets', 32, 4, (x, v) => roll(x, -2.45 - 0.91 * sin(PI * v), 2.87 - 4.7 * v))
    for (const [j, line] of turn.entries()) for (const v of line) b.occlusion[v.id] = 0.38 + 0.14 * j
    welt(38, (v, q, l) => P(1.988 + 0.004 * q, 158 + 192 * v, l), 4.8, 1.1)
    if (sign > 0) {
      const closure = (x: number, v: number, l = 0): Vector3 => {
        const w = smooth(v / 0.07) * smooth((1 - v) / 0.21)
        const u = 0.002 + 0.068 * (x - 0.19) * (0.075 + 0.925 * w) + 0.003 * sin(7 * v)
        const tuck = 0.77 * sin(21 * v + 4 * x) + 1.13 * bell((v - 0.36) / 0.08)
        const crown = 3.6 + tuck + 3.85 * bell((x - 0.3) / 0.29) + 1.32 * bell((x - 0.84) / 0.19)
        return P(u, 174 + 148 * v, 1.95 + l + w * crown)
      }
      const overlap = section('pockets', 12, 36, (x, v) => closure(x, v))
      for (const [j, line] of overlap.entries())
        for (const [i, v] of line.entries()) {
          b.uv[2 * v.id] = 2.2 + i * 0.00156
          b.uv[2 * v.id + 1] = j * 0.0041
          b.occlusion[v.id] = 0.22 + 0.52 * bell((i - 11) / 1.85) + 0.19 * bell((j - 22) / 5)
        }
      for (const x of [0, 1]) {
        const fold = section('pockets', 36, 6, (v, t) => closure(x + (x ? 1 : -1) * 0.076 * sin(t * PI), v, -5.65 * t))
        for (const [j, line] of fold.entries()) for (const v of line) b.occlusion[v.id] = 0.25 + 0.108 * j
      }
      welt(38, (v, q, l) => closure(0.18 + 0.048 * q, v, l), 2.9, 0.28)
      welt(38, (v, q, l) => closure(0.79 + 0.052 * q, v, l), 3.8, 0.38)
      welt(12, (v, q, l) => closure(v, 0.646 + 0.007 * q, l), 3.3, 0.55)
      welt(18, (v, q, l) => P(0.002 + 0.0034 * q, 311 + 47 * v, l), 3.9, 2)
    }
  }
}

// Wide cuffs approach the midline, where a nearest-body lattice may pick
// the opposite leg. Follow each leg from its own knee down instead. Blend
// over the knee and match the boot collar's rotation around the ankle.
export function pose(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
): void {
  // Each leg starts with its main panel. The centre plane alone cannot
  // identify the correct side when an unusually wide cuff crosses it.
  const split = cut.regions.indexOf('whole', cut.regions.indexOf('waistband')) * 3
  for (const side of ['l', 'r'] as const) {
    const start = side === 'l' ? split : 0,
      end = side === 'l' ? positions.length : split
    poseSide(cut, ref, frame, body, positions, side, start, end)
  }
}
