// Pullover block in millimetres above the fitted waist. The sleeve opening on
// the wearer's left extends over the upper arm in the fitting T pose. The
// turned neckline follows that seam when the arm comes down.
import type {WardrobeBody} from '../types/conform.ts'
import type {
  CollarBinding,
  CutFrame,
  CutRegions,
  KnitFront,
  PanelBuilder,
  PanelMesh,
  PatternToWorld,
} from '../types/garments.ts'
import type {GarmentItem} from '../types/state.ts'
import {CatmullRomCurve3, Quaternion, Vector3} from 'three'
import {waistHeight} from './pattern-fit.ts'
import {shoulderHeight} from './jacket-builder.ts'

const {PI, sin, cos, abs, sqrt} = Math
const tau = 2 * PI
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (t: number) => Math.max(0, Math.min(t, 1))
const smooth = (t: number) => {
  t = clamp(t)
  return t * t * (3 - 2 * t)
}
const bell = (t: number) => Math.exp(-t * t)
const wave = (t: number) => Math.tanh(1.35 * cos(t * tau))

// y, half width, front, back, side seam depth. Treat the jumper as a
// continuous surface across the chest, with extra room below the bust.
const block = [
  [-60, 155, 163, -58, 46],
  [0, 142, 157, -57, 44],
  [47, 143, 159, -64, 42],
  [88, 151, 161, -68, 40],
  [108, 164, 168, -73, 38],
  [138, 168, 177, -79, 32],
  [168, 169, 175, -85, 23],
  [194, 174, 163, -90, 17],
  [221, 177, 146, -93, 12],
  [247, 182, 123, -92, 6],
  [271, 190, 103, -89, 4],
  [298, 201, 78, -84, 2],
  [324, 206, 64, -74, 2],
  [345, 207, 57, -62, 1],
]
function measure(y: number, k: number) {
  const i = Math.max(
    0,
    Math.min(
      block.length - 2,
      block.findLastIndex(r => r[0] <= y),
    ),
  )
  const a = block[i],
    b = block[i + 1],
    p = block[i - 1] || a,
    q = block[i + 2] || b
  const d = b[0] - a[0],
    t = clamp((y - a[0]) / d)
  return (
    mix(a[k], b[k], smooth(t)) + d * t * (1 - t) * mix((b[k] - p[k]) / (b[0] - p[0]), (a[k] - q[k]) / (q[0] - a[0]), t)
  )
}

