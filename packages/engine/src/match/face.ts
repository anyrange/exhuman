// Fits the face so that the points a face finder sees on the character fall where it sees them in the picture.
import {
  CHIN,
  FEATURES,
  FEATURE_NAMES,
  HAIRLINE,
  SKIN_POINTS,
  TOP,
  faceLength,
  type Face,
  type Feature,
} from './face-points.ts'
import {changeOf, type FacePoint} from './body.ts'
import {solve, type Variable} from './solve.ts'

/** One picture of the face. */
export interface Sight {
  readonly name: string
  readonly face: Face
  /** Degrees around the head the picture was probably taken from: 0 from the front, 90 from its left. */
  readonly azimuth: number
  readonly weight: number
  /** Where the finder's points lie on the character's skin; null where they miss it. */
  readonly points: ReadonlyArray<FacePoint | null>
}

export interface FaceModel {
  /** Vertices of the head for these values; only read before the next call. */
  readonly shape: (values: ReadonlyArray<number>) => Float32Array
  /** How the vertices move per unit of a slider, by key; filled by the first round. */
  readonly changes?: Map<string, Float32Array>
  /** The middle of the head. */
  readonly center: readonly [number, number, number]
}

export const POINT_WEIGHTS = (() => {
  const weights = new Float32Array(SKIN_POINTS).fill(0.35)
  const importance: Record<Feature, number> = {jaw: 2.4, eyes: 1.3, brows: 0.8, nose: 1.1, mouth: 1.1}
  for (const name of FEATURE_NAMES) for (const i of FEATURES[name]) weights[i] = importance[name]
  for (const i of HAIRLINE) weights[i] = 0.05
  // A millimetre at the middle of a lid or the inner end of a brow changes the expression; elsewhere nobody sees it.
  for (const i of [159, 158, 160, 145, 144, 153, 386, 385, 387, 374, 373, 380]) weights[i] = 6
  for (const i of [55, 65, 107, 285, 295, 336]) weights[i] = 2.4
  return weights
})()

/** Share of the face length the finder is sure about. */
const SIGMA = 0.006
/** Numbers of a camera: yaw, pitch, roll, scale, x, y and one over its distance. */
export const CAMERA = 7

export function cameraVariables({name, face, azimuth}: Sight): Variable[] {
  const size = faceLength(face),
    [cx, cy] = middle(face)
  const own = (
    key: string,
    start: number,
    spread: number,
    step: number,
    min = -Infinity,
    max = Infinity,
  ): Variable => ({
    key: `${name}.${key}`,
    start,
    spread,
    step,
    min,
    max,
  })
  return [
    own('yaw', azimuth, 8, 1),
    own('pitch', 0, 7, 1),
    own('roll', 0, 6, 1),
    own('scale', size / 0.12, (0.3 * size) / 0.12, (0.01 * size) / 0.12, size),
    own('x', cx, size, 0.01 * size),
    own('y', cy, size, 0.01 * size),
    // One over the distance of the camera: portraits are taken from one to four metres.
    own('near', 0.6, 0.25, 0.05, 0.05, 1.4),
  ]
}

const middle = ({points}: Face): [number, number] => [
  (points[TOP]![0] + points[CHIN]![0]) / 2,
  (points[TOP]![1] + points[CHIN]![1]) / 2,
]

export const cameraOf = (values: ReadonlyArray<number>): Camera => {
  const [azimuth = 0, elevation = 0, , , , , near = 0.6] = values
  return {azimuth, elevation, distance: 1 / near}
}

/** Camera values as a function from head space to the picture. */
export function view(values: ReadonlyArray<number>, center: readonly [number, number, number]) {
  const [yaw, pitch, roll, scale, x0, y0, near] = values as [number, number, number, number, number, number, number]
  const rad = Math.PI / 180
  const [sy, cy, sp, cp, sr, cr] = [
    Math.sin(yaw * rad),
    Math.cos(yaw * rad),
    Math.sin(pitch * rad),
    Math.cos(pitch * rad),
    Math.sin(roll * rad),
    Math.cos(roll * rad),
  ]
  return (x: number, y: number, z: number): [number, number] => {
    const [px, py, pz] = [x - center[0], y - center[1], z - center[2]]
    const u = px * cy - pz * sy,
      d = px * sy + pz * cy
    const v = py * cp - d * sp,
      depth = py * sp + d * cp
    const k = scale / Math.max(0.2, 1 - depth * near)
    return [x0 + (u * cr + v * sr) * k, y0 + (u * sr - v * cr) * k]
  }
}

