import {ShapeUtils, Vector2} from 'three'
import {pleatedMesh} from './pattern-pleats.ts'
import {sampleEdge, edgeLength, validatePattern} from './pattern.ts'
import {arrangement, attachAnchors} from './pattern-fit.ts'
import type {
  EdgeMarks,
  ElasticLink,
  Pattern,
  PatternElastic,
  PatternGroup,
  PatternJoin,
  PatternMesh,
  PatternMeshOptions,
  PatternPanel,
  PatternSeam,
  PlanePoint,
  SeamSpan,
  SpanMark,
} from '../types/B22.ts'

const cross = (a: PlanePoint, b: PlanePoint, p: PlanePoint) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
const dot = (a: PlanePoint, b: PlanePoint, p: PlanePoint) => (a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const key = (a: number, b: number) => a * 65536 + b
const steps = 1e7
const mark = (t: number) => Math.round(t * steps)
function limit(): never {
  throw new Error('Pattern too dense for live preview. Increase particle spacing or reduce the cut.')
}

// Build common span samples before triangulation. A pair of unequal edges
// gets the same number of stitches, including at both ends of a partial join.
function boundaries(pattern: Pattern, spacing: number) {
  const refs = new Map<string, EdgeMarks[]>(),
    pairs: [SpanMark, SpanMark, PatternSeam][] = []
  for (const panel of pattern.panels) {
    const edges = panel.points.map((_, edge): EdgeMarks => ({
      panel,
      edge,
      marks: new Map([
        [0, -1],
        [steps, -1],
      ]),
      spans: [],
    }))
    refs.set(panel.id, edges)
  }
  const span = (s: SeamSpan) => {
    const edge = refs.get(s.panel)![s.edge],
      l = s.start ?? 0,
      r = s.end ?? 1
    const len = edgeLength(edge.panel, edge.edge, l, r)
    edge.spans.push([Math.min(l, r), Math.max(l, r)])
    return {edge, len, l, r}
  }
  const add = (part: {edge: EdgeMarks; l: number; r: number}, f: number): SpanMark => {
    const {edge, l, r} = part,
      t = mark(l + (r - l) * f)
    edge.marks.set(t, -1)
    return {edge, t}
  }
  for (const seam of pattern.seams) {
    const a = span(seam.a),
      b = span(seam.b),
      n = Math.max(1, Math.round(Math.max(a.len, b.len) / spacing))
    if (n + pairs.length > 24000) limit()
    for (let k = 0; k <= n; k++) pairs.push([add(a, k / n), add(b, k / n), seam])
  }
  for (const edges of refs.values())
    for (const e of edges) {
      const len = edgeLength(e.panel, e.edge)
      const intervals = [0, 1, ...e.spans.flat()].sort((a, b) => a - b)
      for (let i = 1; i < intervals.length; i++) {
        const l = intervals[i - 1],
          r = intervals[i]
        if (r === l || e.spans.some(([a, b]) => a <= l && b >= r)) continue
        const n = Math.max(1, Math.round(((r - l) * len) / spacing))
        for (let k = 1; k < n; k++) e.marks.set(mark(l + ((r - l) * k) / n), -1)
      }
    }
  return {refs, pairs}
}

// Ear clipping provides an initial constrained triangulation of arbitrary
// concave outlines. Insert triangular lattice points, legalizing only interior
// edges. A boundary half-edge has no reverse and can never be flipped.
function triangulate(points: PlanePoint[], spacing: number, pins: PlanePoint[]): {indices: number[]; ids: number[]} {
  const boundary = points.length
  if (boundary > 10000) limit()
  const half = new Map<number, number>()
  const put = (a: number, b: number, c: number) => {
    half.set(key(a, b), c)
    half.set(key(b, c), a)
    half.set(key(c, a), b)
  }
  const drop = (a: number, b: number, c: number) => {
    half.delete(key(a, b))
    half.delete(key(b, c))
    half.delete(key(c, a))
  }
  function improve(queue: number[]): void {
    let budget = queue.length * 8 + 128
    while (queue.length && budget-- > 0) {
      const edge = queue.pop()!,
        a = edge >>> 16,
        b = edge & 65535
      const c = half.get(edge),
        d = half.get(key(b, a))
      if (c === undefined || d === undefined) continue
      const A = points[a],
        B = points[b],
        C = points[c],
        D = points[d]
      if (cross(C, D, B) < 1e-6 || cross(D, C, A) < 1e-6) continue
      // Sum of cotangents is negative iff the opposite angles sum past pi.
      const lhs = dot(A, B, C) * cross(B, A, D) + dot(A, B, D) * cross(A, B, C)
      if (lhs >= -1e-7) continue
      drop(a, b, c)
      drop(b, a, d)
      put(c, d, b)
      put(d, c, a)
      queue.push(key(b, c), key(c, a), key(a, d), key(d, b))
    }
  }
  const tris = ShapeUtils.triangulateShape(
    points.map(p => new Vector2(p.x, p.y)),
    [],
  )
  for (const [i, j, k] of tris) {
    const det = cross(points[i], points[j], points[k])
    if (det > 1e-7) put(i, j, k)
    if (det < -1e-7) put(i, k, j)
  }
  if (!half.size) throw Error('Unable to triangulate the panel.')
  // A triangulator can omit points on perfectly straight sides. Reinsert
  // those marks before mapping seams, elastic and attachment constraints.
  const used = new Set([...half.keys()].map(k => k >>> 16))
  for (let i = 0; i < boundary; i++)
    if (!used.has(i)) {
      let a = (i + boundary - 1) % boundary,
        b = (i + 1) % boundary
      while (!used.has(a)) a = (a + boundary - 1) % boundary
      while (!used.has(b)) b = (b + 1) % boundary
      if (!half.has(key(a, b))) [a, b] = [b, a]
      const c = half.get(key(a, b))
      if (c === undefined) throw Error('Check overlapping panel edges.')
      drop(a, b, c)
      put(a, i, c)
      put(i, b, c)
      used.add(i)
    }
  improve([...half.keys()])
  let seed = half.keys().next().value!
  function insert(p: PlanePoint): number {
    let edge = seed
    for (let j = 0; j < half.size; j++) {
      const a = edge >>> 16,
        b = edge & 65535,
        c = half.get(edge)
      if (c === undefined) return -1
      const A = points[a],
        B = points[b],
        C = points[c]
      const x = cross(A, B, p),
        y = cross(B, C, p),
        z = cross(C, A, p)
      if (x < -1e-7) {
        edge = key(b, a)
        continue
      }
      if (y < -1e-7) {
        edge = key(c, b)
        continue
      }
      if (z < -1e-7) {
        edge = key(a, c)
        continue
      }
      for (const id of [a, b, c]) if (Math.hypot(points[id].x - p.x, points[id].y - p.y) < 0.025) return id
      const ids = [a, b, c],
        areas = [x, y, z],
        k = areas.findIndex(v => v < 1e-7)
      const id = points.length
      if (id >= 24000) limit()
      if (k >= 0) {
        const i = ids[k],
          j = ids[(k + 1) % 3],
          l = ids[(k + 2) % 3],
          d = half.get(key(j, i))
        if (d === undefined) return -1
        points.push(p)
        drop(i, j, l)
        drop(j, i, d)
        put(i, id, l)
        put(id, j, l)
        put(j, id, d)
        put(id, i, d)
        seed = key(i, id)
        improve([key(j, l), key(l, i), key(i, d), key(d, j)])
      } else {
        points.push(p)
        drop(a, b, c)
        put(a, b, id)
        put(b, c, id)
        put(c, a, id)
        seed = key(a, id)
        improve([key(a, b), key(b, c), key(c, a)])
      }
      return id
    }
    return -1
  }
  // Walking through a non-convex polygon can reach the outline first.
  // Retry from the triangle containing the sample in that case.
  function place(p: PlanePoint): number {
    const id = insert(p)
    if (id >= 0) return id
    for (const [e, c] of half) {
      const a = e >>> 16,
        b = e & 65535
      if (a > b || a > c) continue
      if (
        cross(points[a], points[b], p) >= -1e-7 &&
        cross(points[b], points[c], p) >= -1e-7 &&
        cross(points[c], points[a], p) >= -1e-7
      ) {
        seed = e
        return insert(p)
      }
    }
    return -1
  }
  const ids: number[] = []
  for (const pin of pins) {
    let nearest = -1,
      best = (spacing * 0.18) ** 2
    for (let i = 0; i < points.length; i++) {
      const d = (pin.x - points[i].x) ** 2 + (pin.y - points[i].y) ** 2
      if (d < best) {
        nearest = i
        best = d
      }
    }
    if (nearest < 0) nearest = place(pin)
    if (nearest < 0) {
      for (let i = 0; i < boundary; i++) {
        const d = (pin.x - points[i].x) ** 2 + (pin.y - points[i].y) ** 2
        if (nearest < 0 || d < best) {
          best = d
          nearest = i
        }
      }
    }
    ids.push(nearest)
  }
  const x = points.map(p => p.x),
    y = points.map(p => p.y)
  const x0 = Math.min(...x),
    x1 = Math.max(...x),
    y0 = Math.min(...y),
    y1 = Math.max(...y)
  if ((x1 - x0) * (y1 - y0) > spacing * spacing * 40000) limit()
  const minD = (spacing * 0.56) ** 2
  function clear(p: PlanePoint): boolean {
    let inside = false
    for (let i = 0, j = boundary - 1; i < boundary; j = i++) {
      const a = points[i],
        b = points[j]
      if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) inside = !inside
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      if ((a.x + dx * t - p.x) ** 2 + (a.y + dy * t - p.y) ** 2 < minD) return false
    }
    for (const pin of pins) if ((pin.x - p.x) ** 2 + (pin.y - p.y) ** 2 < minD) return false
    return inside
  }
  const dx = spacing,
    dy = spacing * Math.sqrt(0.75)
  for (let row = 1; y0 + row * dy < y1; row++) {
    for (let col = 1; x0 + col * dx < x1 + dx; col++) {
      const p = {x: x0 + (col - 0.5 * (row % 2)) * dx, y: y0 + row * dy}
      if (clear(p)) place(p)
    }
  }
  const indices: number[] = []
  for (const [e, c] of half) {
    const a = e >>> 16,
      b = e & 65535
    if (a < b && a < c) indices.push(a, b, c)
  }
  if (indices.length !== 3 * (2 * points.length - 2 - boundary))
    throw Error('Invalid panel surface. Check overlapping edges.')
  return {indices, ids}
}