function sweaterCollar(
  b: PanelBuilder | null,
  item: Pick<GarmentItem, 'regions'>,
  world: PatternToWorld,
  scale: number,
  ease: number,
  crown: number,
  front: KnitFront,
  loweredPositions: number[] | null = null,
) {
  const fit = (item.regions as CutRegions).neckline.fit
  const height = Math.max(0.5, Math.min(1.65, fit.height * 0.01 || 1))
  const slope = Math.max(-14, Math.min(16, (fit.tilt ?? 12) - 12))
  // Paired section lines around the garment, from the covered shoulder over
  // the front to the exposed shoulder. The last edge turns over the sleeve.
  // Each row gives x,y,front z,back z for top and lower edge respectively.
  const lines = [
    [-87, crown + 25, 1, 1, -151, crown + 17, 1, 1],
    [-78, crown + 21, 41, -43, -142, crown + 3, 48, -54],
    [-59, 325, 64, -68, -108, 282, 83, -86],
    [-22, 304, 88, -83, -51, 250, 130, -100],
    [27, 285, 100, -88, 8, 226, 153, -106],
    [81, 275, 103, -89, 69, 207, 158, -106],
    [139, 267, 94, -95, 133, 191, 128, -103],
    [184, 265, 73, -81, 187, 187, 85, -82],
    [217, 269, 66, -74, 241, 197, 65, -78],
    [235, 300, 52, -55, 288, 244, 59, -75],
    [240, 317, -3, -3, 304, 303, -10, -10],
  ]
  if (loweredPositions)
    lines.splice(
      5,
      6,
      [81, 275, 103, -89, 69, 207, 158, -106],
      [135, 263, 101, -92, 124, 190, 147, -102],
      [184, 256, 86, -89, 176, 177, 109, -95],
      [222, 252, 66, -72, 218, 170, 79, -86],
      [237, 244, 42, -48, 237, 165, 44, -53],
      [244, 238, -3, -3, 246, 163, -5, -5],
    )
  const profile = (k: number) => {
    const point = (p: number[], back: boolean) => new Vector3(p[k], p[k + 1], p[k + (back ? 3 : 2)])
    return new CatmullRomCurve3(
      [
        ...lines.map(r => point(r, false)),
        ...lines
          .slice(1, -1)
          .reverse()
          .map(r => point(r, true)),
      ],
      true,
    )
  }
  const top = profile(0),
    low = profile(4)
  // Follow both edges around to the inside facing. The bottom rolls out a
  // little farther where the knit doubles back, casting a narrow shadow.
  const turns = [
    [0.045, -10],
    [0.009, -8],
    [-0.015, -4],
    [-0.008, 1],
    [0.03, 4.6],
    [0.09, 5.2],
    [0.16, 3.2],
    [0.27, 1],
    [0.45, 0],
    [0.65, 1],
    [0.81, 1.8],
    [0.9, 3.9],
    [0.96, 4],
    [1, 1],
    [1.014, -3],
    [1, -7],
    [0.958, -10],
    [0.76, -11],
    [0.4, -11],
    [0.045, -10],
  ]
  const count = 256
  let prev!: number[]
  for (let j = 0; j <= count; j++) {
    const u = j / count
    const a = low.getPoint(u),
      c = top.getPoint(u)
    const tangent = top.getTangent(u).add(low.getTangent(u))
    const outward = new Vector3().crossVectors(tangent, c.clone().sub(a)).normalize()
    const rib = u * 32
    const level = clamp((c.x + 80) / 280)
    const drop = slope * (0.36 - level) * 2
    const tilt = 1 - smooth((c.x - 147) / 75)
    const ring: number[] = []
    for (const [v, r] of turns) {
      const p = c.clone().lerp(a, (1 - v) * height)
      p.y += tilt * drop + 1.4 * sin(9 * tau * u + v) + 0.55 * cos(rib * tau)
      // Keep the folded edge outside the front even on a fuller fit.
      // Move both faces together to preserve the thickness of the roll.
      if (p.z > 65) p.z = Math.max(p.z, front(p.x, p.y, p.z, 20))
      const relaxed = 1.8 * sin(tau * (11 * u + 0.09 * v)) + 0.95 * sin(tau * (5 * u - 0.17 * v))
      p.addScaledVector(outward, r + ease + relaxed + 1.7 * wave(rib))
      const xyz = world(p.x, p.y, p.z)
      if (loweredPositions) loweredPositions.push(...xyz)
      else ring.push(b!.vertex('neckline', xyz, rib * 0.032, v * 0.072 * height * scale))
    }
    if (j)
      for (let k = 1; k < ring.length; k++) {
        b!.quad(prev[k - 1], ring[k - 1], ring[k], prev[k])
      }
    prev = ring
  }
}

