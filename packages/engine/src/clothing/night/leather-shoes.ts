// Leather shoes on the last of the boots: penny loafers, plain-toe lace-ups, heeled ankle boots and a
// plain low sneaker. A shoe is drafted once in millimetres, x outwards, y up from the ground and z to
// the toe, and then sized to each foot.
import {Vector3} from 'three'
import type {NightBody, NightBuilder, NightCut, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {jacketBuilder} from '../jacket-builder.ts'
import {bell, mix, smooth} from '../sand-finish.ts'
import {section, sizing} from './boots.ts'
import {posePair} from './highTops-pose.ts'

const {PI, abs, cos, max, min, sin} = Math
const vec = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)

export interface ShoeStyle {
  /** Height of the opening at an angle: 0 at the instep, PI behind. */
  rim(angle: number): number
  /** Thickness of the sole under the ball, height of the heel, and how far the sole stands out. */
  sole: {ball: number; heel: number; lip: number}
  /** A flat cup of rubber instead of a sole with a heel. */
  cup?: boolean
  /** How much of the bend of the ankle the opening takes. */
  give: number
  details(shoe: Last): void
}
export interface Last {
  b: NightBuilder
  style: ShoeStyle
  welt(z: number): number
  /** On the leather, `lift` mm off it. */
  seat(angle: number, height: number, lift?: number): Vector3
  /** The height at which the leather at an angle passes a distance from the ankle. */
  heightAt(angle: number, z: number): number
  sheet(
    region: string,
    cols: number,
    rows: number,
    at: (u: number, v: number, i: number, j: number) => Vector3,
    reverse?: boolean,
    shade?: (u: number, v: number, i: number, j: number) => number,
  ): void
  pipe(region: string, path: (u: number) => Vector3, radius: number, count: number): void
  thread(path: (u: number) => Vector3, count: number): void
}

const leather = (name: string, color: string, roughness: number) => ({
  name,
  fabric: 'leather',
  color,
  material: {roughness, weaveTiling: 8, weaveContrast: 0.1, weaveNormalStrength: 0.16},
})
export const shoeRegions = (
  color: string,
  sole: string,
  {gloss = 0.42, laces = color}: {gloss?: number; laces?: string} = {},
) => ({
  whole: {...leather('Whole', color, gloss), fit: {height: 50, ease: 0}},
  upper: leather('Leather', color, gloss),
  details: leather('Straps and facings', color, gloss),
  lining: leather('Lining', '#3a332d', 0.8),
  sole: {
    name: 'Sole and heel',
    fabric: 'woven',
    color: sole,
    material: {roughness: 0.62, weaveContrast: 0, weaveNormalStrength: 0},
  },
  stitches: {name: 'Stitching', fabric: 'woven', color, material: {roughness: 0.7, weaveContrast: 0}},
  laces: {name: 'Laces', fabric: 'woven', color: laces, material: {roughness: 0.85, weaveContrast: 0.1}},
})

/** The foot reaches down to 0 inside the sole, so the ground lies a little below it. */
const UNDERFOOT = -1.5

