// Classic trousers, drafted from the wearer's waist, seat, thigh, calf and inseam. The cut is sized
// like a sewing pattern (rise, ease, opening), but drapes by construction, so it needs no cloth bake.
import {Quaternion, Vector3} from 'three'
import type {
  GridPanel,
  NightBody,
  NightBuilder,
  NightCut,
  NightFrame,
  NightItem,
  SurfacePoint,
} from '../../types/night-outerwear.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {bell, crease, grid, mix, settle, smooth} from '../sand-finish.ts'
import {poseSide} from './cargo-waist.ts'
import {legSection, measureTrousers, profile, trouserRanges, trouserSettings, turn} from './trouser-block.ts'

const {PI, abs, cos, exp, max, min, sin, sqrt} = Math
const cloth = {
  fabric: 'woven',
  color: '#38383a',
  material: {roughness: 0.81, weaveContrast: 0.06},
  physical: {weight: 260, bend: 62, warp: 94, weft: 90, shear: 70, damping: 43},
}
const start = Object.fromEntries(Object.entries(trouserRanges).map(([key, [, , value]]) => [key, value]))
export const regions = {
  whole: {...cloth, name: 'Whole', fit: start},
  waistband: {...cloth, name: 'Waistband and loops'},
  pockets: {...cloth, name: 'Pocket welts', color: '#333335'},
  stitches: {name: 'Topstitch', fabric: 'woven', color: '#2b2b2d', material: {roughness: 0.85}},
  buttons: {name: 'Buttons', fabric: 'leather', color: '#1d1a18', material: {roughness: 0.36, weaveContrast: 0}},
}