// The exposed shoulder spans the arm and chest. Binding this part to the
// closest skin alone would concertina the fold when the arm comes down.
// Cut a second collar around the lowered arm and blend in chest space.
export function bindSweaterCollar(
  body: Pick<WardrobeBody, 'jointNames'>,
  ref: Pick<CutFrame, 'positions' | 'joints' | 'rotations'>,
  item: Pick<GarmentItem, 'regions'>,
  cut: Pick<PanelMesh, 'regions' | 'positions'>,
): CollarBinding {
  const first = cut.regions.indexOf('neckline')
  if (first < 0) return () => {}
  const bone = (name: string) => body.jointNames.indexOf(name)
  const chest = bone('spine_05'),
    neck = bone('neck_01'),
    arm = bone('upperarm_l'),
    elbow = bone('lowerarm_l')
  const origin = new Vector3().fromArray(ref.joints, 3 * neck)
  const inv = new Quaternion().fromArray(ref.rotations, 4 * chest).invert()
  // The spread and lowered cuts share the same station indexing.
  const {offset = 14, ease = 0} = (item.regions as CutRegions).whole.fit
  const extra = Math.max(-5, Math.min(40, offset - 14 + ease * 0.93))
  const waist = waistHeight(ref),
    mm = (origin.y - waist) / 328
  const crown = shoulderHeight(body, ref, waist, mm),
    target: number[] = []
  sweaterCollar(
    null,
    item,
    (x, h, z) => [x * mm, (h - 328) * mm, (z - 7) * mm],
    mm * 1000,
    extra,
    crown,
    knitFront(ref, origin, waist, mm),
    target,
  )
  const p = new Vector3(),
    q = new Vector3(),
    center = new Vector3(),
    rotation = new Quaternion()
  return (frame, out) => {
    rotation.fromArray(frame.rotations, 4 * chest).multiply(inv)
    center.fromArray(frame.joints, 3 * neck)
    p.fromArray(frame.joints, 3 * elbow)
      .sub(q.fromArray(frame.joints, 3 * arm))
      .normalize()
    const drop = -p.dot(q.set(0, 1, 0).applyQuaternion(rotation))
    if (drop < 0.005) return
    const lower = clamp(drop / 0.975),
      adjust = smooth(drop / 0.34)
    for (let j = 0, i = first * 3; j < target.length; j += 3, i += 3) {
      p.fromArray(cut.positions, i).sub(origin)
      const weight = adjust * smooth((p.x - 0.064) / 0.078)
      if (!weight) continue
      // The rolled edge travels on an arc around the upper arm, clearing
      // the sleeve in intermediate poses instead of cutting across it.
      const lift = mm * 4 * lower * (1 - lower) * smooth((p.x - 0.164) / 0.084)
      p.lerp(q.fromArray(target, j), lower)
      p.x += 18 * lift
      p.y += 24 * lift
      p.applyQuaternion(rotation).add(center)
      q.fromArray(out, i).lerp(p, weight).toArray(out, i)
    }
  }
}

// Fit a smooth front over the actual torso in block coordinates. The knit
// spans hollows horizontally and hangs farther below a contact than above
// it. Use the envelope before adding the cable relief, so the emergency
// collision projection doesn't flatten the ribs against the skin.
let front:
  | {x: number; z: number; waist: number; mm: number; positions: unknown; copy: ArrayLike<number>; surface: KnitFront}
  | undefined
function knitFront(frame: Pick<CutFrame, 'positions'>, neck: Vector3, waist: number, mm: number): KnitFront {
  const p = frame.positions
  if (
    front &&
    front.x === neck.x &&
    front.z === neck.z &&
    front.waist === waist &&
    front.mm === mm &&
    front.positions === p &&
    front.copy.length === p.length &&
    p.every((v, i) => v === front!.copy[i])
  )
    return front.surface
  const surface = knitEnvelope(p, neck, waist, mm)
  front = {x: neck.x, z: neck.z, waist, mm, positions: p, copy: p.slice(), surface}
  return surface
}
function knitEnvelope(p: CutFrame['positions'], neck: Vector3, waist: number, mm: number): KnitFront {
  const points: number[][] = []
  for (let i = 0; i < p.length; i += 3) {
    const x = (p[i] - neck.x) / mm,
      y = (p[i + 1] - waist) / mm,
      z = (p[i + 2] - neck.z) / mm + 7
    if (abs(x) < 160 && y > -80 && y < 310 && z > 45) points.push([x, y, z])
  }
  // Sample the envelope once per cut. Interpolate between stations to
  // keep adjacent rows and the turned waistband on the same surface.
  const spans = Array.from({length: 33}, (_, k) => 1 - smooth((abs(k * 10 - 160) - 30) / 95))
  const grid = Array.from({length: 33}, (_, j) => {
    const row = new Float32Array(33)
    const y = j * 10 - 50
    const gather = smooth((y - 50) / 60)
    const width = spans.map(s => 45 + (90 + 280 * gather) * s)
    let floor = 0
    for (const [px, py, pz] of points) {
      const dy = y - py
      const depth = pz - (dy * dy) / (dy < 0 ? 70 + 65 * gather : 52)
      if (depth < 45 || depth <= floor) continue
      for (let k = 0; k < row.length; k++) {
        if (depth <= row[k]) continue
        const x = k * 10 - 160,
          dx = x - px
        row[k] = Math.max(row[k], depth - (dx * dx) / width[k])
      }
      floor = row[0]
      for (let k = 1; k < row.length; k++) if (row[k] < floor) floor = row[k]
    }
    return row
  })
  return (x: number, y: number, z: number, clearance: number) => {
    const weight = (1 - smooth((abs(x) - 100) / 55)) * (1 - smooth((y - 192) / 62))
    if (!weight) return z
    const u = 16 + x * 0.1,
      v = Math.max(0, 5 + y * 0.1),
      i = Math.floor(u),
      j = Math.floor(v)
    const at = (row: Float32Array) => mix(row[i], row[i + 1], u - i)
    const support = mix(at(grid[j]), at(grid[j + 1]), v - j)
    if (!support) return z
    return mix(z, support + clearance, weight)
  }
}

