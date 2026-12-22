import {ClampToEdgeWrapping} from 'three'
import type {DataTexture, Mesh, MeshPhysicalMaterial} from 'three'
import {topology} from '../math/mesh.ts'
import {creaseNormals} from './ease.ts'
import {
  min,
  max,
  sin,
  cos,
  abs,
  exp,
  atan2,
  sqrt,
  clamp,
  bell,
  smooth,
  mix,
  createGeometry,
  weights,
  finish,
  textile,
  texture,
  mode,
  draw,
  release,
  colors,
  tint,
} from './core.ts'
import type {
  ContactLimit,
  FabricEase,
  FabricPoint,
  FabricVertex,
  GarmentGeometry,
  KneeKnot,
  RelaxedVertex,
  TailoredPiece,
  WardrobeBody,
  WardrobeFrame,
  WardrobeLook,
} from '../types/conform.ts'

const hems = [
  0, 0.0016, 0.003, 0.0045, 0.007, 0.011, 0.021, 0.026, 0.0276, 0.029, 0.031, 0.035, 0.044, 0.058, 0.076, 0.1, 2,
]
function fabricPoint(outer: boolean, x: number, y: number, z: number, length: number): FabricPoint {
  const X = abs(x)
  if (outer) {
    const cuff = 0.525 * (0.471 - X) + 0.606 * (y - 0.989) + 0.597 * (0.146 - z) - 0.021
    const waist = y - 1.099 + 0.24 * smooth(0.17, 0.26, X) - 0.007 * cos(x * 22)
    const neck = 1.449 - y - 0.053 * smooth(0.001, 0.086, z) + 0.12 * smooth(0.052, 0.157, X)
    const d = min(cuff, neck, waist)
    const side = smooth(0.158, 0.24, X)
    const u = max(X, 0.68 * max(0, -z)) / 0.57
    return {d, edge: d === neck ? 2 : d === cuff ? 1 : 0, u, v: (y - 0.81) / 0.74, x, y, z, side}
  }
  const ankle = 0.126 - 0.034 * length + 0.091 * max(0, -length)
  const top = 1.065 + 0.006 * smooth(0.025, 0.15, X)
  const d = X > 0.226 ? -1 : min(top - y, y - ankle)
  const side = smooth(0.044, 0.118, X)
  const axis = 0.135 - 0.042 * smooth(0.12, 0.78, y) - 0.086 * smooth(0.74, 0.88, y)
  const front = 0.013 + 0.023 * smooth(0.55, 0.8, y) - 0.022 * bell((y - 0.28) / 0.13)
  const angle = abs(atan2(z - front, X - axis))
  const u = angle / Math.PI,
    v = (y - ankle) / (top - ankle)
  return {d, edge: y < (ankle + top) * 0.5 ? 1 : 2, u, v, x, y, z, side}
}