/** Which way out of the face is, for each point of the jaw. Along the jaw the finder's points may slide. */
export function wayOut({points}: Face): Map<number, readonly [number, number]> {
  const jaw = FEATURES.jaw
  return new Map(
    jaw.map((i, k) => {
      const [a, b] = [points[jaw[Math.max(0, k - 1)]!]!, points[jaw[Math.min(jaw.length - 1, k + 1)]!]!]
      const [x, y] = [b[0] - a[0], b[1] - a[1]],
        length = Math.hypot(x, y) || 1
      return [i, [-y / length, x / length] as const]
    }),
  )
}

export const pointOn = (vertices: ArrayLike<number>, {vertices: ids, weights}: FacePoint): [number, number, number] => {
  const out: [number, number, number] = [0, 0, 0]
  for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) out[c]! += vertices[3 * ids[k]! + c]! * weights[k]!
  return out
}

export interface FaceErrors {
  /** Root of the mean square over all points, weighed as in the fit: what a round must lower. */
  readonly cost: number
  /** Mean distance of the points of all features from where the picture has them, in % of the face length. */
  readonly all: number
  readonly features: Readonly<Record<Feature, number>>
}

/** Around the head and above it in degrees, and how far away in metres. */
export interface Camera {
  readonly azimuth: number
  readonly elevation: number
  readonly distance: number
}

export interface FaceFit {
  readonly values: number[]
  readonly known: number[]
  readonly before: FaceErrors
  readonly after: FaceErrors
  readonly rounds: number
  /** Where the first picture was taken from. */
  readonly camera: Camera
  /** The camera of every picture, as `view` takes it. */
  readonly cameras: number[][]
}

/** Fits `variables`, which `model.shape` takes, with a camera of its own for each picture. */
export function fitFace(
  model: FaceModel,
  variables: ReadonlyArray<Variable>,
  sights: ReadonlyArray<Sight>,
  rounds: number,
): FaceFit {
  const own = variables.length
  let kept: {key: string; vertices: Float32Array}[] = []
  const shapeOf = (values: ReadonlyArray<number>) => {
    const key = values.slice(0, own).join()
    const found = kept.find(entry => entry.key === key)
    if (found) return found.vertices
    const vertices = Float32Array.from(model.shape(values.slice(0, own)))
    kept = [{key, vertices}, ...kept].slice(0, 2)
    return vertices
  }
  const cameras = sights.flatMap(cameraVariables)
  const outs = sights.map(({face}) => wayOut(face))
  const span = 2 * SKIN_POINTS,
    size = span * sights.length
  const write = (out: Float64Array, group: number, values: ReadonlyArray<number>, vertices = shapeOf(values)) => {
    const start = own + CAMERA * group
    let k = span * group
    const {face, points, weight} = sights[group]!
    const place = view(values.slice(start, start + CAMERA), model.center)
    const unit = Math.sqrt(weight) / (SIGMA * faceLength(face))
    for (let i = 0; i < SKIN_POINTS; i++) {
      const point = points[i]
      const [x, y] = point ? place(...pointOn(vertices, point)) : face.points[i]!
      const w = unit * Math.sqrt(POINT_WEIGHTS[i]! / 6)
      const [dx, dy] = [x - face.points[i]![0], y - face.points[i]![1]]
      const way = outs[group]!.get(i)
      out[k++] = (way ? way[0] * dx + way[1] * dy : dx) * w
      out[k++] = way ? 0.2 * (way[0] * dy - way[1] * dx) * w : dy * w
    }
  }
  const all = [...variables, ...cameras]
  const residuals = (values: ReadonlyArray<number>) => {
    const out = new Float64Array(size)
    for (let group = 0; group < sights.length; group++) write(out, group, values)
    return out
  }
  const column = (values: ReadonlyArray<number>, index: number, base: Float64Array) => {
    if (index < own) {
      const base3 = shapeOf(values),
        {step: by} = all[index]!
      const change = changeOf(
        {pose: model.shape, ...(model.changes && {changes: model.changes})},
        variables,
        values.slice(0, own),
        index,
        base3,
      )
      const vertices = base3.map((v, k) => v + by * change[k]!),
        out = new Float64Array(size)
      for (let group = 0; group < sights.length; group++) write(out, group, values, vertices)
      for (let k = 0; k < size; k++) out[k] = (out[k]! - base[k]!) / by
      return out
    }
    const group = Math.floor((index - own) / CAMERA),
      {step} = all[index]!,
      moved = Float64Array.from(base),
      out = new Float64Array(size)
    write(
      moved,
      group,
      values.map((v, k) => (k === index ? v + step : v)),
    )
    for (let k = span * group; k < span * (group + 1); k++) out[k] = (moved[k]! - base[k]!) / step
    return out
  }
  const still = variables.map(v => ({...v, start: v.now ?? v.start, min: v.now ?? v.start, max: v.now ?? v.start}))
  const placed = solve(
    {
      variables: [...still, ...cameras],
      residuals,
      column: (values, i, base) => (i < own ? new Float64Array(size) : column(values, i, base)),
    },
    12,
  )
  const before = errorsOf(placed.values)
  const fitted = solve({variables: all, residuals, column}, rounds, placed.values)
  function errorsOf(values: ReadonlyArray<number>): FaceErrors {
    const sight = sights[0]
    if (!sight) return {cost: 0, all: 0, features: {jaw: 0, eyes: 0, brows: 0, nose: 0, mouth: 0}}
    const vertices = shapeOf(values),
      place = view(values.slice(own, own + CAMERA), model.center)
    return pointErrors(
      sight.face,
      sight.points.map(point => (point ? place(...pointOn(vertices, point)) : null)),
    )
  }
  return {
    values: fitted.values.slice(0, own),
    known: fitted.known.slice(0, own),
    before,
    after: errorsOf(fitted.values),
    rounds: fitted.rounds,
    camera: cameraOf(fitted.values.slice(own, own + CAMERA)),
    cameras: sights.map((_, g) => fitted.values.slice(own + CAMERA * g, own + CAMERA * (g + 1))),
  }
}