const cols = 88,
  seat = 46,
  leg = 104,
  band = 36

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = trouserSettings(item.regions.whole.fit)
  const m = measureTrousers(body, frame),
    s = m.scale
  const top = m.hip + 92 * s + fit.waistHeight
  const rise = top - m.fork + 24 * s
  const knee = top - m.knee
  const bottom = rise + ((m.fork - 24 * s - m.ankle + 9 * s) * fit.length) / 100
  const widest = m.section(m.hip - 22 * s, false)
  const cz = widest.z
  const waist = profile(
    40,
    12,
    32,
    (h, a) =>
      m.section(top - h, false).reach(0, cz, sin(a), cos(a)) +
      mix(5, 9, smooth((h - 20) / 90)) +
      5 * smooth((h - 90) / 90),
    a => mix(0.14, 0.24, smooth((a - 1.2) / 1.2)),
  )
  // Around one leg from the inseam, over the front crease and the outseam, to the back crease.
  const drafted = (h: number) =>
    h < knee
      ? mix(m.thigh + fit.thighEase, m.calf + fit.kneeEase, max(0, (h - rise) / (knee - rise)))
      : mix(m.calf + fit.kneeEase, fit.hem, (h - knee) / (bottom - knee))
  // Ease the corners of the draft at the fork and the knee.
  const opening = (h: number) => [-90, -60, -30, 0, 30, 60, 90].reduce((sum, d) => sum + drafted(h + d), 0) / 7
  const sections = new Map<number, ReturnType<typeof m.section>>()
  const slice = (y: number) => {
    const k = Math.round(y / 8)
    let found = sections.get(k)
    if (!found) sections.set(k, (found = m.section(k * 8, true)))
    return found
  }
  const centre = (h: number) => {
    const y = top - h,
      down = smooth((h - rise) / (knee - rise))
    const {rx, rz} = legSection(opening(h), mix(0.93, 0.88, down))
    const z = m.axis(y, 'z') + mix(4, -4, down) * s + 9 * smooth((h - bottom + 190) / 150)
    return {rx, rz, x: max(rx + 3, m.axis(y, 'x')), z}
  }
  const shaft = 170
  const around = (h: number, t: number): [number, number] => {
    const c = centre(h),
      [ex, ez] = turn(t, c.rx, c.rz),
      r = Math.hypot(ex, ez),
      dx = ex / r,
      dz = ez / r
    // The cloth hangs clear of the leg, and of the shoe that will go under it. A laced boot stands
    // off most over the instep, its pull loop off the calf. Above the shaft the leg falls straight.
    const up = (top - h - m.ankle) / s,
      face = sin(t),
      boot = up > shaft ? top - m.ankle - shaft * s : h
    const stand =
      face > 0 ? mix(0.85, 2.35, face ** 0.36) * mix(0.45, 1, smooth((190 - up) / 90)) : mix(0.85, 1.4, -face)
    const b = up > shaft ? centre(boot) : c
    const shoe = fit.shoe * stand * s - 0.16 * (h < boot ? boot - h : 0)
    const need = 6 + max(slice(top - h).reach(c.x, c.z, dx, dz), slice(top - boot).reach(b.x, b.z, dx, dz) + shoe)
    const room = r + 0.5 * (need - r + sqrt((need - r) ** 2 + 64)) - 2
    return [max(1.5, c.x + dx * room), c.z + dz * room]
  }
  const pleats = (u: number, h: number) => fit.pleat * 0.3 * bell((u - 0.52) / 0.3) * smooth((h - band) / 90)
  const surface = (u: number, h: number): Vector3 => {
    const t = u * PI,
      a = t / 2,
      inner = min(u, 2 - u)
    const r = waist(h, a) + pleats(u, h)
    const px = sin(a) * r,
      pz = cz + cos(a) * r
    if (h <= rise * 0.3) return new Vector3(px, top - h, pz)
    // The centre seam turns under the body in a quarter circle. The side runs straight into the leg.
    const seam = smooth(1 - inner / 0.42)
    const from = rise - mix(165, 135, seam) * s,
      d = max(0, min(1, (h - from) / (rise - from)))
    const w = mix(smooth(d), 1 - sqrt(1 - d * d), seam)
    const [lx, lz] = around(h, t)
    // Both halves of the fork close on the centre plane.
    const open = mix(smooth((1 - cos(t)) / 0.5), 1, smooth((h - rise) / (70 * s)))
    return new Vector3(mix(px, lx * open, w), top - h, mix(pz, lz, w))
  }
  const depth = (row: number) =>
    row <= seat
      ? rise * mix(row / seat, sin((PI / 2) * (row / seat)), 0.65)
      : mix(rise, bottom, (row - seat) / leg - 0.09 * sin((2 * PI * (row - seat)) / leg))
  // The hem is cut to rise over the instep and drop at the heel.
  const lifted = (h: number, t: number) =>
    h - (max(0, sin(t)) * 24 - 5) * smooth((h - bottom + 120) / 120) * (h > rise ? 1 : 0)

  const panels = [-1, 1].map(sign => {
    const panel = grid(
      b,
      'whole',
      cols,
      seat + leg,
      (x, _, i, row) => {
        const u = 2 * x,
          h = depth(row),
          v = surface(u, h)
        v.y = top - lifted(h, u * PI)
        if (h <= rise && (i === 0 || i === cols)) v.x = 0
        v.x *= sign
        return v.multiplyScalar(0.001)
      },
      sign === 1,
    )
    panel.fold = (x, v) => fold(2 * x, depth(v * (seat + leg)), sign)
    return panel
  })
  function fold(u: number, h: number, sign: number): number {
    const t = u * PI,
      face = sin(t),
      down = h - rise
    const pressed = fit.press * 0.01
    // Creases start under the pocket in front and below the seat behind.
    const edge =
      pressed *
      (3.4 * exp(-abs(u - 0.5) / 0.035) * smooth((h - rise * 0.55) / 90) +
        3 * exp(-abs(u - 1.5) / 0.035) * smooth(down / 110))
    // A knife pleat steps up on the side of the fly and dies out into the crease.
    const across = (u - 0.5) * 190
    const pleat =
      across > -1 ? fit.pleat * 0.2 * exp(-across / 16) * smooth((h - band + 8) / 10) * smooth((190 - h) / 130) : 0
    // The front rests on the shoe and buckles above it, more on a long leg.
    const rest = fit.break + 0.9 * max(0, fit.length - 100)
    const above = bottom - h
    const buckle =
      rest *
      max(0, face) ** 0.7 *
      (0.9 * bell((above - 62 - 9 * cos(t)) / 17) - 0.3 * bell((above - 36 - 7 * cos(t)) / 12))
    const heel = rest * 0.35 * max(0, -face) * bell((above - 80 + 14 * sign * cos(t)) / 30)
    // Soft pulls: from the fork over the thigh, under the seat and behind the knee.
    const pull = down + 90 * u + sign * 5
    const lap = bell((u - 0.27) / 0.2) * (2.8 * crease((pull - 12) / 13) + 2.2 * crease((pull - 48) / 15))
    const under =
      bell((u - 1.6) / 0.24) * (1.8 * crease((down - 26 + 40 * abs(u - 1.6)) / 16) + crease((down - 66) / 14))
    const back = bell((u - 1.5) / 0.3) * (1.6 * crease((h - knee + 20 * cos(t)) / 14) + crease((h - knee - 38) / 16))
    const drape =
      smooth(down / 200) *
      smooth((above - 40) / 90) *
      (1.9 * sin(3 * t + 0.006 * h + sign) + 1.1 * sin(5 * t - 0.009 * h))
    return edge + pleat + buckle + heel + lap + under + back + drape
  }
  settle(b, panels, bodyColliders(body, frame)[0].tree, 0.0065)
  for (const [k, sign] of [-1, 1].entries()) trim(b, panels[k], sign, depth, {rise, bottom, pleat: fit.pleat})
}