// Intersect the pattern with the neutral skin triangles. Even a narrow seam
// or folded lip gets a continuous ring of its own, independent of mesh density.
function cut(body: WardrobeBody, outer: boolean, length: number): TailoredPiece {
  const {anchor: p, triangles: tri} = body,
    n = p.length / 3
  const points = new Array<FabricPoint>(n),
    vertices: FabricVertex[] = [],
    index: number[] = [],
    cache = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const v = (points[i] = fabricPoint(outer, p[i * 3], p[i * 3 + 1], p[i * 3 + 2], length))
    // Snap cuts close to an existing edge to avoid micrometre-wide slivers.
    if (v.d >= -0.00027 && v.d < 0.101) for (const h of hems) if (abs(h - v.d) < 0.00027) v.d = h
  }
  function add(a: number, b: number, row: number): number {
    if (b < a) {
      const t = a
      a = b
      b = t
    }
    const id = (a * n + b) * 32 + row
    if (cache.has(id)) return cache.get(id)!
    const A = points[a],
      B = points[b]
    const t = a === b ? 0 : (hems[row] - A.d) / (B.d - A.d)
    const L = a === b ? A : fabricPoint(outer, mix(A.x, B.x, t), mix(A.y, B.y, t), mix(A.z, B.z, t), length)
    const k = vertices.length
    vertices.push({...L, d: a === b ? A.d : hems[row], a, b, t} as FabricVertex)
    cache.set(id, k)
    return k
  }
  const poly: number[] = []
  for (let f = 0; f < tri.length; f += 3) {
    const d0 = points[tri[f]].d,
      d1 = points[tri[f + 1]].d,
      d2 = points[tri[f + 2]].d
    const lo = min(d0, d1, d2),
      hi = max(d0, d1, d2)
    if (hi <= 0) continue
    for (let row = 0; row < hems.length - 1; row++) {
      const low = hems[row],
        high = hems[row + 1]
      if (low > hi) break
      if (high < lo) continue
      poly.length = 0
      for (let k = 0; k < 3; k++) {
        const a = tri[f + k],
          b = tri[f + ((k + 1) % 3)]
        const u = points[a].d,
          v = points[b].d
        if (u >= low && u <= high) poly.push(add(a, a, 0))
        if (u < low && v > low) poly.push(add(a, b, row))
        if (u < high && v > high) poly.push(add(a, b, row + 1))
        if (u > high && v < high) poly.push(add(a, b, row + 1))
        if (u > low && v < low) poly.push(add(a, b, row))
      }
      for (let k = 2; k < poly.length; k++) index.push(poly[0], poly[k - 1], poly[k])
    }
  }
  const geometry = createGeometry(vertices.length, index)
  const attrs = geometry.attributes
  for (let k = 0; k < vertices.length; k++) {
    const {a, b, t, u, v} = vertices[k]
    weights(body, attrs, k, [a, b], [1 - t, t])
    attrs.uv.setXY(k, clamp(u), clamp(v))
  }
  const topo = topology(vertices.length, index)
  const active: RelaxedVertex[] = []
  for (let i = 0; i < vertices.length; i++) {
    const {d, x, y, z} = vertices[i]
    const X = abs(x)
    const side = smooth(0.096, 0.054, z)
    const axilla =
      smooth(0.063 + 0.011 * side, 0.028 + 0.01 * side, abs(X - 0.18)) *
      smooth(0.088 + 0.011 * side, 0.046 + 0.023 * side, abs(y - 1.253 - 0.003 * side))
    const elbow = smooth(0.103, 0.044, abs(X - 0.319)) * smooth(0.074, 0.033, abs(y - 1.154)) * smooth(-0.023, 0.022, z)
    const collar = smooth(0.122, 0.074, X) * smooth(1.378, 1.435, y)
    const seat = smooth(0.084, 0.029, X) * smooth(0.124, 0.062, abs(y - 0.786))
    vertices[i].pressure = outer ? max(axilla, collar, 0.89 * elbow) : seat
    vertices[i].bend = outer ? 0 : smooth(0.022, -0.023, z) * smooth(0.119, 0.051, abs(y - 0.48))
    vertices[i].sleeve = outer ? smooth(0.139, 0.08, abs(X - 0.39)) * smooth(0.185, 0.113, abs(y - 1.042)) : 0
    if (d < 0.027) continue
    const chest = outer ? smooth(0.208, 0.144, abs(x)) * smooth(0.012, 0.081, z) * smooth(1.4, 1.33, y) : 0
    const tight = 1 - smooth(0.056, 0.109, d)
    const relax = (1 - tight) * (outer ? 0.28 + 0.58 * chest : 0.27) * (1 - vertices[i].pressure)
    active.push({i, relax, passes: chest > 0.01 ? 22 : 5})
  }
  const bridge = outer ? [] : kneePattern(vertices)
  return {
    vertices,
    geometry,
    topo,
    active,
    bridge,
    work: new Float32Array(3 * vertices.length),
    source: new Float32Array(3 * vertices.length),
    normal: new Float32Array(3 * vertices.length),
  }
}

