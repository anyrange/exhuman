// The body measurements and settings behind the classic trousers. Lengths are millimetres. Ease and
// the opening are circumferences of one leg, not the flat width of a folded trouser leg.
import type {
  BodySection,
  NightBody,
  NightFrame,
  TrouserFit,
  TrouserMeasures,
  TrouserProfile,
} from '../../types/night-outerwear.ts'

const {PI, abs, cos, hypot, max, min, sin} = Math
const clamp = (x: number, low: number, high: number) => max(low, min(high, x))

/** Lowest, highest and starting value of every setting. `length` is a percentage of the inseam. */
export const trouserRanges: Readonly<Record<keyof TrouserFit, readonly [number, number, number]>> = {
  length: [84, 106, 100],
  waistHeight: [-35, 60, 0],
  thighEase: [40, 210, 100],
  kneeEase: [30, 210, 95],
  hem: [300, 650, 435],
  break: [0, 25, 9],
  pleat: [0, 32, 0],
  press: [0, 100, 80],
  shoe: [0, 35, 24],
}

export function trouserSettings(input: Readonly<Record<string, unknown>> = {}): TrouserFit {
  const read = (key: keyof TrouserFit) => {
    const [low, high, start] = trouserRanges[key],
      value = input[key]
    return typeof value === 'number' && Number.isFinite(value) ? clamp(value, low, high) : start
  }
  return {
    length: read('length'),
    waistHeight: read('waistHeight'),
    thighEase: read('thighEase'),
    kneeEase: read('kneeEase'),
    hem: read('hem'),
    break: read('break'),
    pleat: read('pleat'),
    press: read('press'),
    shoe: read('shoe'),
  }
}

type Point = readonly [x: number, z: number]
// Counter-clockwise convex outline of a horizontal slice, seen with x to the right and z up.
export function outline(points: Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: Point[]) => {
    const hull: Point[] = []
    for (const p of list) {
      while (hull.length > 1) {
        const a = hull[hull.length - 2],
          b = hull[hull.length - 1]
        if ((b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0]) > 0) break
        hull.pop()
      }
      hull.push(p)
    }
    return hull.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.toReversed())]
}

// How far the outline reaches from a centre inside it, towards (dx, dz).
export function reach(hull: Point[], cx: number, cz: number, dx: number, dz: number): number {
  let far = 0
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length]
    const ex = b[0] - a[0],
      ez = b[1] - a[1],
      cross = dx * ez - dz * ex
    if (abs(cross) < 1e-9) continue
    const r = ((a[0] - cx) * ez - (a[1] - cz) * ex) / cross,
      along = ((a[0] - cx) * dz - (a[1] - cz) * dx) / cross
    if (r > far && along >= -1e-6 && along <= 1 + 1e-6) far = r
  }
  return far
}

/**
 * Measures the wearer in the fitting pose, so sitting or bending a knee never changes the size. Both
 * sides are folded onto one: the trousers are cut symmetric and clear the fuller side.
 */