// Convex torso sections in pattern millimetres. Sample tangent planes on
// both sides of the wearer. A vertical falloff bridges the lower fold and
// stops the knit copying every hollow between adjacent rows of skin.
function torsoRings(frame: Pick<CutFrame, 'positions'>, neck: Vector3, waist: number, mm: number) {
  const p = frame.positions
  const axes = Array.from({length: 48}, (_, i) => [sin((tau * i) / 48), cos((tau * i) / 48)])
  const rows = Array.from({length: 28}, () => new Float32Array(axes.length).fill(-Infinity))
  const below = axes.map(([, nz]) => 32 + 83 * Math.max(0, nz) ** 4),
    above = axes.map(([, nz]) => 32 + 16 * Math.max(0, nz) ** 4)
  for (let i = 0; i < p.length; i += 3) {
    const x = (p[i] - neck.x) / mm,
      y = (p[i + 1] - waist) / mm,
      z = (p[i + 2] - neck.z) / mm + 7
    if (abs(x) > 182 || y < -95 || y > 196) continue
    const low = Math.max(0, Math.ceil((y - 30) / 10)),
      high = Math.min(rows.length - 1, Math.floor((y + 100) / 10))
    for (let k = 0; k < axes.length; k++) {
      const [nx, nz] = axes[k],
        dot = x * nx + z * nz
      for (let j = low; j <= high; j++) {
        const row = rows[j]
        if (!(dot > row[k])) continue
        const dy = j * 10 - 50 - y
        const h = dot - (dy * dy) / (dy < 0 ? below[k] : above[k])
        if (h > row[k]) row[k] = h
      }
    }
  }
  return (a: number, y: number, side: number, ease: number) => {
    const u = Math.max(0, Math.min(rows.length - 1.001, 5 + y / 10)),
      j = Math.floor(u)
    const plane = (k: number) => mix(rows[j][k], rows[j + 1][k], u - j)
    const cx = (plane(12) - plane(36)) * 0.5,
      cz = (plane(0) - plane(24)) * 0.5
    const dx = sin(a),
      dz = side * cos(a)
    let r = Infinity
    for (let k = 0; k < axes.length; k++) {
      const [nx, nz] = axes[k],
        dot = nx * dx + nz * dz
      if (dot > 0.01) r = Math.min(r, (plane(k) + ease - nx * cx - nz * cz) / dot)
    }
    return [cx + r * dx, cz + r * dz]
  }
}