// Across a deep knee flex the calf and thigh can almost touch. The back of
// the trouser leg should span that crease instead of following its interior.
function kneePattern(vertices: FabricVertex[]): KneeKnot[] {
  const pins = [0.343, 0.619]
  const rows = pins.map(y => vertices.flatMap((v, i) => (abs(v.y - y) < 0.017 && v.z < 0.016 ? [i] : [])))
  const knots: KneeKnot[] = []
  for (let i = 0; i < vertices.length; i++) {
    const {x, y, z} = vertices[i]
    const blend = smooth(0.137, 0.085, abs(y - 0.481)) * smooth(0.016, -0.027, z)
    if (!blend) continue
    const t = clamp((y - pins[0]) / (pins[1] - pins[0]))
    const edges = rows.map((band, k) => {
      const sx = x + (x < 0 ? -1 : 1) * (0.114 - (k ? 0.103 : 0.121)) * -1
      const out: [id: number, weight: number][] = []
      let sum = 0
      for (const id of band) {
        const v = vertices[id]
        if (abs(v.x - sx) > 0.032) continue
        const w = bell((v.x - sx) / 0.013) * bell((v.y - pins[k]) / 0.012)
        out.push([id, w])
        sum += w
      }
      for (const pair of out) pair[1] *= (k ? t : 1 - t) / sum
      return out
    })
    if (edges.every(a => a.length)) knots.push({i, blend, weights: edges.flat()})
  }
  return knots
}

// Subtle sportswear panel seams, centre zip and pocket welts in the same
// atlas as the twill. This keeps the details present in a standard GLB.
function panelTexture(outer: boolean): DataTexture {
  const w = 512,
    h = 1024,
    bytes = new Uint8Array(w * h * 4)
  const line = (d: number, width: number): number => smooth(width + 0.0009, width - 0.0005, abs(d))
  let seed = 65391
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w,
        v = (j + 0.5) / h
      const x = u * 0.57,
        y = 0.81 + 0.74 * v
      let value = 226
      if (outer) {
        const seam = y - 1.321 + 0.048 * sin(x * 15 - 0.4) + 0.37 * max(0, x - 0.2)
        value += seam > 0.0 ? 10 : -3
        value += 16 * line(seam, 0.0025) - 28 * line(seam - 0.003, 0.001)
        const pocket = x - 0.056 - 0.44 * (y - 1.147)
        const end = smooth(1.135, 1.144, y) * smooth(1.229, 1.222, y)
        value += end * (21 * line(pocket, 0.005) - 37 * line(pocket - 0.002, 0.0015))
        const zip = smooth(0.009, 0.006, x)
        value +=
          zip * (8 + 9 * cos(1400 * y)) -
          72 * line(x - 0.001, 0.0014) +
          22 * line(x - 0.004, 0.001) -
          30 * line(x - 0.008, 0.001)
        value +=
          smooth(0.25, 0.31, x) *
          (13 * line(y - 1.085 + 0.45 * (x - 0.38), 0.02) - 28 * line(y - 1.076 + 0.45 * (x - 0.38), 0.006))
        value += 8 * sin(800 * x) * smooth(1.14, 1.129, y)
      } else {
        const seam = (u - 0.1 - 0.016 * cos(v * 6)) * 0.25
        value += -22 * smooth(0.012, -0.012, seam) + 21 * line(seam, 0.002) - 32 * line(seam - 0.0038, 0.0013)
        const welt = (v - 0.87 + 0.37 * u) * 0.46
        value += smooth(0.14, 0.12, u) * (24 * line(welt, 0.005) - 39 * line(welt - 0.001, 0.002))
        value += 13 * cos(296 * u) * max(smooth(0.033, 0.026, v), smooth(0.965, 0.971, v))
      }
      seed = (Math.imul(1664525, seed) + 1013904223) | 0
      const c = max(0, min(255, value + (10 * seed) / 2147483648)),
        k = (j * w + i) * 4
      bytes[k] = bytes[k + 1] = bytes[k + 2] = c
      bytes[k + 3] = 255
    }
  const map = texture(bytes, w, h, 'Panel stitching')
  map.wrapS = map.wrapT = ClampToEdgeWrapping
  return map
}

