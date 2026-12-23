// Canvas sneakers: the high top, and the low cut of the same last (canvasLow.ts). The last is authored in millimetres, from toe to heel.
// Each station describes the centre (then collar), eye stay, side and insole.
import {Vector3} from 'three'
import type {MeshStandardMaterial} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import type {HighTopBuilder, HighTopFit, HighTopPattern} from '../../types/night-tops.ts'
import {jacketBuilder} from '../jacket-builder.ts'
import {grid, smooth, bell} from '../sand-finish.ts'
export {pose} from './highTops-pose.ts'

const rubber = {roughness: 0.59, weaveNormalStrength: 0, weaveContrast: 0}
export const regions = {
  whole: {name: 'Whole', fabric: 'woven', color: '#18191c', fit: {ease: 0, height: 50, slim: 0}},
  canvas: {
    name: 'Canvas',
    fabric: 'woven',
    color: '#121212',
    material: {roughness: 0.8, weaveTiling: 20, weaveContrast: 0.18},
  },
  tongue: {name: 'Tongue', fabric: 'woven', color: '#111214', material: {roughness: 0.88}},
  piping: {name: 'Binding', fabric: 'woven', color: '#181716'},
  sole: {name: 'Rubber', fabric: 'woven', color: '#b7b4ac', material: rubber},
  cap: {name: 'Toe cap', fabric: 'woven', color: '#c0c1bc', material: rubber},
  bumper: {name: 'Textured bumper', fabric: 'woven', color: '#c0beb4', material: rubber},
  stripe: {name: 'Foxing stripe', fabric: 'woven', color: '#18171a', material: rubber},
  laces: {name: 'Laces', fabric: 'woven', color: '#cdcbc7', material: {weaveTiling: 22, roughness: 0.89}},
  stitches: {name: 'Topstitch', fabric: 'woven', color: '#bbb8ad'},
  eyelets: {
    name: 'Eyelets',
    fabric: 'woven',
    color: '#e7e4da',
    material: {metalness: 0.64, roughness: 0.29, weaveNormalStrength: 0},
  },
}

const last = [
  [0, 33, 193, 0, 32, 196, 0, 31, 198, 0, 29, 199],
  [0, 36, 187, 12, 35, 189, 21, 32, 192, 24, 27, 194],
  [0, 37, 169, 21, 35, 169, 31, 29, 172, 38, 20, 177],
  [0, 40, 149, 25, 37, 149, 39, 27, 149, 45, 12, 151],
  [0, 43, 130, 27, 39, 126, 47, 28, 127, 49, 8, 128],
  [0, 49, 113, 29, 43, 107, 47, 30, 109, 50, 7, 107],
  [0, 58, 94, 29, 50, 88, 46, 31, 89, 49, 7, 87],
  [0, 69, 77, 29, 59, 71, 44, 35, 70, 47, 8, 66],
  [0, 82, 63, 29, 71, 57, 42, 40, 52, 43, 10, 45],
  [0, 99, 53, 29, 85, 45, 39, 47, 38, 41, 11, 26],
  [0, 116, 50, 28, 101, 36, 37, 57, 24, 39, 12, 7],
  [0, 140, 51, 27, 128, 31, 37, 72, 15, 38, 12, -9],
  [22, 148, 36, 31, 134, 26, 37, 80, 5, 36, 13, -23],
  [35, 138, 15, 37, 123, 10, 37, 84, -7, 30, 14, -38],
  [37, 130, -9, 36, 116, -9, 35, 77, -22, 22, 15, -46],
  [26, 132, -35, 26, 115, -35, 22, 72, -35, 12, 16, -51],
  [0, 134, -44, 0, 116, -46, 0, 70, -42, 0, 17, -53],
]
// The low cut shares the toe and the vamp. Its throat is shorter, and the collar passes under the ankle bone.
const lowLast = [
  ...last.slice(0, 7),
  [0, 66, 80, 29, 57, 74, 44, 34, 72, 47, 8, 66],
  [0, 74, 70, 29, 64, 64, 42, 38, 56, 43, 10, 45],
  [0, 81, 62, 29, 70, 54, 41, 42, 42, 41, 11, 26],
  [0, 87, 56, 29, 75, 46, 39, 46, 27, 39, 12, 7],
  [0, 93, 51, 29, 79, 38, 38, 47, 14, 38, 12, -9],
  [24, 90, 40, 32, 77, 30, 37, 46, 2, 36, 13, -23],
  [34, 76, 20, 36, 66, 12, 37, 44, -9, 30, 14, -38],
  [36, 64, -6, 36, 56, -8, 34, 40, -22, 22, 15, -46],
  [25, 68, -36, 25, 60, -36, 22, 42, -36, 12, 16, -51],
  [0, 69, -46, 0, 61, -47, 0, 44, -44, 0, 17, -53],
]
/** What tells the two cuts apart, in the last's millimetres. */
interface Style {
  last: number[][]
  eyelets: number
  /** Creases and gathers of the shaft around the ankle. */
  creases: number
  tongue: [height: number, depth: number]
  /** The knot, then the loop and the tail on the side `s`. */
  knot: [y: number, z: number]
  loop(s: number): [number, number, number][]
  tail(s: number): [number, number, number][]
  /** Below this height the bow hangs loose. */
  loose: number
  /** Where the fit's height starts to lift the upper, over what distance and how much. */
  rise: [from: number, over: number, by: number]
}
const highStyle: Style = {
  last,
  eyelets: 7,
  creases: 1,
  tongue: [163, 49],
  knot: [128, 62],
  loop: s => [
    [17, 116, 68],
    [38, 92 + 4 * s, 81],
    [33, 79 + 3 * s, 77],
    [18, 93 + 5 * s, 71],
  ],
  tail: s => [
    [13, 116, 72],
    [26, 103, 79],
    [31, 88 + 6 * s, 83],
    [32, 78 + 10 * s, 92 - 7 * s],
  ],
  loose: 123,
  rise: [67, 88, 0.5],
}
export const lowStyle: Style = {
  last: lowLast,
  eyelets: 6,
  creases: 0.25,
  tongue: [111, 46],
  knot: [96, 61],
  loop: s => [
    [16, 95, 68],
    [36, 78 + 3 * s, 78],
    [33, 67 + 2 * s, 75],
    [17, 85 + 4 * s, 71],
  ],
  tail: s => [
    [12, 91, 72],
    [24, 78, 82],
    [30, 65 + 4 * s, 88],
    [32, 56 + 7 * s, 95 - 6 * s],
  ],
  loose: 90,
  rise: [40, 45, 0.3],
}
const tau = 2 * Math.PI
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
function curve(points: Vector3[], t: number, roundStart = false) {
  const i = Math.min(Math.floor(t), points.length - 2),
    f = t - i,
    k = f * f
  const a = points[i - 1] ?? points[i].clone(),
    b = points[i],
    c = points[i + 1],
    d = points[i + 2] ?? c
  // Mirror the first tangent where left and right panels meet. This
  // removes the crease along the crown of the moulded rubber cap.
  if (i === 0 && roundStart) a.set(-c.x, c.y, c.z)
  return b
    .clone()
    .lerp(c, k * (3 - 2 * f))
    .addScaledVector(c.clone().sub(a), 0.5 * f * (1 - f) ** 2)
    .addScaledVector(d.clone().sub(b), -0.5 * k * (1 - f))
}