export function measureTrousers(body: NightBody, frame: NightFrame): TrouserMeasures {
  const p = frame.positions
  const joint = (name: string, axis: number) => frame.joints[3 * body.jointNames.indexOf(name) + axis] * 1000
  const hip = joint('thigh_l', 1),
    knee = joint('calf_l', 1),
    ankle = joint('foot_l', 1),
    scale = (hip - ankle) / 850
  if (!(scale > 0.45 && scale < 2)) throw Error('A fitted body with hip, knee and ankle joints is required.')
  const low = ankle - 60 * scale,
    high = hip + 230 * scale,
    step = 10
  // Cut the mesh itself at a height: its vertices are too sparse to outline a flank that slopes.
  const triangles = body.triangles
  if (!triangles) throw Error('A body mesh is required to cut trousers.')
  const bands: number[][] = Array.from({length: Math.ceil((high - low) / step) + 1}, () => [])
  let fork = hip
  for (let f = 0; f < triangles.length; f += 3) {
    let least = Infinity,
      most = -Infinity,
      wide = 0
    for (let c = 0; c < 3; c++) {
      const i = 3 * triangles[f + c],
        x = abs(p[i]) * 1000,
        y = p[i + 1] * 1000
      least = min(least, y)
      most = max(most, y)
      wide = max(wide, x)
      if (y > knee + 0.4 * (hip - knee) && x < 3 * scale) fork = min(fork, y)
    }
    if (most < low || least > high || wide > 330 * scale) continue
    const last = min(bands.length - 1, Math.floor((most - low) / step))
    for (let k = max(0, Math.floor((least - low) / step)); k <= last; k++) bands[k].push(f)
  }
  if (fork >= hip - 30 * scale) fork = hip - 108 * scale
  const slice = (y: number, leg: boolean): Point[] => {
    const points: Point[] = []
    for (const f of bands[clamp(Math.floor((y - low) / step), 0, bands.length - 1)])
      for (let c = 0; c < 3; c++) {
        const i = 3 * triangles[f + c],
          j = 3 * triangles[f + ((c + 1) % 3)]
        const a = p[i + 1] * 1000 - y,
          b = p[j + 1] * 1000 - y
        if (a > 0 === b > 0) continue
        const t = a / (a - b),
          x = abs(p[i] + (p[j] - p[i]) * t) * 1000,
          z = (p[i + 2] + (p[j + 2] - p[i + 2]) * t) * 1000
        points.push([x, z])
        if (!leg) points.push([-x, z])
      }
    if (points.length < 4) throw Error('Cannot measure the trouser block on this body.')
    return points
  }
  const section = (y: number, leg: boolean): BodySection => {
    const hull = outline(slice(clamp(y, low + 1, high - 1), leg))
    const xs = hull.map(q => q[0]),
      zs = hull.map(q => q[1])
    return {
      girth: hull.reduce((sum, q, i) => sum + hypot(...minus(hull[(i + 1) % hull.length], q)), 0),
      x: (min(...xs) + max(...xs)) / 2,
      z: (min(...zs) + max(...zs)) / 2,
      reach: (cx, cz, dx, dz) => reach(hull, cx, cz, dx, dz),
    }
  }
  const calf = max(...[0, 70, 130, 170, 205].map(d => section(knee - d * scale, true).girth))
  return {
    scale,
    hip,
    knee,
    ankle,
    fork,
    thigh: section(fork - 40 * scale, true).girth,
    calf,
    section,
    axis: (y, axis) => {
      const k = axis === 'x' ? 0 : 2,
        upper = clamp((hip - y) / (hip - knee), 0, 1),
        lower = clamp((knee - y) / (knee - ankle), 0, 1)
      const from = lower > 0 ? 'calf_l' : 'thigh_l',
        to = lower > 0 ? 'foot_l' : 'calf_l',
        t = lower > 0 ? lower : upper
      return joint(from, k) * (1 - t) + joint(to, k) * t
    },
  }
}
const minus = (a: Point, b: Point): [number, number] => [a[0] - b[0], a[1] - b[1]]

/**
 * A table of radii around the body, `rows` steps of `step` mm down from `top` and `lanes` angles from
 * the front (0) to the back (PI), read with linear interpolation.
 */
export function profile(
  rows: number,
  step: number,
  lanes: number,
  radius: (depth: number, angle: number) => number,
  hang: (angle: number, depth: number) => number,
  /** How quickly it takes the curve of what lies below, going up. */
  climb: (angle: number) => number = () => 1.4,
): TrouserProfile {
  let table = Array.from({length: rows}, (_, k) =>
    Array.from({length: lanes + 1}, (_, i) => radius(k * step, (i * PI) / lanes)),
  )
  // Cloth falls from the fullest point above it and comes in no faster than `hang`. Upwards it takes
  // the curve of the hip quickly.
  for (let i = 0; i <= lanes; i++) {
    for (let k = 1; k < rows; k++)
      table[k][i] = max(table[k][i], table[k - 1][i] - hang((i * PI) / lanes, k * step) * step)
    for (let k = rows - 2; k >= 0; k--) table[k][i] = max(table[k][i], table[k + 1][i] - climb((i * PI) / lanes) * step)
  }
  for (let pass = 0; pass < 3; pass++)
    table = table.map((row, k) =>
      row.map((r, i) => {
        const above = table[max(0, k - 1)][i],
          below = table[min(rows - 1, k + 1)][i]
        // The angle mirrors at the front and the back.
        const left = row[abs(i - 1)],
          right = row[i < lanes ? i + 1 : lanes - 1]
        return max(r, 0.5 * r + 0.125 * (above + below + left + right))
      }),
    )
  return (depth, angle) => {
    const v = clamp(depth / step, 0, rows - 1.001),
      u = clamp((angle / PI) * lanes, 0, lanes - 0.001)
    const k = Math.floor(v),
      i = Math.floor(u),
      s = v - k,
      t = u - i
    return (
      (table[k][i] * (1 - t) + table[k][i + 1] * t) * (1 - s) +
      (table[k + 1][i] * (1 - t) + table[k + 1][i + 1] * t) * s
    )
  }
}

/** The half-widths of a pressed leg with this opening: narrower across, deeper along the creases. */
export function legSection(opening: number, narrow: number): {rx: number; rz: number} {
  const r = opening / (2 * PI),
    rx = r * narrow
  // Ramanujan's perimeter, solved for the depth by a few steps of the secant.
  let rz = r * (2 - narrow)
  for (let i = 0; i < 4; i++) {
    const h = ((rx - rz) / (rx + rz)) ** 2
    rz *= opening / (PI * (rx + rz) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))))
  }
  return {rx, rz}
}

/** Point of an ellipse at turn `t`: 0 at the inseam, PI / 2 in front, PI at the outseam. */
export const turn = (t: number, rx: number, rz: number): [x: number, z: number] => [-cos(t) * rx, sin(t) * rz]