function easeAt(v: FabricVertex, outer: boolean, fit: number): FabricEase {
  const {d, x, y, z, u, edge} = v
  const X = abs(x)
  const rib = smooth(0.031, 0.076, d)
  const hem =
    0.0025 +
    0.0012 * bell((d - 0.002) / 0.0016) +
    0.0008 * bell((d - 0.028) / 0.002) -
    0.0007 * bell((d - 0.031) / 0.0022)
  const seam = smooth(0.012, 0.005, d) * smooth(0.001, 0.003, d)
  // Gathering happens mostly below the shoulders and either side of the
  // spinal channel. Preserve the shoulder seam and bridge that narrow groove.
  const armhole = smooth(1.282, 1.191, y)
  const elbow = 1 - 0.89 * smooth(0.096, 0.042, abs(y - 1.142)) * smooth(0.17, 0.252, X)
  const spine = 1 - smooth(0.062, 0.018, X) * smooth(-0.032, -0.081, z)
  const anchor = outer ? armhole * elbow * spine : 1 - smooth(0.75, 0.895, y)
  const f = 0.5 + 0.325 * fit * anchor
  let space: number,
    fold: number,
    t = 0,
    tone = 1
  if (outer) {
    const sleeve = smooth(0.211, 0.29, X)
    const inside = smooth(0.018, -0.053, z)
    const inner = smooth(0.04, 0.1, X) * smooth(0.175, 0.11, X)
    const elbow = bell((X - 0.343) / 0.045) * bell((y - 1.149) / 0.075)
    const lower = bell((y - 1.16) / 0.086)
    const cuff = bell((d - 0.071) / 0.043)
    const tension = sin(y * 127 + X * 32 + z * 68) + 0.55 * sin(y * 198 - X * 40 + z * 97)
    const sweep = sin(67 * y + 13 * x + 14 * z) + 0.49 * sin(102 * y - 27 * x - 30 * z)
    space = mix(0.006 + 0.017 * f, 0.007 + 0.021 * f, sleeve) + 0.006 * lower + 0.005 * cuff
    fold = 0.0028 * sweep + 0.0028 * (0.15 + elbow + 0.68 * cuff) * tension + 0.002 * lower * sin(82 * x + 32 * y)
    const yoke = 1.321 - 0.048 * sin(X * 15 - 0.4) - 0.37 * max(0, X - 0.2)
    const chest = smooth(0.076, 0.029, abs(y - yoke)) * smooth(0.06, 0.105, X)
    t = 0.047 * chest + 0.17 * smooth(0.006, 0.002, X) * smooth(0.019, 0.075, z)
    t += 0.32 * seam + 0.21 * bell((d - 0.028) / 0.0012)
    tone += 0.085 * chest - 0.15 * smooth(0.037, 0.028, d) - 0.08 * inside * inner
    if (edge === 2) space *= 0.55
    const pit = smooth(0.106, 0.151, X) * smooth(0.309, 0.248, X) * bell((y - 1.223) / 0.115)
    space *= 1 - 0.91 * pit
    fold *= 1 - 0.96 * pit
  } else {
    const thigh = smooth(0.52, 0.78, y)
    const seat = smooth(0.73, 0.87, y)
    const knee = bell((y - 0.46) / 0.073),
      cuff = bell((d - 0.076) / 0.058)
    const bias = sin(y * 104 + 23 * x - 31 * z) + 0.46 * cos(y * 167 - 40 * x + 35 * z)
    const roll = 0.54 * sin(20 * x + 37 * z + y * 35) + 0.46 * sin(42 * x - 58 * z + y * 23)
    const sidewall = 1 - smooth(0.48, 0.85, u)
    space = mix(0.01 + 0.024 * f, 0.003 + 0.01 * f, seat) + 0.005 * cuff
    fold = 0.0024 * (knee + 0.72 * cuff) * bias + 0.0026 * roll
    const inner = (1 - smooth(0.025, 0.106, X)) * smooth(0.45, 0.66, y) * smooth(0.94, 0.81, y)
    const compression = (1 - 0.91 * inner) * (1 - 0.72 * (1 - sidewall) * (1 - seat))
    space *= compression
    fold *= compression
    t += 0.34 * seam + 0.29 * bell((d - 0.028) / 0.0015)
    t += 0.135 * smooth(0.09, 0.015, u) * rib
    tone += 0.12 * sidewall - 0.19 * smooth(0.031, 0.021, d) - 0.045 * thigh
  }
  const amount = mix(hem, max(0.0018, space + fold), rib)
  return {amount, ratio: clamp(t), value: tone * 1.31 * (1 + (0.095 * fold) / 0.005)}
}