// The sewn pattern is common to both feet and all refits. Build it once
// in local mm, then mirror and size each copy without resampling the seams.
const patterns = new Map<Style, HighTopPattern>()
function makePattern(style: Style): HighTopPattern {
  const b = jacketBuilder({}) as HighTopBuilder
  b.occlusion = []
  b.bow = []
  shoe(b, style)
  // Keep the higher medial instep and let the outside lace row turn
  // down toward the little toe. Move the facing, eyelets and tape
  // together in last space, leaving the cap and the sole untouched.
  const p = b.positions
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2]
    const vamp = smooth((y - 14) / 22) * smooth((90 - y) / 25) * smooth((150 - z) / 30) * smooth((z - 34) / 38)
    p[i] -= 3.3 * vamp
    p[i + 1] -= 7.8 * vamp * (0.18 + 0.82 * smooth((x + 7) / 37))
  }
  return {...b.finish(), occlusion: b.occlusion, bow: b.bow}
}

// Fit in the ground plane along the wearer's own foot direction. Keep the
// undersole level even if the ball joint is higher than the toes.
export const cut = (b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void =>
  cutPair(b, body, frame, item, highStyle)
export function cutPair(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem, style: Style): void {
  let pattern = patterns.get(style)
  if (!pattern) patterns.set(style, (pattern = makePattern(style)))
  const {positions, uv, indices, regions, occlusion, bow} = pattern
  const [riseFrom, riseOver, riseBy] = style.rise
  for (const sign of [1, -1]) {
    const joint = (name: string) =>
      new Vector3().fromArray(frame.joints, body.jointNames.indexOf(name + (sign === 1 ? '_l' : '_r')) * 3)
    const ankle = joint('foot'),
      axis = joint('ball').sub(ankle)
    axis.y = 0
    const length = axis.length() / 0.121
    axis.normalize()
    const lateral = V(axis.z, 0, -axis.x).multiplyScalar(sign)
    let floor = ankle.y,
      width = 0,
      tip = 0
    const point = new Vector3()
    for (let i = 0; i < frame.positions.length; i += 3) {
      point.fromArray(frame.positions, i)
      if (sign * point.x <= 0 || point.y > ankle.y) continue
      floor = Math.min(floor, point.y)
      point.sub(ankle)
      const z = point.dot(axis)
      if (z > 0.074 * length && z < 0.14 * length)
        width = Math.max(width, Math.abs(point.dot(lateral) - 0.006 * length))
      tip = Math.max(tip, z)
    }
    const fit = item.regions.whole.fit as HighTopFit
    const sx = (Math.max(width / 0.046, length * 0.93) + fit.ease * 0.002) * 0.001
    const sy = (ankle.y - floor) / 77,
      sz = Math.max(length, tip / 0.177) * 0.001
    const slim = fit.slim / 100
    const start = b.regions.length
    for (let i = 0; i < regions.length; i++) {
      const p = point.fromArray(positions, i * 3)
      const loose = bow[i]
      if (loose) {
        p.x += 4 * loose
        p.y += sign * (p.x > 0 ? -10 : 6) * loose
        p.z += sign * 3 * loose
      }
      const x =
        p.x +
        5 +
        2 * bell((p.z - 40) / 50) -
        12 * smooth((p.z - 120) / 80) -
        3 * bell((p.z - 10) / 45) * bell((p.y - 84) / 50)
      let y = p.y + (fit.height - 50) * riseBy * smooth((p.y - riseFrom) / riseOver)
      let length = p.z
      if (slim) {
        // A thinner foxing band, and less spare room in front of the toes and over them.
        y -= slim * 4 * smooth(p.y / 24) * (1 - smooth((p.y - 30) / 40))
        y -= slim * 0.03 * Math.max(0, p.y - 16) * smooth((p.z - 70) / 70)
        length -= slim * 8 * smooth((p.z - 95) / 95)
      }
      const z = length * sz
      point
        .set(ankle.x, floor + y * sy, ankle.z)
        .addScaledVector(axis, z)
        .addScaledVector(lateral, sx * (1 - slim * (0.1 - 0.075 * smooth((p.z - 10) / 60))) * x)
      if (b.occlusion) b.occlusion[start + i] = occlusion[i] ?? 0
      b.vertex(regions[i], point, uv[i * 2] * 0.001, uv[i * 2 + 1] * 0.001)
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] + start,
        c = indices[i + 1] + start,
        d = indices[i + 2] + start
      if (sign > 0) b.tri(a, c, d)
      else b.tri(a, d, c)
    }
  }
}