type Trim = {rise: number; bottom: number; pleat: number}
// Pieces sewn onto the finished surface, at `u` around the leg and `h` mm below the waist.
function trim(b: NightBuilder, panel: GridPanel, sign: number, depth: (row: number) => number, size: Trim): void {
  const {rise, bottom, pleat} = size
  const row = (h: number) => {
    let low = 0,
      high = panel.length - 1
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (depth(mid) > h) high = mid
      else low = mid
    }
    return low + max(0, min(1, (h - depth(low)) / (depth(high) - depth(low))))
  }
  const on = (u: number, h: number, lift = 0): SurfacePoint => {
    const y = row(h),
      j = min(panel.length - 2, Math.floor(y)),
      x = max(0, min(1, u / 2)) * cols,
      i = min(cols - 1, Math.floor(x))
    const read = (key: 'p' | 'normal') =>
      panel[j][i][key]
        .clone()
        .lerp(panel[j][i + 1][key], x - i)
        .lerp(panel[j + 1][i][key].clone().lerp(panel[j + 1][i + 1][key], x - i), y - j)
    const normal = read('normal').normalize()
    return {p: read('p').addScaledVector(normal, lift * 0.001), normal}
  }
  type Place = readonly [u: number, h: number, lift: number, shade?: number]
  const patch = (name: string, n: number, k: number, place: (x: number, y: number, j: number) => Place) => {
    const shades: number[] = []
    const rows = grid(
      b,
      name,
      n,
      k,
      (x, y, _, j) => {
        const [u, h, lift, shade = 0] = place(x, y, j)
        shades.push(shade)
        return on(u, h, lift).p
      },
      sign === 1,
    )
    rows.flat().forEach((v, i) => (b.occlusion[v.id] = shades[i]))
  }
  // Millimetres to turns of the leg, near the waist and hip.
  const wide = on(0.5, 90).p.distanceTo(on(0.6, 90).p) * 10000
  const mm = (d: number) => d / wide
  // A line of cloth or thread along a path, raised in the middle and dark at both edges.
  const line = (
    name: string,
    n: number,
    path: (x: number) => readonly [u: number, h: number],
    width: number,
    lift: number,
    [edge, crown]: readonly [number, number],
  ) => {
    const ridge = [-0.35, 0.8, 1, 0.8, -0.35]
    patch(name, n, 4, (x, y, j) => {
      const [u, h] = path(x),
        [u0, h0] = path(max(0, x - 0.01)),
        [u1, h1] = path(min(1, x + 0.01))
      const du = (u1 - u0) * wide,
        dh = h1 - h0,
        length = Math.hypot(du, dh) || 1,
        side = (y - 0.5) * width
      return [u - mm((dh / length) * side), h + (du / length) * side, lift * ridge[j], j % 4 ? crown : edge]
    })
  }

  // The band is folded over its top edge and closes with a button at the front.
  const turned = [
    [30, -1.6, 0.8],
    [3, -1.5, 0.6],
    [-0.6, -0.4, 0.3],
    [-0.6, 1.2, 0.05],
    [1, 2.1, 0],
    [band * 0.5, 2.1, 0],
    [band - 2, 2, 0.05],
    [band - 0.3, 1.2, 0.35],
    [band + 0.3, -0.6, 0.7],
  ] as const
  patch('waistband', cols, turned.length - 1, (x, _, j) => [2 * x, max(0, turned[j][0]), turned[j][1], turned[j][2]])
  for (const u of sign > 0 ? [0.44, 1.12, 1.93] : [0.44, 1.12]) {
    const w = mm(10),
      loop = [
        [-0.5, 0],
        [1, 3.6],
        [5, 5.4],
        [band - 4, 5.4],
        [band + 5, 4],
        [band + 8, 0],
      ] as const
    patch('waistband', 6, loop.length - 1, (x, _, j) => {
      const rim = x === 0 || x === 1
      return [u + (x - 0.5) * w, max(0, loop[j][0]), rim ? 1.4 : loop[j][1], rim ? 0.55 : j > 3 ? 0.25 : 0.06]
    })
  }

  // The fly laps to one side, with a curved row of stitches.
  if (sign > 0) {
    const low = min(rise * 0.62, 178)
    line('whole', 30, x => [mm(1.6), mix(band, low, x)], 3.4, 1.3, [0.75, 0.12])
    line(
      'stitches',
      40,
      x => {
        const t = smooth((x - 0.62) / 0.38)
        return [mm(mix(36, 3, t ** 1.4)), mix(band, low - 4, min(1, x * 1.12)) + 6 * t]
      },
      1,
      0.7,
      [0.5, 0.25],
    )
    disc(b, on(mm(20), band * 0.5, 2.2), 8)
  }
  // Slant pockets run from the band to the outseam.
  const slant = (x: number) => [mix(0.72, 0.985, x ** 1.25), mix(band - 1, band + 152, x)] as const
  line('pockets', 34, slant, 4.4, 1.2, [0.7, 0.05])
  line('stitches', 34, x => [slant(x)[0] - mm(7), slant(x)[1]], 0.9, 0.7, [0.45, 0.25])
  // Two narrow jets and a button on each back pocket, under the point of the dart.
  const pocket = band + 62
  line('whole', 12, x => [1.5, mix(band, pocket - 8, x)], 1.6, 0.25, [0.6, 0.5])
  for (const [h, shade] of [
    [pocket - 3, 0.05],
    [pocket + 3, 0.1],
  ] as const)
    line('pockets', 24, x => [1.5 + mm((x - 0.5) * 128), h], 5.4, 1.6, [0.8, shade])
  disc(b, on(1.5, pocket + 17, 0.6), 7)

  // Seams: down the side, behind the centre and at the mouth of a pleat.
  line('whole', 120, x => [1, mix(band, bottom - 1, x)], 1.5, 0.22, [0.45, 0.45])
  if (pleat > 0) line('whole', 14, x => [0.5 - mm(1), mix(band, band + 70, x)], 1.8, 0.3, [0.85, 0.7])
  // The hem is turned up inside and leaves no stitches on the face.
  const hem: (readonly [h: number, lift: number, shade: number])[] = [
    [0, 0.25, 0.1],
    [-0.2, -0.9, 0.4],
    ...Array.from({length: 9}, (_, j) => [-1 - 4 * j, -2.4, 0.6 + 0.025 * j] as const),
  ]
  patch('whole', cols, hem.length - 1, (x, _, j) => [2 * x, bottom + hem[j][0], hem[j][1], hem[j][2]])
}