/** How far the points lie from those of `face`, per feature, in % of the face length. */
export function pointErrors(face: Face, drawn: ReadonlyArray<readonly [number, number] | null>): FaceErrors {
  const size = faceLength(face),
    out = wayOut(face)
  const features = Object.fromEntries(
    FEATURE_NAMES.map(name => {
      const off = FEATURES[name].flatMap(i => {
        const [p, q] = [drawn[i], face.points[i]!]
        if (!p) return []
        const [dx, dy] = [p[0] - q[0], p[1] - q[1]],
          way = name === 'jaw' ? out.get(i) : undefined
        return [way ? Math.abs(way[0] * dx + way[1] * dy) : Math.hypot(dx, dy)]
      })
      return [name, (100 * off.reduce((sum, d) => sum + d, 0)) / Math.max(1, off.length) / size]
    }),
  ) as Record<Feature, number>
  let sum = 0,
    weight = 0
  for (const [i, w] of POINT_WEIGHTS.entries()) {
    const p = drawn[i],
      q = face.points[i]
    if (!p || !q) continue
    const [dx, dy] = [p[0] - q[0], p[1] - q[1]],
      way = out.get(i)
    // Along the jaw the points slide.
    sum += w * (way ? (way[0] * dx + way[1] * dy) ** 2 : dx * dx + dy * dy)
    weight += w
  }
  return {
    cost: (100 * Math.sqrt(sum / Math.max(1e-9, weight))) / size,
    features,
    all: FEATURE_NAMES.reduce((total, name) => total + features[name], 0) / FEATURE_NAMES.length,
  }
}

/** The best similarity (size, place and tilt) between two sets of points, applied to the second. */
export function alignPoints(
  wanted: ReadonlyArray<readonly [number, number]>,
  drawn: ReadonlyArray<readonly [number, number]>,
): [number, number][] {
  const ids: number[] = FEATURE_NAMES.flatMap(name => [...FEATURES[name]])
  const mean = (points: ReadonlyArray<readonly [number, number]>, c: 0 | 1) =>
    ids.reduce((sum, i) => sum + points[i]![c], 0) / ids.length
  const [ax, ay, bx, by] = [mean(wanted, 0), mean(wanted, 1), mean(drawn, 0), mean(drawn, 1)]
  let re = 0,
    im = 0,
    norm = 0
  for (const i of ids) {
    const [px, py, qx, qy] = [wanted[i]![0] - ax, wanted[i]![1] - ay, drawn[i]![0] - bx, drawn[i]![1] - by]
    re += px * qx + py * qy
    im += py * qx - px * qy
    norm += qx * qx + qy * qy
  }
  const [c, s] = [re / norm, im / norm]
  return drawn.map(([x, y]) => [ax + c * (x - bx) - s * (y - by), ay + s * (x - bx) + c * (y - by)])
}