export function meshPattern(pattern: Pattern, options: PatternMeshOptions = {}): PatternMesh {
  validatePattern(pattern)
  if (pattern.pleats && pattern.kind === 'skirt' && pattern.panels.every(p => p.points.length === 6))
    return pleatedMesh(pattern, options)
  const spacing = clamp(pattern.spacing || 30, 5, 100)
  const {refs, pairs} = boundaries(pattern, spacing),
    arrange = arrangement(pattern, options)
  const pinnedElastic = new Set<PatternElastic>()
  const positions: number[] = [],
    rest: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    seams: PatternJoin[] = [],
    pins = new Set<number>(),
    elastic: ElasticLink[] = [],
    groups: PatternGroup[] = [],
    panelIds: number[] = []
  for (const [index, panel] of pattern.panels.entries()) {
    const offset = positions.length / 3,
      points: PlanePoint[] = [],
      edges = refs.get(panel.id)!
    for (const edge of edges) {
      const ts = [...edge.marks.keys()].sort((a, b) => a - b)
      for (const t of ts)
        if (t !== steps) {
          edge.marks.set(t, offset + points.length)
          points.push(sampleEdge(panel, edge.edge, t / steps))
        }
    }
    for (const edge of edges) {
      const next = edges[(edge.edge + 1) % edges.length]
      edge.marks.set(steps, next.marks.get(0)!)
      const p = panel.points[edge.edge]
      const ids = [...edge.marks.values()].sort((a, b) => a - b)
      if (p.pin) for (const id of ids) pins.add(id)
      if (p.elastic?.enabled) {
        if (p.pin) pinnedElastic.add(p.elastic)
        const chain = [...edge.marks.entries()].sort(([a], [b]) => a - b).map(([, id]) => id)
        for (let k = 1; k < chain.length; k++) elastic.push([chain[k - 1], chain[k], p.elastic])
      }
    }
    const boundary = points.length
    const tri = triangulate(
      points,
      spacing,
      pattern.pins.filter(p => p.panel === panel.id),
    )
    if (points.length + offset > 64000) limit()
    for (const id of tri.ids) pins.add(offset + id)
    const project = arrange(panel)
    // Keep the turned hem at v=0 even after removing pleats or adding a
    // point on the skirt. Measure against the tessellated outline so the
    // dark binding follows the exact visible silhouette of a curved cut.
    const skirt = pattern.kind === 'skirt'
    const p0 = project(points[0]),
      p1 = project({x: points[0].x, y: points[0].y + 1})
    const metres = Math.hypot(p1.u - p0.u, p1.v - p0.v)
    for (const pt of points) {
      const {x, y, z, u, v} = project(pt)
      positions.push(x, y, z)
      rest.push(u, v)
      panelIds.push(index)
      if (skirt) {
        let hem = pt.y
        for (let j = 0; j < boundary; j++) {
          const a = points[j],
            b = points[(j + 1) % boundary]
          if (pt.x < Math.min(a.x, b.x) || pt.x > Math.max(a.x, b.x)) continue
          if (a.x === b.x) hem = Math.max(hem, a.y, b.y)
          else hem = Math.max(hem, a.y + ((b.y - a.y) * (pt.x - a.x)) / (b.x - a.x))
        }
        uv.push(u, (hem - pt.y) * metres)
      } else uv.push(u, v)
    }
    groups.push({id: panel.id, start: indices.length, count: tri.indices.length})
    const back = panel.placement === 'back'
    for (let k = 0; k < tri.indices.length; k += 3) {
      const a = offset + tri.indices[k],
        b = offset + tri.indices[k + 1],
        c = offset + tri.indices[k + 2]
      indices.push(a, back ? b : c, back ? c : b)
    }
  }
  const seen = new Set()
  for (const [a, b, s] of pairs) {
    const i = a.edge.marks.get(a.t)!,
      j = b.edge.marks.get(b.t)!
    const pair = key(Math.min(i, j), Math.max(i, j))
    if (i === j || seen.has(pair)) continue
    seen.add(pair)
    seams.push([i, j, {strength: s.strength ?? 1, tear: s.tear}])
  }
  const rest2d = Float32Array.from(rest)
  const mesh: PatternMesh = {
    positions: Float32Array.from(positions),

    rest2d,
    rest: rest2d,
    uv: Float32Array.from(uv),
    indices: Uint32Array.from(indices),
    seams,
    pins: [...pins],
    pinnedElastic,
    elastic,
    panelIds: Uint16Array.from(panelIds),
    groups,
  }
  mesh.anchors = attachAnchors(mesh, options.body, options.frame)
  return mesh
}