export function sweaterBody(
  b: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: CutFrame,
  item: Pick<GarmentItem, 'regions'>,
): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name))
  const neck = joint('neck_01'),
    waist = b.waist,
    scale = (b.scale = (neck.y - waist) / 0.328),
    mm = scale * 0.001
  const world = (x: number, h: number, z: number) => [neck.x + x * mm, waist + h * mm, neck.z + (z - 7) * mm]
  const {ease = 0, offset = 14, length = 100} = (item.regions as CutRegions).whole.fit
  const extra = Math.max(-5, Math.min(40, offset - 14 + ease * 0.93))
  const crown = shoulderHeight(body, frame, waist, mm)
  const front = knitFront(frame, neck, waist, mm)
  const rings = torsoRings(frame, neck, waist, mm)
  const start = 45 + Math.max(-93, Math.min(51, (100 - length) * 2.69))
  const slope = Math.max(-14, Math.min(16, ((item.regions as CutRegions).neckline.fit.tilt ?? 12) - 12))
  const allowance = Math.max(4, offset * 0.56 + ease * 0.93)
  const hem = (x: number) => start + 3 * cos(x * 0.018) + 1.15 * sin(x * 0.042)
  b.hem = (x: number) => waist + hem((x - neck.x) / mm) * mm
  // v=0 at the underarm, v=1 at the shoulder. s spans either half of
  // the circumference from -1 at the high side to +1 at the low side.
  function panel(s: number, v: number, back: boolean, band = false, turn = 0) {
    const sign = s < 0 ? -1 : 1,
      side = back ? -1 : 1
    const t = band ? 0 : clamp(v),
      a = s * PI * 0.5
    const spread = smooth(t)
    const d = abs(s)
    const x0 = sin(a) * (169 + extra)
    const x1 = s * (s > 0 ? 235 : 169)
    const xUpper = mix(x0, x1, spread)
    // Slope the covered side from the collar to the measured sleeve head.
    // Keep the opposite side open until it wraps around the upper arm.
    const cover = crown + 9 + 0.35 * extra + 6 * smooth((x1 + 169) / 76)
    const tip = mix(cover, 273, smooth((x1 + 93) / 132)) - 19 * smooth((x1 - 30) / 102) + 57 * smooth((x1 - 200) / 35)
    const high = tip + slope * (0.36 - clamp((x1 + 80) / 280)) * 2 * (1 - smooth((x1 - 147) / 75))
    const hemline = hem(x0)
    const base = hemline + 45
    const y = band ? mix(hemline, base, v) : v <= 0 ? mix(168, base, -v) : mix(168, high, t)
    const slack = band ? 0 : bell((y - base - 17) / 23)
    const taper = smooth((y - base) / 24)
    const width = measure(y, 1) + extra - 10 * (1 - taper) * smooth((y - 55) / 40) + slack * 3
    let x = v > 0 && !band ? xUpper : width * sin(a)
    const seam = measure(y, 4)
    const depth = (measure(y, back ? 3 : 2) - seam) * side + extra
    const power = back ? 2.55 : 2.4 + 1.95 * smooth((y - 63) / 64) * (1 - smooth((y - 175) / 70))
    const r = abs(x) / Math.max(abs(x), width)
    const arc = depth * sqrt(Math.max(0, 1 - r ** power))
    const cap = sqrt(clamp((high - y) / 36 + smooth((x1 + 106) / 32) * (1 - smooth((x1 - 185) / 50))))
    const shoulder = sin(PI * t) ** 0.5 * (back ? 62 : sign < 0 ? 74 : 63)
    const reach = smooth((d - 0.68) / 0.32)
    // Keep the two faces apart where they pass in front of and behind
    // the exposed deltoid. The opening narrows only as it meets the sleeve.
    const arm = smooth((x - 103) / 59) * smooth(t * 3) * (1 - smooth((d - 0.88) / 0.12))
    const under = back ? 69 : 58
    let z = seam + side * mix(mix(arc * cap, shoulder, band ? 0 : reach * smooth(1 + 3 * v)), under, arm)
    const fitted = 1 - smooth((y - 153) / 62)
    if (fitted) {
      const clearance = allowance + smooth((y - base) / 35) + 5 * smooth((y - 150) / 35)
      const [px, pz] = rings(a, y, side, clearance)
      x = mix(x, px, fitted)
      z = mix(z, pz, fitted)
    }
    // Allow the front to settle slightly into the span instead of drawing
    // a perfectly flat chord. Blend back to the same seam on both faces.
    if (!back && d < 0.62) {
      const bridge = front(x, y, z, allowance + 2)
      z = mix(z, bridge, (1 - smooth((d - 0.32) / 0.3)) * smooth((y - 55) / 60))
    }
    const u = s * 3.5
    const irregular = sin(11 * a + 0.004 * y) + 0.75 * sin(17 * a - 0.006 * y)
    const wrinkles = slack * (2.1 * sin(21 * a + 0.01 * y) + 1.7 * irregular) + 0.95 * irregular
    const bump = turn + (band ? 1.12 * wave(2 * u) : 1.65 * wave(u)) + wrinkles
    const radial = mix(a, a * (1 - spread * 0.78), smooth(t * 5))
    const edge = smooth((d - 0.7) / 0.3) * smooth(t * 2)
    return world(x + bump * sin(radial) * (1 - edge), y, z + side * bump * cos(radial) * (1 - edge) * (s < 0 ? cap : 1))
  }
  b.armhole = (sign: number, t: number, back = false) => panel(sign, t, back)
  const cols = 112,
    edges: number[][] = []
  for (const back of [false, true]) {
    function build(region: string, rows: number[][]) {
      let prev: number[] | undefined
      for (const [v, turn] of rows) {
        const row: number[] = []
        for (let j = 0; j <= cols; j++) {
          const s = (j * 2) / cols - 1,
            band = region === 'waistband'
          const p = panel(s, v, back, band, turn)
          const u = 0.224 * s
          const y = band ? v * 0.045 * scale : p[1] - b.hem!(p[0]) - 0.045 * scale
          row.push(b.vertex(region, p, back ? -u : u, y))
          if (prev && j) {
            if (back) b.quad(prev[j - 1], row[j - 1], row[j], prev[j])
            else b.quad(prev[j - 1], prev[j], row[j], row[j - 1])
          }
        }
        prev = row
      }
      if (region === 'bodice') edges.push(prev!)
    }
    const rows: number[][] = []
    for (let i = 0; i < 15; i++) rows.push([i / 15 - 1, 0])
    for (let i = 0; i <= 40; i++) rows.push([0.5 - 0.5 * cos((PI * i) / 40), 0])
    build('bodice', rows)
    build('waistband', [
      [0.93, -3],
      [0.25, -3.5],
      [0.09, -3.5],
      [0.015, -3],
      [-0.013, -1],
      [0, 2],
      [0.05, 3.5],
      [0.14, 3],
      [0.27, 1.2],
      [0.51, 0.8],
      [0.74, 1.3],
      [0.88, 2.3],
      [0.96, 3.4],
      [1.025, 2.5],
      [1.05, -1],
      [0.98, -3],
    ])
  }
  const first = b.positions.length / 3
  sweaterCollar(b, item, world, scale, extra, crown, front)
  sewFacing(b, edges, first, scale)
}