function shoe(b: HighTopBuilder, style: Style) {
  const {creases, eyelets} = style
  const [knotY, knotZ] = style.knot
  const seam: number[] = []
  const patch = (
    name: string,
    n: number,
    m: number,
    point: (u: number, v: number, i: number, j: number) => Vector3,
    flip = false,
  ) => grid(b, name, n, m, point, flip)
  // A flat tape through the eyelets, round cord on the turned edges.
  function cord(
    name: string,
    n: number,
    path: (t: number) => Vector3,
    r: number,
    depth = r,
    up = V(0, 1, 0),
    sides = 6,
    crossing = 0,
  ) {
    let axis = up
    const rings = Array.from({length: n + 1}, (_, i) => {
      const t = i / n,
        p = path(t)
      const forward = path(Math.min(1, t + 0.001))
        .sub(path(Math.max(0, t - 0.001)))
        .normalize()
      // A flat lace follows the changing plane of the tongue. Keep a
      // small turn against the metal rim, relaxing toward the crossing.
      if (crossing) axis.lerp(up, 0.135)
      const across = axis.clone().cross(forward).normalize()
      axis = forward.clone().cross(across).normalize()
      return {p, axis, across}
    })
    const tape = patch(name, n, sides, (u, v, i) => {
      const {p, axis, across} = rings[i]
      const width = crossing ? r * (0.78 + 0.22 * smooth(Math.min(u, 1 - u) * 7)) : r
      return p
        .clone()
        .addScaledVector(axis, depth * Math.cos(tau * v))
        .addScaledVector(across, width * Math.sin(tau * v))
    })
    if (crossing)
      for (const row of tape)
        for (const [i, vertex] of row.entries()) {
          const u = i / n
          const shade = crossing < 0 ? 0.56 * bell((u - 0.5) / 0.14) : 0
          b.occlusion[vertex.id] = shade + 0.49 * bell(Math.min(u, 1 - u) / 0.088)
        }
  }
  for (const side of [-1, 1]) {
    const controls = [0, 3, 6, 9].map(i => style.last.map(row => V(row[i] * side, row[i + 1], row[i + 2])))
    function upper(t: number, h: number) {
      const row = controls.map(points => curve(points, t, true))
      const p = curve(row, h, t <= 11)
      // The heel cups the Achilles. Creases spread from the lower
      // eyelets toward that counter and flatten out before the sole.
      const pinch = p.y + 0.23 * p.z - 61 - 3 * side - 0.004 * p.z * p.z
      const fold =
        4.16 * bell((pinch - 9) / 6.7) -
        1.8 * bell(pinch / 4.6) +
        3.12 * bell((pinch + 8) / 5.7) -
        1.24 * bell((pinch + 15 + 0.26 * p.z) / 4)
      // A raised counter under the canvas redirects the lower fold at
      // the heel. Round the wrapped edge above it toward the lining.
      const counter = p.y + 1.12 * p.z - 24
      const ridge = 1.32 * bell((counter + 3) / 4.5) + 0.88 * smooth(-counter / 9)
      p.x +=
        side *
        (creases * fold * bell((p.z - 4) / 31) + ridge * smooth((p.y - 16) / 36)) *
        smooth((t - 8) / 2) *
        smooth(15.8 - t) *
        smooth(h) *
        smooth(3 - h)
      p.z += 1.65 * bell((p.y - 92) / 25) * smooth((t - 13) / 2.1)
      p.z -= 1.88 * bell((p.y - 53) / 15) * smooth((t - 13) / 2.1)
      p.z -= 1.9 * bell((h - 0.24) / 0.24) * smooth((t - 14) / 1.5)
      if (h < 1 && t < 11) p.x += (row[1].x * h - p.x) * smooth(11 - t)
      // Round the toe crown across the centre seam. A shallow undercut
      // on both flanks tucks it into the canvas at the ball of the foot.
      const crown = 33 + 0.51 * (193 - p.z) - 0.0027 * p.x * p.x
      p.y += (crown - p.y) * smooth((p.z - 182) / 8) * smooth((2.7 - h) / 1.45)
      p.x *= 1 - 0.137 * bell((t - 2.71) / 0.72) * smooth(h / 1.25) * smooth((3 - h) / 0.72)
      p.x *= 1 - 0.087 * bell((t - 4.46) / 1.26) * bell((h - 1.13) / 0.48)
      const gather = bell((p.y - 83) / 6) - 0.76 * bell((p.y - 74) / 5)
      p.z += 1.6 * creases * gather * smooth((t - 12.5) / 2.3)
      return p
    }
    function normal(t: number, h: number) {
      const tangent = upper(Math.min(16, t + 0.003), h).sub(upper(Math.max(0, t - 0.003), h))
      const cross = upper(t, Math.min(3, h + 0.003)).sub(upper(t, Math.max(0, h - 0.003)))
      return tangent.cross(cross).normalize().multiplyScalar(-side)
    }
    function surface(t: number, h: number, offset = 0) {
      const p = upper(t, h),
        n = normal(t, h)
      if (t <= 11) n.x *= smooth(h * 3)
      if (t === 16) n.x = 0
      return p.addScaledVector(n, offset)
    }
    const step = 6.45 / (eyelets - 1),
      eye = (k: number) => 4.22 + step * k
    const bore = (t: number) => 1.108 + 0.063 * bell((t - 4.04) / 1.32) + 0.041 * bell((t - 6.18) / 1.65)
    const capEdge = (h: number) => 2.79 + 0.03 * smooth(h / 2.65)
    const across = 24
    let center = 0
    // A single mould runs across the toe. Share the crown vertices so
    // its highlight continues across the axis, even at grazing angles.
    const cap = grid(
      {
        quad: b.quad,
        vertex(name: string, p: Vector3) {
          if (Math.abs(p.x) > 1e-8) return b.vertex(name, p, p.x, p.z - p.y)
          return (seam[center++] ??= b.vertex(name, p, p.x, p.z - p.y))
        },
      },
      'cap',
      18,
      across,
      (u: number, v: number) => upper(u * capEdge(v * 3), v * 3),
      side > 0,
    )
    for (const [j, row] of cap.entries())
      for (const [i, {id}] of row.entries()) {
        b.occlusion[id] = 0.28 * bell((across - j) / 1.6) + 0.3 * bell((18 - i) / 1.1)
      }
    const panelT = (u: number, h: number) => 16 - (16 - capEdge(h)) * (1 - u)
    const panels = patch('canvas', 72, across, (u, v) => upper(panelT(u, v * 3), v * 3), side > 0)
    // Seam allowance, pressure around the heel, and the shadow cast into
    // the stitch bed by the edge of the facing.
    for (const [j, row] of panels.entries())
      for (const [i, vertex] of row.entries()) {
        const h = (j * 3) / across,
          t = panelT(i / 72, h)
        const p = vertex.p
        b.uv[2 * vertex.id] = side * (p.z >= 0 ? p.z : 41 * Math.atan2(p.z, Math.abs(p.x)))
        b.uv[2 * vertex.id + 1] = p.y
        const crease =
          bell((p.y + 0.23 * p.z - 61 - 3 * side - 0.004 * p.z * p.z) / 4.8) *
          bell((p.z - 4) / 31) *
          smooth((t - 8) / 2)
        b.occlusion[vertex.id] = Math.min(
          0.87,
          0.53 * bell((h - 3) / 0.24) +
            0.45 * bell((16 - t - 0.7) / 0.16) +
            0.46 * bell((t - capEdge(h)) / 0.17) +
            0.52 * bell((h - 1.69) / 0.18) * smooth(12.7 - t) +
            0.77 * creases * crease +
            0.4 * creases * bell((p.y - 83) / 6) * smooth((t - 12.5) / 2.3),
        )
      }
    cord('stripe', 24, u => surface(capEdge(u * 3), u * 3, 0.25), 0.66, 0.66, V(0, 0, 1))

    // Turned cotton piping along the edge of the facing and into the
    // rolled collar, over a padded tongue with a crowned, bound top.
    function tongue(u: number, v: number) {
      const h = 0.9 * v
      if (u < 1) return surface(3.25 + 7.75 * u, h, 1.15)
      const p = surface(11, h, 1.15)
      p.lerp(V(side * 25 * v, style.tongue[0] - 9 * v * v, style.tongue[1] - 9 * v * v), u - 1)
      p.z += 4.25 * v * v * Math.sin(Math.PI * (u - 1))
      return p
    }
    for (const top of [false, true]) {
      const tonguePanel = patch('tongue', top ? 6 : 40, 10, (u, v) => tongue(top ? u + 1 : u, v), side > 0)
      for (const [j, row] of tonguePanel.entries())
        for (const [i, vertex] of row.entries()) {
          const crossing = Math.abs(((((i / 40) * 7.75 + 3.25 - eye(0)) / step + 0.5) % 1) - 0.5)
          const shadow = bell((crossing - 0.5 * (1 - j / 12)) / 0.21)
          b.occlusion[vertex.id] = Math.min(
            0.96,
            0.43 * bell((j - 9) / 1.7) + (top ? 0.11 * bell((i - 6) / 2) : 0.19 + 0.56 * shadow),
          )
        }
    }
    cord('piping', 14, u => tongue(2, u), 1.25)
    stitch(8, u => tongue(1.86, u).add(V(0, 0, 0.55)))
    const edge = (t: number) => (0.67 - 0.1 * bell((t - 4.8) / 1.5)) * smooth((12.29 - t) / 0.9)
    const outerEdge = (t: number) => 1.93 - 1.53 * smooth((t - 11.02) / 2.52)
    const start = (v: number) => 3.06 + 0.51 * bell((v - 1) / 0.44) + 0.21 * bell(v / 0.24)
    function facing(t: number, v: number, off = 0) {
      const h = edge(t) + (outerEdge(t) - edge(t)) * v
      const lip = 1.9 + 0.42 * bell((v - 0.035) / 0.08) + 0.48 * bell((v - 0.96) / 0.095)
      const channel = 0.33 * bell((v - 0.13) / 0.053) + 0.34 * bell((v - 0.79) / 0.042) + 0.32 * bell((v - 0.9) / 0.042)
      const rise = lip - channel - 2.3 * bell(v / 0.024) - 2.2 * bell((1 - v) / 0.026)
      const tEnd = 12.26 + v * 1.28
      return surface(t, h, off + rise * smooth((tEnd - t) * 2.5))
    }
    const sockets = Array.from({length: eyelets}, (_, k) => surface(eye(k), bore(eye(k)), 2.35))
    const strip = patch('piping', 58, 18, (u, v) => facing(start(v) + (12.26 + v * 1.28 - start(v)) * u, v), side > 0)
    for (const [j, row] of strip.entries())
      for (const vertex of row) {
        const d = j / 18
        let shadow = 0.36 * bell((d - 0.79) / 0.04) + 0.36 * bell((d - 0.9) / 0.04) + 0.27 * bell((d - 0.13) / 0.05)
        for (let k = 0; k < eyelets; k++) shadow += 0.82 * bell(vertex.p.distanceTo(sockets[k]) / 6)
        b.occlusion[vertex.id] = Math.min(0.97, shadow + 0.18 * bell((d - 0.45) / 0.28))
      }
    cord(
      'piping',
      87,
      u => {
        const t = start(0) + (16 - start(0)) * u
        return surface(t, edge(t), 1.25)
      },
      1.48,
      1.48,
      V(1, 0, 0),
    )
    const lining = patch(
      'piping',
      34,
      4,
      (u, v) => {
        const t = 11.7 + 4.3 * u
        return surface(t, edge(t) + 0.52 * v, -2.15 * smooth(v * 3))
      },
      side < 0,
    )
    for (const [j, row] of lining.entries()) for (const {id} of row) b.occlusion[id] = 0.26 + 0.09 * j

    // Fold the flanks of the thread into the bed so a narrow ridge
    // catches light as the foot turns.
    function stitch(n: number, fn: (t: number) => Vector3) {
      for (let j = 0; j < n; j++) {
        const t = j / n,
          a = fn(t),
          c = fn(t + 0.79 / n),
          axis = c.clone().sub(a).normalize()
        const length = a.distanceTo(c)
        const out = V(
          side * smooth(Math.abs(a.x) / 27),
          smooth((a.z - 5) / 84),
          Math.sign(a.z) * smooth(Math.abs(a.z) / 46),
        )
        const w = axis.clone().cross(out).normalize()
        const up = w.clone().cross(axis)
        for (const [k, p] of [a, c].entries()) {
          for (const s of [-1, 0, 1]) {
            const q = p
              .clone()
              .addScaledVector(w, 0.46 * s)
              .addScaledVector(up, 0.08 - 0.29 * s * s)
            const id = b.vertex('stitches', q, k * length, s * 0.41)
            b.occlusion[id] = 0.22 * s * s
            if (k && s >= 0) b.quad(id - 4, id - 1, id, id - 3)
          }
        }
      }
    }
    for (const v of [0.12, 0.79, 0.91]) {
      const to = 12.22 + v * 1.28
      stitch(78, u => facing(start(v) + (to - start(v)) * u, v, 0.78))
    }
    for (const h of [0.17, 0.36]) stitch(36, u => surface(12.18 + 3.82 * u, h, 0.81))
    stitch(11, u => {
      const v = 0.12 + 0.79 * u
      return facing(start(v) + 0.02, v, 0.7)
    })
    // Double seam curves from the vamp to the waist of the shoe.
    for (const d of [0, 0.076])
      stitch(34, u => surface(3.56 + 5.46 * u, 1.96 + d + 0.09 * Math.sin(Math.PI * u) + (0.99 - d) * u ** 5, 0.69))
    const heel = (u: number, v: number) => surface(16 - u * 0.7, 3 * v, 0.59 + 1.01 * smooth((1 - u) * 8))
    patch('piping', 5, 24, heel, side < 0)
    stitch(39, u => heel(0.81, u).add(V(0, 0, -0.4)))

    // The sprung toe rises by ~19 mm. The heel bevel and arch leave two
    // flat contact patches under the heel and ball. Wrap the foxing right
    // around this curve, including both sides of the heel splice.
    function outer(t: number) {
      const p = upper(t, 3)
      if (t === 0 || t === 16) return {p, out: V(0, 0, t === 0 ? 1 : -1)}
      const d = upper(Math.min(t + 0.01, 16), 3).sub(upper(Math.max(0, t - 0.01), 3))
      return {p, out: V(-d.z, 0, d.x).normalize().multiplyScalar(side)}
    }
    const edgeCache = new Map<number, {p: Vector3; out: Vector3}>()
    function edgeAt(t: number) {
      if (!edgeCache.has(t)) edgeCache.set(t, outer(t))
      return edgeCache.get(t)!
    }
    function roll(p: Vector3) {
      return 4.36 * smooth((Math.abs(p.x) - 2) / 38) * smooth((p.z - 56) / 82)
    }
    function edgePoint(t: number, drop: number, r: number) {
      const {p: rim, out} = edgeAt(t),
        p = rim.clone()
      const spring = 18.45 * Math.max(0, (p.z - 99) / 100) ** 1.88
      const arch = 3.46 * smooth((88 - p.z) / 88)
      const heel = 6.0 * Math.max(0, (-p.z - 25) / 28) ** 2
      const lift = spring + heel + arch + roll(p)
      p.y = 7 + lift + (p.y - 7 - lift) * (1 - drop / 31)
      p.y -= drop
      // Draw the front edge back at the floor so the toe rolls under.
      p.z -= Math.max(0, (p.z - 111) / 87) ** 2 * (0.047 * drop + 0.005 * drop * drop)
      p.x *= 1 - 0.122 * smooth((drop - 23) / 8) * smooth((p.z - 36) / 58)
      return p.addScaledVector(out, r)
    }
    const perimeter = 80
    const profile = [
      [0, -0.9, 0.76],
      [-0.4, 0.3, 0.23],
      [0, 0.97, 0.07],
      [1, 1.1, 0.12],
      [2, 1.17, 0.43],
      [2.45, 1.7, 0.16],
      [3.3, 2.25, 0.02],
      [5.8, 2.41, 0.03],
      [6.4, 2.05, 0.14],
      [7, 2.54, 0.02],
      [9.1, 2.56, 0.03],
      [17.9, 2.7, 0.07],
      [18.8, 2.56, 0.14],
      [21.3, 2.49, 0.12],
      [21.8, 2.66, 0.03],
      [24.8, 2.62, 0.08],
      [27.3, 2.3, 0.11],
      [28.8, 1.8, 0.15],
      [29.5, 1.3, 0.29],
      [29.8, 0.8, 0.41],
      [30.3, 0.38, 0.34],
      [31, -0.4, 0.29],
    ]
    for (const [a, c, name] of [
      [0, 4, 'stripe'],
      [4, 12, 'sole'],
      [12, 13, 'stripe'],
      [13, 21, 'sole'],
    ] as const) {
      const band = patch(
        name,
        perimeter,
        c - a,
        (u, v, i, j) => edgePoint(u * 16, ...(profile[a + j] as [number, number])),
        side > 0,
      )
      for (const [j, row] of band.entries())
        for (const vertex of row) {
          b.occlusion[vertex.id] = profile[a + j][2]
          b.uv[vertex.id * 2 + 1] = profile[a + j][0]
        }
    }
    // Vulcanised toe guard. Pinch the edges and form a lip around the
    // embossed panel. The narrow heel tape covers the butt joint at back.
    const guard = [
      [6, 2.2],
      [6.2, 3.4],
      [7.3, 4],
      [9.5, 4.1],
      [10, 3.88],
      [10.6, 4.2],
      [11.4, 4.3],
      [21, 4.31],
      [21.6, 4.14],
      [22.1, 3.9],
      [22.8, 4.04],
      [26.8, 3.7],
      [28.8, 3.1],
      [29.2, 1.7],
      [29.1, 1.1],
    ]
    for (const heel of [false, true]) {
      const n = heel ? 8 : 32
      const band = patch(
        heel ? 'sole' : 'bumper',
        n,
        guard.length - 1,
        (u, v, i, j) => {
          const [drop, r] = guard[j]
          const bevel = smooth(i - n + 1)
          const t = heel ? 16 - u * 0.89 : 4.62 * u
          return edgePoint(t, drop, heel ? 2.2 + (r - 2.2) * 0.68 - 0.85 * bevel : r - 1.32 * bevel)
        },
        heel ? side < 0 : side > 0,
      )
      for (const [j, row] of band.entries())
        for (const [i, vertex] of row.entries()) {
          b.occlusion[vertex.id] =
            0.34 * bell((j - 4) / 0.75) + 0.27 * bell((j - 9) / 0.8) + 0.26 * bell((i - n) / 0.65)
          b.uv[vertex.id * 2 + 1] = guard[j][0]
        }
    }
    // Recessed gum tread, with continuous rest UVs across the centreline.
    // Wrap the bumper under the toe, ahead of the darker inset tread.
    const wrapEnd = 16
    for (const [from, to, name] of [
      [0, wrapEnd, 'sole'],
      [wrapEnd, perimeter, 'stripe'],
    ] as [number, number, string][]) {
      let prev!: number[]
      for (let i = from; i <= to; i++) {
        const t = (i * 16) / perimeter
        const p = edgePoint(t, 31, -0.4)
        const rimRoll = roll(edgeAt(t).p)
        const row: number[] = []
        for (let j = 0; j <= 5; j++) {
          const q = p.clone()
          q.x *= 1 - j / 5
          q.z -= 4.3 * bell((i - wrapEnd) / 4) * smooth(j / 5)
          q.y -= 3.46 * smooth((53 - q.z) / 53) * smooth((q.z + 53) / 25) * smooth(j / 2)
          // Blend the lateral roll into a shallow, continuous transverse
          // arc. Leave the heel and forefoot contact patches level.
          q.y -= rimRoll * (1 - (1 - j / 5) ** 2)
          const id = (i === 0 || i === perimeter) && j ? row[0] : b.vertex(name, q, q.x, q.z - 300)
          if (name === 'sole') b.occlusion[id] = 0.06 + 0.55 * smooth(i / wrapEnd)
          if (j && i > from) {
            const a = prev[j - 1],
              d = prev[j],
              c = row[j - 1]
            if (i !== 1) {
              if (side > 0) b.tri(a, d, id)
              else b.tri(a, id, d)
            }
            if (i !== perimeter) {
              if (side > 0) b.tri(a, id, c)
              else b.tri(a, c, id)
            }
          }
          row.push(id)
        }
        prev = row
      }
    }

    // Fold the ends of each white tape into a rolled metal eyelet. The
    // two diagonal runs cross at different heights to avoid intersections.
    for (const [k, center] of sockets.entries()) {
      const t = eye(k),
        n = normal(t, bore(t))
      const along = surface(t + 0.01, bore(t))
        .sub(surface(t - 0.01, bore(t)))
        .normalize()
      const right = along.clone().cross(n)
      const rim = [
        [5.49, -1],
        [5.48, 0.17],
        [5.07, 0.96],
        [4.51, 1.22],
        [3.53, 1.08],
        [2.88, 0.41],
        [2.78, -1.23],
      ]
      const hole = patch('eyelets', 16, rim.length - 1, (u, v, i, j) => {
        const [r, d] = rim[j]
        return center
          .clone()
          .addScaledVector(n, d)
          .addScaledVector(along, r * Math.cos(tau * u))
          .addScaledVector(right, r * Math.sin(tau * u))
      })
      for (const [j, row] of hole.entries())
        for (const vertex of row) b.occlusion[vertex.id] = [0.66, 0.18, 0.05, 0, 0.03, 0.28, 0.84][j]
      if (k < eyelets - 1) {
        const top = side > 0
        const up = n.clone().add(normal(t + step, bore(t + step)))
        up.x = 0
        up.normalize()
        const face = up
          .clone()
          .lerp(V(0, 0, 1), 0.17 * smooth((9 - t) / 5))
          .normalize()
        // Keep a little slack behind each grommet and let the tape bow
        // across the padded centre of the tongue.
        cord(
          'laces',
          20,
          u => {
            const h = Math.abs(1 - 2 * u),
              sag = 1 - h * h
            const rise = (top ? 4.44 : 2.12) * Math.sin(Math.PI * u) ** 0.7
            const lead = 0.096 * smooth((10 - t) / 4) - 0.18 * bell((t - 6.66) / 1.46) + 0.024 * (top ? 1 : -1)
            const p = surface(t + step * u - lead * sag, bore(t + step * u) * h, 2.23)
            if (u > 0.5) p.x *= -1
            return p.addScaledVector(up, rise)
          },
          2.82,
          1.05,
          face,
          8,
          top ? 1 : -1,
        )
      }
    }
    cord(
      'laces',
      16,
      u => surface(eye(0) - 0.105 * (1 - u * u), bore(eye(0)) * u, 2.1 + 1.33 * (1 - u)),
      2.75,
      1,
      V(0, 0.8, 0.64),
      8,
    )
    // Tie at the top pair. Each eyelet, fold and tail has a continuous
    // path back to the knot. Roll the loose ends to expose the underside.
    const run = [
      V(0, knotY, knotZ),
      V(13 * side, knotY - 1, knotZ - 6),
      V(23 * side, knotY - 3, knotZ - 17),
      sockets.at(-1)!,
    ]
    cord('laces', 20, u => curve(run, 3 * u), 3, 0.98, V(0, 0, 1), 8)
    const loop = [V(0, knotY, knotZ), ...style.loop(side).map(p => V(...p)), V(0, knotY - 1, knotZ + 1)]
    const tail = [V(0, knotY, knotZ + 3), ...style.tail(side).map(p => V(...p))]
    const bowStart = b.regions.length
    for (const points of [loop, tail]) {
      for (const p of points) p.x *= side
      cord('laces', 28, u => curve(points, u * (points.length - 1)), points === loop ? 2.13 : 1.79, 0.99, V(0, 0, 1), 8)
    }
    const end = tail.at(-1)!,
      dir = end.clone().sub(tail.at(-2)!).normalize()
    cord('laces', 3, u => end.clone().addScaledVector(dir, 10 * u - 0.8), 1.37, 1.2, V(0, 0, 1), 8)
    for (let i = bowStart; i < b.regions.length; i++) b.bow[i] = smooth((style.loose - b.positions[i * 3 + 1]) / 32)
  }
  cord(
    'laces',
    16,
    u => V(1.5 * Math.sin(tau * u), knotY + 4 * Math.sin(tau * u), knotZ + 1 + 4 * Math.cos(tau * u)),
    3.27,
    1.6,
    V(0, 0, 1),
    8,
  )
}