// A shallow horn button with a raised rim.
function disc(b: NightBuilder, {p, normal}: SurfacePoint, radius: number): void {
  const across = new Vector3(0, 1, 0).cross(normal).normalize(),
    up = normal.clone().cross(across)
  const shape = [
    [1, -0.8, 0.6],
    [1, 1.6, 0.1],
    [0.9, 2.3, 0],
    [0.78, 2.2, 0.05],
    [0.68, 1.6, 0.35],
    [0.3, 1.5, 0.15],
    [0.01, 1.5, 0.15],
  ] as const
  const rows = grid(b, 'buttons', 20, shape.length - 1, (x, _, i, j) => {
    const [r, h] = shape[j],
      a = x * 2 * PI
    return p
      .clone()
      .addScaledVector(across, r * radius * 0.001 * cos(a))
      .addScaledVector(up, r * radius * 0.001 * sin(a))
      .addScaledVector(normal, h * 0.001)
  })
  for (const [j, row] of rows.entries()) for (const v of row) b.occlusion[v.id] = shape[j][2]
}

// Each leg follows its own knee, as the cargo trousers do. The panels and then the trim are cut right
// leg first, so four runs of vertices cover both sides.
export function pose(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
): void {
  const panel = 3 * (cols + 1) * (seat + leg + 1)
  const held = positions.slice()
  let split = 2 * panel
  while (split < positions.length && cut.positions[split] < 1e-3) split += 3
  poseSide(cut, ref, frame, body, positions, 'r', 0, panel)
  poseSide(cut, ref, frame, body, positions, 'l', panel, 2 * panel)
  poseSide(cut, ref, frame, body, positions, 'r', 2 * panel, split)
  poseSide(cut, ref, frame, body, positions, 'l', split, positions.length)
  // Between the knee and the fork the inside of one leg may lie nearest to the other. Turn each leg
  // with its own thigh there too, and let go at the fork, where both halves share a seam.
  const fork = cut.positions[3 * seat * (cols + 1) + 1]
  for (const [side, ranges] of [
    ['r', [0, panel, 2 * panel, split]],
    ['l', [panel, 2 * panel, split, positions.length]],
  ] as const) {
    const thigh = body.jointNames.indexOf('thigh_' + side),
      calf = body.jointNames.indexOf('calf_' + side)
    const hip = new Vector3().fromArray(ref.joints, 3 * thigh),
      moved = new Vector3().fromArray(frame.joints, 3 * thigh),
      knee = ref.joints[3 * calf + 1]
    const turned = new Quaternion()
      .fromArray(frame.rotations, 4 * thigh)
      .multiply(new Quaternion().fromArray(ref.rotations, 4 * thigh).invert())
    const p = new Vector3(),
      from = new Vector3()
    for (const start of [0, 2])
      for (let i = ranges[start]; i < ranges[start + 1]; i += 3) {
        const y = cut.positions[i + 1]
        if (y < knee + 0.112) continue
        p.fromArray(cut.positions, i).sub(hip).applyQuaternion(turned).add(moved)
        from
          .fromArray(held, i)
          .lerp(p, smooth((fork + 0.008 - y) / 0.07))
          .toArray(positions, i)
      }
  }
}