function draft(b: NightBuilder, style: ShoeStyle, height: number, ease: number): void {
  const {sole} = style,
    raise = (height - 50) * 0.3,
    slack = max(-1.5, min(8, ease * 0.3))
  // The top of the sole: level under the ball, rising to the heel, with a little spring at the toe.
  const welt = (z: number) =>
    sole.ball +
    5 * smooth((z - 120) / 75) ** 2 +
    (style.cup ? 0 : (sole.heel - sole.ball) * (1 - smooth((z + 18) / 92)))
  const surface = (t: number, h: number, lift = 0): Vector3 => {
    const [, front, back, width, ball, shift] = section(max(-6, min(296, h)))
    const x = sin(t),
      z = cos(t),
      foot = 1 - smooth((h - 25) / 55),
      out = lift + slack * smooth((h - 40) / 40)
    const toe = 15 * smooth((z - 0.45) / 0.5),
      heel = 5 * smooth((0.18 - z) / 0.56) * (1 - smooth((h - 4) / 40))
    const waist = smooth((z + 0.14) / 0.3) * (1 - smooth((z - 0.35) / 0.4)) * (1 - smooth((h - 20) / 26))
    const breadth =
      width +
      ball * smooth((z + 0.28) / 0.74) +
      foot * (19 * z * z - 1.2 * z - toe - heel) -
      waist * (x < 0 ? 3.6 : 0.5)
    const reach =
      5 * (1 - smooth((h - 16) / 28)) * smooth((z - 0.5) / 0.5) - 2.4 * bell((h - 28) / 10) * smooth((z - 0.67) / 0.33)
    const hollow = 3 * smooth((-z - 0.24) / 0.66) * bell((h - 112) / 26)
    // The last of the boots is long and blunt: a shoe ends closer to the toes, and lies lower over them.
    const long = mix(back, front, (z + 1) / 2) + z * out + reach + hollow,
      ahead = smooth((long - 96) / 80),
      depth = long - 9 * ahead
    const crown = 0.2 * ahead * max(0, min(h, 60) - 12)
    const y =
      h +
      9 * (1 - smooth((h - 12) / 41)) * smooth((depth - 116) / 73) +
      5 * smooth((depth - 79) / 64) * smooth((h + 6) / 23) -
      crown
    return vec(shift - 8 * foot * smooth((z - 0.44) / 0.56) + x * (breadth + out), y, depth)
  }
  const seat = (t: number, h: number, lift = 0): Vector3 => {
    if (!lift) return surface(t, h)
    const across = surface(t + 0.004, h).sub(surface(t - 0.004, h)),
      along = surface(t, h + 0.1).sub(surface(t, h - 0.1))
    return surface(t, h).addScaledVector(across.cross(along).normalize(), lift)
  }
  const sheet: Last['sheet'] = (region, cols, rows, at, reverse = false, shade) => {
    const points: Vector3[] = []
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const p = at(i / cols, j / rows, i, j),
          k = points.length
        const id = b.vertex(
          region,
          p,
          i ? b.uv[2 * (b.regions.length - 1)] + p.distanceTo(points[k - 1]) : 0,
          j ? b.uv[2 * (b.regions.length - cols - 1) + 1] + p.distanceTo(points[k - cols - 1]) : 0,
        )
        b.occlusion[id] = shade?.(i / cols, j / rows, i, j) ?? 0
        points.push(p)
        if (!i || !j) continue
        const a = id - cols - 2
        if (reverse) b.quad(a, id - 1, id, a + 1)
        else b.quad(a, a + 1, id, id - 1)
      }
  }
  const pipe: Last['pipe'] = (region, path, radius, count) => {
    const points = Array.from({length: count + 1}, (_, i) => path(i / count))
    let before: Vector3 | undefined
    const rings = points.map((p, i) => {
      const along = points[min(count, i + 1)]
        .clone()
        .sub(points[max(0, i - 1)])
        .normalize()
      const y = vec()
          .crossVectors(along, before ?? (abs(along.y) < 0.95 ? vec(0, 1) : vec(1)))
          .normalize(),
        x = (before = vec().crossVectors(y, along))
      return {p, x, y}
    })
    sheet(region, 6, count, (u, _, _i, j) =>
      rings[j].p
        .clone()
        .addScaledVector(rings[j].x, radius * cos(2 * PI * u))
        .addScaledVector(rings[j].y, radius * sin(2 * PI * u)),
    )
  }
  const shoe: Last = {
    b,
    style,
    welt,
    seat,
    heightAt(t, z) {
      let low = -5,
        high = 200
      for (let i = 0; i < 24; i++) {
        const mid = (low + high) / 2
        if (surface(t, mid).z > z) low = mid
        else high = mid
      }
      return low
    },
    sheet,
    pipe,
    thread: (path, count) => {
      // Each stitch dips at both ends.
      for (let i = 0; i < count; i++) pipe('stitches', u => path((i + 0.14 + 0.72 * u) / count), 0.38, 2)
    },
  }
  const top = (t: number) => style.rim(abs(t)) + raise
  const low = (t: number) => {
    let h = 6
    for (let i = 0; i < 6; i++) h += 0.8 * (welt(surface(t, h).z) - surface(t, h).y)
    return h - 0.5
  }
  sheet(
    'upper',
    92,
    54,
    (u, v) => {
      const t = (2 * u - 1) * PI
      return seat(t, mix(low(t), top(t), v ** 1.4))
    },
    false,
    (_, v) => 0.7 * (1 - smooth(v / 0.07)),
  )
  // The opening is bound, and the lining goes down inside.
  sheet(
    'lining',
    92,
    10,
    (u, _, _i, j) => {
      const t = (2 * u - 1) * PI
      return seat(
        t,
        top(t) + [0, 0.9, 0.8, -1, -4, -8, -12, -16, -20, -23, -26][j],
        [0, -0.5, -1.6, -2.2, -2.6, -3, -3.2, -3.4, -3.6, -3.8, -4][j],
      )
    },
    false,
    (_, _v, _i, j) => [0, 0, 0.1, 0.35, 0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.8][j],
  )

  // The sole, around its edge from the top to the ground.
  const breast = 2
  const edge = (t: number, d: number) => {
    const p = surface(t, low(t) + 0.5, d)
    p.y = welt(p.z)
    return p
  }
  const ground = (z: number) =>
    UNDERFOOT +
    (style.cup ? 0 : z < breast ? 0 : max(0, welt(z) - sole.ball - 5 * smooth((z - 120) / 75) ** 2)) +
    (z > 120 ? 5 * smooth((z - 130) / 70) ** 2 : 0)
  const wall = [
    [-1.5, 0, 0.6],
    [sole.lip - 0.8, 0.3, 0.35],
    [sole.lip, -0.8, 0],
    [sole.lip, -0.5 * sole.ball, 0],
    [sole.lip, -sole.ball + 0.8, 0.05],
    [sole.lip - 0.5, -sole.ball - 0.3, 0.5],
  ] as const
  const angles = Array.from({length: 145}, (_, i) => (i / 144) * 2 * PI)
  const body = (t: number, j: number): Vector3 => {
    if (j < wall.length) {
      const p = edge(t, wall[j][0])
      p.y = max(ground(p.z), p.y + wall[j][1])
      return p
    }
    // Below the sole stands the heel, a little narrower at the ground.
    const k = (j - wall.length + 1) / 4,
      p = edge(t, sole.lip - 0.4 - (style.cup ? 0 : 2.6 * k)),
      from = p.y - sole.ball
    p.y = max(UNDERFOOT, mix(from, ground(p.z), k))
    if (ground(p.z) > UNDERFOOT) p.y = max(p.y, ground(p.z))
    return p
  }
  const rows = wall.length + 3
  sheet(
    'sole',
    144,
    rows,
    (_, _v, i, j) => body(angles[i], j),
    true,
    (_, _v, _i, j) => wall[j]?.[2] ?? 0.05,
  )
  sheet(
    'sole',
    72,
    2,
    (u, v) => body(PI * u, rows).lerp(body(2 * PI - PI * u, rows), v),
    true,
    () => 0.6,
  )
  // Under the arch a recessed wall and floor in full shade stand for the hollow, and hide the foot.
  if (!style.cup) {
    const inner = (t: number) => edge(t, -2.5).setY(UNDERFOOT)
    sheet(
      'sole',
      144,
      1,
      (_, _v, i, j) => {
        const p = edge(angles[i], -2.5)
        return p.setY(j ? UNDERFOOT : p.y - sole.ball + 1)
      },
      true,
      () => 1,
    )
    sheet(
      'sole',
      72,
      2,
      (u, v) => inner(PI * u).lerp(inner(2 * PI - PI * u), v),
      true,
      () => 1,
    )
  }
  style.details(shoe)
}