// One program per set of fabric defines. The cut piece is constant for
// each draw, so the four rubber finishes can share the same pipeline.
// Whole and stitches keep the base fabric. Eyelets use the metal shader.
const piece = {
  whole: 0,
  stitches: 0,
  canvas: 1,
  tongue: 1,
  piping: 1,
  laces: 2,
  cap: 3,
  sole: 4,
  bumper: 5,
  stripe: 6,
} as const

// The light follows the relief, including at the toe where two directions
// of pressed grooves cross. Dimensions are from the cut in millimetres.
// Leave artist supplied normal, roughness and colour maps in control.
const relief = /* glsl */ `
  vec2 rubberGrid=vec2(mm.x+mm.y,mm.x-mm.y)*frequency;
  float visible=clothResolved(rubberGrid);
  vec2 groove=fract(rubberGrid+.5)-.5;
  vec2 bevel=smoothstep(vec2(.018),vec2(.195),abs(groove));
  vec2 roll=sin(3.14159*bevel)*sign(groove);
  vec2 crossCut=bevel.yx*roll;
  float inset=1.-bevel.x*bevel.y;
  abrasion-=panel*mix(.108,.46*inset-.06,visible);
  grain-=panel*visible*.52*vec2(crossCut.x+crossCut.y,crossCut.x-crossCut.y);
  finishDelta+=panel*visible*.14*inset;
`
const rubberDetail = /* glsl */ `
  vec2 mm=vFabricUV*1000.;
  float fleck=(clothRandom(floor(mm*1.62))-.5)*clothResolved(mm*1.62);
  float pebble=(clothRandom(floor(mm*1.4))-.5)*clothResolved(mm*1.4);
  float speckle=(clothRandom(floor(mm*vec2(.42,2.2)))-.5)*clothResolved(mm*vec2(.42,2.2));
  vec2 area=mm*vec2(.068,.12),cell=floor(area);
  vec2 blend=smoothstep(vec2(0.),vec2(1.),fract(area));
  float mottling=mix(mix(clothRandom(cell),clothRandom(cell+vec2(1,0)),blend.x),
                     mix(clothRandom(cell+vec2(0,1)),clothRandom(cell+1.),blend.x),blend.y)-.5;
  float abrasion=.14*fleck+.045*pebble+.071*speckle+.095*mottling;
  float finishDelta=.095*fleck+.043*pebble+.081*mottling;
  vec2 grain=vec2(fleck,speckle)*.21;
  if(g_highTopPiece==${piece.cap}){
    abrasion*=.42;
    finishDelta+=.105;
  }else if(g_highTopPiece==${piece.sole}){
    float wrap=1.-step(-60.,mm.y);
    float wear=smoothstep(17.,33.,mm.y);
    float ribs=cos(mm.y*2.75)*clothResolved(mm*vec2(.1,.437));
    grain.y+=.18*wrap*ribs;
    abrasion-=.06*wrap*(1.+ribs);
    abrasion-=wear*(.06+.12*pebble);
    finishDelta+=wear*.043;
  }else{
    bool tread=g_highTopPiece==${piece.stripe};
    float frequency=tread ? .092 : .218;
    float panel=tread ? 1.-step(-60.,mm.y) : smoothstep(9.,10.5,mm.y)*(1.-smoothstep(22.,23.3,mm.y));
    ${relief}
    if(tread){
      finishDelta+=panel*.17;
      if(!g_colorMapSet)diffuseColor.rgb*=mix(vec3(1.),vec3(2.42,1.96,1.43),panel);
    }
  }
  if(!g_colorMapSet)diffuseColor.rgb*=1.+abrasion;
  if(!g_roughnessMapSet)roughnessFactor=clamp(roughnessFactor+finishDelta,.08,1.);
  if(!g_normalMapSet&&!g_weaveNormalMapSet)
    normal=clothUnit(yarnBasis*vec3((slope+grain)*g_normalStrength,1.));
`
// A tight cotton braid on the exposed faces of the flat laces.
const cotton = /* glsl */ `
  vec2 yarn=clothUV*vec2(1240.,1050.);
  float weave=sin(6.28318*(yarn.x+.79*yarn.y))*sin(6.28318*(yarn.x-.79*yarn.y));
  float thread=clothResolved(yarn)*weave;
  if(!g_colorMapSet)diffuseColor.rgb*=1.+.22*thread;
  if(!g_normalMapSet&&!g_weaveNormalMapSet)
    normal=clothUnit(yarnBasis*vec3((slope+vec2(.19,-.11)*thread)*g_normalStrength,1.));
`
export function finish(material: MeshStandardMaterial, region: string): void {
  if (!Object.hasOwn(piece, region)) return
  const compile = material.onBeforeCompile,
    cache = material.customProgramCacheKey
  material.customProgramCacheKey = () => cache.call(material) + '-high-tops'
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.uniforms.g_highTopPiece = {value: piece[region as keyof typeof piece]}
    shader.fragmentShader =
      'uniform int g_highTopPiece;\n' +
      shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `
        if(g_kind==FAB_WOVEN){
          if(g_highTopPiece==${piece.laces}){
            ${cotton}
          }else if(g_highTopPiece>=${piece.cap}){
            ${rubberDetail}
          }
        }
        #include <lights_physical_fragment>
        if(g_kind==FAB_WOVEN && g_highTopPiece==${piece.canvas})material.specularColor*=.54;
      `,
      )
  }
}