// The two bodice edges meet at the covered shoulder. Map their pattern
// notches to the inside turn of the rib. Use every edge on both sides
// despite their different sampling densities. The facing has its own UVs.
function sewFacing(b: PanelBuilder, edges: number[][], first: number, scale: number) {
  const notches = [
    [20, 0],
    [24, 8],
    [32, 22],
    [48, 36],
    [64, 53],
    [80, 70],
    [96, 87],
    [104, 97],
    [108, 109],
    [112, 128],
  ]
  const course = (i: number) => {
    const k = notches.findIndex(([x]) => x >= i)
    if (!k) return 0
    const [x, a] = notches[k - 1],
      [y, c] = notches[k]
    return mix(a, c, (i - x) / (y - x))
  }
  for (const [back, edge] of edges.entries()) {
    const index = (j: number) => (back ? 256 - j : j)
    const fold = (j: number) => first + index(j) * 20 + 16
    const seam = (i: number) => {
      const start = edge[i] * 3
      return b.vertex('bodice', b.positions.slice(start, start + 3), index(course(i)) * 0.004, 0.054 * scale)
    }
    let i = notches[0][0],
      j = 0,
      inner = seam(i)
    while (i < edge.length - 1 || j < 128) {
      const a = fold(j),
        c = inner
      let next: number
      if (i < edge.length - 1 && (j === 128 || course(i + 1) <= j + 1)) next = inner = seam(++i)
      else next = fold(++j)
      if (back) b.tri(a, c, next)
      else b.tri(a, next, c)
    }
  }
}