/** Laces across an open front, with a bow. */
export function laceUp({seat, pipe}: Last, heights: readonly number[], half: number): void {
  for (const h of heights) {
    pipe('laces', u => seat(mix(-half, half, u), h + 2.2 * (u - 0.5), 2.6 + 1.2 * sin(PI * u)), 1.35, 10)
    pipe('laces', u => seat(mix(half, -half, u), h + 3 + 2.2 * (u - 0.5), 2.2 + 1.2 * sin(PI * u)), 1.35, 10)
    for (const side of [-1, 1])
      pipe('details', u => seat(side * half + 0.045 * cos(2 * PI * u), h + 1.6 + 2.1 * sin(2 * PI * u), 2), 0.6, 10)
  }
  const top = heights[heights.length - 1] + 4,
    knot = seat(0, top - 5, 4.4)
  for (const side of [-1, 1]) {
    pipe(
      'laces',
      u => {
        const a = PI * u
        return knot
          .clone()
          .add(vec(side * (23 * sin(a) + 3 * u), -15 * smooth(u * 1.1) + 3.5 * sin(2 * a), 8 * sin(a) + 7 * u))
      },
      1.3,
      22,
    )
    pipe('laces', u => knot.clone().add(vec(side * (4 + 15 * u), -17 * u ** 1.4, 3 + 13 * u)), 1.3, 14)
  }
  pipe('laces', u => knot.clone().add(vec(mix(-4, 4, u), 0, 1.6)), 2.6, 5)
}

