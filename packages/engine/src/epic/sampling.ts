// @ts-nocheck -- phase-1 untyped; remove when typed (batch B01)
// Sample along a directed half-edge walk. In particular a ray
// leaving the skin can stop on an edge even if a nearby face projects closer.
// Single precision is significant at the branch between a vertex and an edge.
const f = Math.fround
const sub = (a, b) => [f(a[0] - b[0]), f(a[1] - b[1]), f(a[2] - b[2])]
const dot = (a, b) => f(f(f(a[0] * b[0]) + f(a[1] * b[1])) + f(a[2] * b[2]))
const cross = (a, b) => [
  f(f(a[1] * b[2]) - f(a[2] * b[1])),
  f(f(a[2] * b[0]) - f(a[0] * b[2])),
  f(f(a[0] * b[1]) - f(a[1] * b[0])),
]
const along = (a, d, t) => [f(a[0] + f(d[0] * t)), f(a[1] + f(d[1] * t)), f(a[2] + f(d[2] * t))]
const weighted = (a, b, t) => [
  f(f(a[0] * f(1 - t)) + f(t * b[0])),
  f(f(a[1] * f(1 - t)) + f(t * b[1])),
  f(f(a[2] * f(1 - t)) + f(t * b[2])),
]
const normalized = a => {
  const n = f(Math.sqrt(dot(a, a))) || 1
  return [f(a[0] / n), f(a[1] / n), f(a[2] / n)]
}
const point = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]]
const single = i => [i, i, i, 1, 0, 0]
const edges = new WeakMap()
const next = i => (i % 3 === 2 ? i - 2 : i + 1)
const prev = i => (i % 3 === 0 ? i + 2 : i - 1)
function halfEdges(body) {
  const t = body.triangles
  if (edges.has(t)) return edges.get(t)
  const n = body.vertexCount,
    first = new Int32Array(n).fill(-1),
    opposite = new Int32Array(t.length).fill(-1)
  // Store the first outgoing edge, then search the small incident lists for
  // reverse pairs. No per-face Map allocations during initialisation.
  const chain = new Int32Array(t.length),
    head = first.slice()
  for (let e = 0; e < t.length; e++) {
    const a = t[e],
      b = t[next(e)]
    if (first[a] === -1) first[a] = e
    for (let i = head[b]; i >= 0; i = chain[i])
      if (t[next(i)] === a) {
        opposite[i] = e
        opposite[e] = i
        break
      }
    chain[e] = head[a]
    head[a] = e
  }
  const he = {t, first, opposite}
  edges.set(t, he)
  return he
}

function nearest({t, first, opposite}, p, id, o, direction) {
  const dir = normalized(direction)
  function dist(v) {
    const diff = sub(v, along(o, dir, dot(sub(v, o), dir)))
    return dot(diff, diff)
  }
  let e = first[id],
    bc = single(id),
    vertex = true,
    best = dist(point(p, id))
  let nextEdge = e,
    nextVertex = true,
    nextPoint = bc
  function segment(i) {
    const ia = t[i],
      ib = t[next(i)],
      a = point(p, ia),
      b = point(p, ib)
    const delta = sub(b, a),
      l2 = dot(delta, delta)
    const normal = cross(dir, cross(delta, dir)),
      len = f(Math.sqrt(l2))
    const c = along(a, delta, f(f(dot(sub(o, a), normal) / dot(delta, normal)) / len))
    const u = l2 < 1e-16 ? 0.5 : Math.min(1, Math.max(0, f(dot(sub(c, a), delta) / len)))
    const distance = dist(l2 < 1e-16 ? weighted(a, b, 0.5) : along(a, delta, u))
    if (!(distance < best)) return false
    best = distance
    nextVertex = u <= 0 || u >= 1
    nextPoint = nextVertex ? single(u >= 1 ? ib : ia) : [ia, ib, ib, f(1 - u), u, 0]
    nextEdge = u >= 1 ? next(i) : i
    return true
  }
  function face(i) {
    const ia = t[i],
      ib = t[next(i)],
      ic = t[prev(i)]
    const a = point(p, ia),
      b = point(p, ib),
      c = point(p, ic)
    const ab = sub(b, a),
      ac = sub(c, a),
      n = cross(ab, ac),
      len = dot(n, n),
      den = dot(n, dir)
    if (len < 1e-16 || den < 1e-16) return
    const offset = sub(along(o, dir, f(dot(sub(a, o), n) / den)), a)
    const u = f(dot(cross(offset, ac), n) / len),
      v = f(dot(cross(ab, offset), n) / len),
      w = f(f(1 - u) - v)
    if (u < 0 || v < 0 || w < 0 || u > 1 || v > 1 || w > 1) return
    const hit = along(along(along([0, 0, 0], a, w), b, u), c, v)
    const distance = dist(hit)
    if (distance < best) {
      best = distance
      nextPoint = [ia, ib, ic, w, u, v]
    }
  }
  for (let it = 0; it < 1000 && e >= 0 && best > 0; it++) {
    let found = false
    if (vertex) {
      let i = e,
        border = false,
        steps = 0
      do {
        if (t[i] !== bc[0]) return bc
        if (segment(i)) {
          if (nextPoint[3] === 1 && nextPoint[0] === t[i]) return bc
          found = true
        }
        if (opposite[i] < 0) {
          if (border) break
          border = true
          i = e
          while (opposite[prev(i)] >= 0 && steps++ < 1000) i = opposite[prev(i)]
        } else i = next(opposite[i])
      } while (i !== e && steps++ < 1000)
    } else {
      for (const j of [e, opposite[e]])
        if (j >= 0) {
          if (segment(next(j))) found = true
          if (segment(prev(j))) found = true
        }
      if (!found) {
        face(e)
        if (opposite[e] >= 0) face(opposite[e])
        return nextPoint
      }
    }
    if (!found) break
    bc = nextPoint
    e = nextEdge
    vertex = nextVertex
  }
  return bc
}

export function sampleMeasurements(data, p, n) {
  const he = halfEdges(data)
  return data.contours.map(({type, vertex: v, normal}) => {
    if (type === 'Semantic') return []
    if (type === 'IndexedLine' || type === 'Axis') return v.map(single)
    const plane = normal?.map(f)
    if (type === 'Circumference') {
      const origin = point(p, v[0])
      const tape = v.map(id => {
        const a = point(p, id),
          b = point(n, id)
        const o = along(a, plane, -dot(sub(a, origin), plane))
        const dir = sub(along([0, 0, 0], plane, dot(b, plane)), b)
        return nearest(he, p, id, o, dir)
      })
      tape.push(tape[0])
      return tape
    }
    const steps = Math.floor(16 / (v.length - 1))
    const dir = normalized(plane?.some(Boolean) ? plane : along(point(n, v[0]), point(n, v.at(-1)), 1))
    const tape = []
    let start = v[0]
    for (let q = 1; q < v.length; q++) {
      const a = point(p, v[q - 1]),
        d = sub(point(p, v[q]), a)
      for (let j = 0; j < steps; j++) {
        const bc = nearest(he, p, start, along(a, d, f(j / (steps - 1))), dir)
        start = bc[0]
        tape.push(bc)
      }
    }
    return tape
  })
}