// Smooth the cloth across concave anatomy while keeping a conservative
// gap from the underlying body. The rib knit holds cuffs and waist fixed.
function relaxShape(piece: TailoredPiece): void {
  const {active, work, source, normal, topo} = piece
  const {offsets, neighbors} = topo
  const p = piece.geometry.attributes.position.array
  for (let pass = 0; pass < 22; pass++) {
    const r = pass % 2 ? work : p,
      w = pass % 2 ? p : work
    if (pass === 0) w.set(r)
    for (let k = 0; k < active.length; k++) {
      const {i, passes} = active[k]
      const relax = active[k].relax * (1 - piece.bend! * piece.vertices[i].bend)
      if (pass > passes) continue
      const j = 3 * i
      if (pass === passes) {
        w[j] = r[j]
        w[j + 1] = r[j + 1]
        w[j + 2] = r[j + 2]
        continue
      }
      let x = 0,
        y = 0,
        z = 0
      const lo = offsets[i],
        hi = offsets[i + 1]
      for (let a = lo; a < hi; a += 2) {
        const b = 3 * neighbors[a]
        x += r[b]
        y += r[b + 1]
        z += r[b + 2]
      }
      const inv = 2 / (hi - lo)
      x = mix(r[j], x * inv, relax)
      y = mix(r[j + 1], y * inv, relax)
      z = mix(r[j + 2], z * inv, relax)
      const correction = max(
        0,
        (source[j] - x) * normal[j] + (source[j + 1] - y) * normal[j + 1] + (source[j + 2] - z) * normal[j + 2],
      )
      w[j] = x + normal[j] * correction
      w[j + 1] = y + normal[j + 1] * correction
      w[j + 2] = z + normal[j + 2] * correction
    }
  }
  if (piece.bend! > 0.03)
    for (const {i, blend, weights} of piece.bridge) {
      const f = piece.bend! * blend
      for (let j = 0; j < 3; j++) {
        let target = 0
        for (const [k, w] of weights) target += p[3 * k + j] * w
        p[3 * i + j] = mix(p[3 * i + j], target, f)
      }
    }
  if (piece.bend! > 0.03 && piece.bridge.length)
    for (let pass = 0; pass < 12; pass++) {
      work.set(p)
      for (const {i} of piece.bridge) {
        const j = 3 * i,
          lo = offsets[i],
          hi = offsets[i + 1]
        const {y: h, z: d} = piece.vertices[i]
        const f = 0.75 * piece.bend! * smooth(0.01, -0.036, d) * smooth(0.139, 0.092, abs(h - 0.481))
        let x = 0,
          y = 0,
          z = 0
        for (let a = lo; a < hi; a += 2) {
          const b = 3 * neighbors[a]
          x += work[b]
          y += work[b + 1]
          z += work[b + 2]
        }
        const inv = 2 / (hi - lo)
        p[j] = mix(work[j], x * inv, f)
        p[j + 1] = mix(work[j + 1], y * inv, f)
        p[j + 2] = mix(work[j + 2], z * inv, f)
      }
    }
}
export function createTailored(body: WardrobeBody, outer: boolean) {
  const name = outer ? 'Studio warm-up jacket' : 'Tapered track trousers'
  const mat = textile(name, 10, outer ? 16 : 20)
  // At a compressed joint the real clearance can be below a depth-buffer
  // step. Bias the fitted layer slightly toward the camera in the preview.
  mat.polygonOffset = true
  mat.polygonOffsetUnits = -4
  const legs = ['l', 'r'].map(side =>
    ['thigh_', 'calf_', 'foot_'].map(name => 3 * body.jointNames.indexOf(name + side)),
  )
  const outward = creaseNormals(body, outer)
  function bent(p: ArrayLike<number>, [a, b, c]: number[]): number {
    const dx = p[a] - p[b],
      dy = p[a + 1] - p[b + 1],
      dz = p[a + 2] - p[b + 2]
    const ex = p[c] - p[b],
      ey = p[c + 1] - p[b + 1],
      ez = p[c + 2] - p[b + 2]
    const angle = (dx * ex + dy * ey + dz * ez) / (Math.hypot(dx, dy, dz) * Math.hypot(ex, ey, ez))
    return smooth(-0.98, -0.47, angle)
  }
  mat.map = panelTexture(outer)
  let piece: TailoredPiece | undefined,
    mesh: Mesh<GarmentGeometry, MeshPhysicalMaterial> | undefined,
    length: number | undefined,
    fit: number | undefined,
    shape: FabricEase[] | undefined
  function update(m: WardrobeFrame, look: WardrobeLook, safety?: ContactLimit | null): Mesh {
    const next = outer ? 0 : clamp(0.5 + (look.bottomLength || 0) / 200) * 2 - 1
    if (!piece || next !== length) {
      if (mesh) release(mesh, false)
      piece = cut(body, outer, next)
      mesh = draw(name, piece.geometry, mat)
      length = next
      fit = undefined
    }
    const ease = 2 * clamp(0.5 + (outer ? look.outerFit || 0 : look.bottomFit || 0) / 200) - 1
    if (ease !== fit) {
      shape = piece.vertices.map(v => easeAt(v, outer, ease))
      fit = ease
    }
    mode(mat, look.shade)
    const {base, trim} = colors(look, outer ? 'outer' : 'bottom')
    const {position, color} = piece.geometry.attributes
    const p = m.positions,
      n = outward(m),
      S = m.stature / 174
    piece.bend = outer ? 0 : max(bent(m.joints, legs[0]), bent(m.joints, legs[1]))
    const clearance = smooth(103, 117, m.values[7])
    for (let k = 0; k < piece.vertices.length; k++) {
      const v = piece.vertices[k],
        a = 3 * v.a,
        b = 3 * v.b,
        t = v.t
      const {amount, ratio, value} = shape![k]
      const x = mix(p[a], p[b], t),
        y = mix(p[a + 1], p[b + 1], t),
        z = mix(p[a + 2], p[b + 2], t)
      const nx = mix(n[a], n[b], t),
        ny = mix(n[a + 1], n[b + 1], t),
        nz = mix(n[a + 2], n[b + 2], t)
      const toward = smooth(0.11, 0.65, -Math.sign(v.x) * nx)
      const pressure = max(v.pressure, piece.bend * v.bend, max(0.82 * clearance, 0.91 * toward) * v.sleeve)
      const minimum = outer ? 0.00008 + 0.00014 * smooth(0.054, 0.096, v.z) : 0.000085
      const allowance = mix(amount, min(amount, minimum), pressure) * S
      const d = safety ? safety(v, x, y, z, nx, ny, nz, allowance) : allowance
      const j = 3 * k,
        gap = min(0.004, d * 0.84)
      piece.source[j] = x + nx * gap
      piece.source[j + 1] = y + ny * gap
      piece.source[j + 2] = z + nz * gap
      piece.normal[j] = nx
      piece.normal[j + 1] = ny
      piece.normal[j + 2] = nz
      position.setXYZ(k, x + nx * d, y + ny * d, z + nz * d)
      tint(color, k, base, trim, ratio, value)
    }
    relaxShape(piece)
    finish(piece.geometry)
    return mesh!
  }
  return {
    update,
    dispose() {
      if (mesh) release(mesh)
    },
  }
}