/** The leather sides sewn over the tongue and the vamp, open in front. */
export function quarters({sheet, seat, thread, style}: Last, open: number, foot: number, raise = 0): void {
  const top = (t: number) => style.rim(abs(t)) + raise
  for (const side of [1, -1]) {
    const from = (v: number) => mix(foot, open, smooth(v * 1.25) ** 0.8)
    const at = (u: number, v: number, lift: number) => {
      const t = mix(from(v), PI - 0.001, u)
      return seat(side * t, mix(12 + 30 * (1 - u) ** 2, min(top(open + 0.5 * u) + 1, top(t) - 0.6), v), lift)
    }
    const lifts = [0.1, 1.1, 1.4]
    sheet(
      'details',
      48,
      26,
      (u, v, i) => at(u, v, i < 3 ? lifts[i] : mix(1.4, 1.1, u)),
      side < 0,
      (_, _v, i) => (i === 0 ? 0.6 : 0),
    )
    thread(u => at(0.035, u, 1.6), 34)
    thread(u => at(0.06, u, 1.6), 34)
  }
}

/** Little, as the cut already makes room for the foot. More would press the layers of the wall together. */
export const shoeClearance = 0.0003
const cell = 0.012
/** Widens the shoe where the foot is broader. All layers of the wall move together, so none shows through. */
function makeRoom(points: Vector3[], linings: readonly boolean[], body: NightBody, frame: NightFrame): void {
  const {tree} = bodyColliders(body as Parameters<typeof bodyColliders>[0], frame)[0]
  const tight = new Map<string, {at: Vector3; push: Vector3; by: number}[]>()
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`
  const at = (v: number) => Math.floor(v / cell)
  for (const [i, p] of points.entries()) {
    if (!tree.closest(p.x, p.y, p.z, 0.03, null)) continue
    const by = (linings[i] ? 0.0008 : 0.0032) - (tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz)
    if (by <= 0) continue
    const name = key(at(p.x), at(p.y), at(p.z)),
      list = tight.get(name) ?? []
    list.push({at: p.clone(), push: vec(tree.nx, 0, tree.nz).multiplyScalar(by), by})
    tight.set(name, list)
  }
  if (!tight.size) return
  for (const p of points) {
    let most = 0,
      sum = 0
    const move = vec(),
      [x, y, z] = [at(p.x), at(p.y), at(p.z)]
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (let k = -1; k < 2; k++)
          for (const near of tight.get(key(x + i, y + j, z + k)) ?? []) {
            const share = 1 - smooth(near.at.distanceTo(p) / cell)
            if (share <= 0) continue
            most = max(most, near.by * smooth(share * 1.6))
            move.addScaledVector(near.push, share)
            sum += share
          }
    if (sum && move.lengthSq() > 1e-12) p.addScaledVector(move.normalize(), most)
  }
}

interface Pattern extends NightCut {
  shade: number[]
}
const patterns = new Map<string, {key: string; pattern: Pattern}>()
export const shoeCut =
  (style: ShoeStyle) =>
  (b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void => {
    const {height, ease} = item.regions.whole.fit as {height: number; ease: number},
      key = `${height}/${ease}`
    let cached = patterns.get(item.type)
    if (cached?.key !== key) {
      const local = jacketBuilder({}) as unknown as NightBuilder
      local.occlusion = []
      draft(local, style, height, ease)
      cached = {key, pattern: {...local.finish(), shade: local.occlusion}}
      patterns.set(item.type, cached)
    }
    const {positions, regions, uv, indices, shade} = cached.pattern,
      p = vec()
    for (const sign of [1, -1]) {
      const world = sizing(body, frame, sign),
        start = b.regions.length,
        points = regions.map((_, i) => world(p.fromArray(positions, i * 3)).clone())
      makeRoom(
        points,
        regions.map(name => name === 'lining'),
        body,
        frame,
      )
      for (let i = 0; i < regions.length; i++) {
        b.occlusion[start + i] = shade[i]
        b.vertex(regions[i], points[i], uv[2 * i] * 0.001, uv[2 * i + 1] * 0.001)
      }
      for (let i = 0; i < indices.length; i += 3) {
        const [a, c, d] = [indices[i], indices[i + 1], indices[i + 2]].map(k => start + k)
        if (sign > 0) b.tri(a, c, d)
        else b.tri(a, d, c)
      }
    }
  }
export const shoePose =
  ({give}: ShoeStyle) =>
  (cut: NightCut, ref: NightFrame, frame: NightFrame, body: NightBody, out: Float32Array): void =>
    posePair(cut, ref, frame, body, out, give)
