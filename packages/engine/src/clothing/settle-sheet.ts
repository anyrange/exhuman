// The even sheet of nodes that stands for a drawn garment while it settles, and the way back: every
// drawn vertex follows the nodes around it.
const {min, max, sqrt, floor} = Math
/** Parts smaller than this are hard or tiny: buttons, eyelets, zip teeth, single stitches. */
const trimSize = 0.04

export interface Weld {
  /** The welded vertex of each vertex. */
  map: Int32Array
  /** One vertex for each welded vertex. */
  first: Int32Array
}

export interface ClothSheet {
  /** Number of nodes. */
  count: number
  spacing: number
  /** A vertex of the garment at each node, for its fabric. */
  vertex: Int32Array
  nodeCut: Float64Array
  nodeFit: Float64Array
  /** How far the innermost cloth of a node lies behind it, in metres. */
  depth: Float64Array
  triangles: Int32Array
  /** Pairs of nodes joined by cloth too narrow for a triangle, a strap or a cord, or by a hidden stitch. */
  joins: Int32Array
  /** 1 or -1 per triangle: whether it is wound the way its nodes face. */
  facing: Int8Array
  /** The node each welded vertex belongs to. */
  owner: Int32Array
  /** The rigid part each welded vertex belongs to, or -1 for cloth. */
  rigid: Int32Array
  /** Welded positions. */
  cut: Float64Array
  fit: Float64Array
}

/** Joins vertices at the same place of the cut: a UV seam splits what is sewn together. */
export function weldVertices(cut: ArrayLike<number>, sewn?: ArrayLike<number>): Weld {
  const count = cut.length / 3,
    map = new Int32Array(count),
    seen = new Map<string | number, number>(),
    first: number[] = []
  const at = (i: number) => Math.round(cut[i]! * 50000)
  for (let i = 0; i < count; i++) {
    const key = sewn ? sewn[i]! : at(3 * i) + ',' + at(3 * i + 1) + ',' + at(3 * i + 2)
    let id = seen.get(key)
    if (id === undefined) {
      id = first.length
      seen.set(key, id)
      first.push(i)
    }
    map[i] = id
  }
  return {map, first: Int32Array.from(first)}
}

function averaged(p: ArrayLike<number>, {map, first}: Weld) {
  const out = new Float64Array(3 * first.length),
    shares = new Float64Array(first.length)
  for (let i = 0; i < map.length; i++) {
    shares[map[i]!]!++
    for (let k = 0; k < 3; k++) out[3 * map[i]! + k]! += p[3 * i + k]!
  }
  for (let i = 0; i < out.length; i++) out[i]! /= shares[(i / 3) | 0]!
  return out
}

/** Connected parts, as the number of one of its vertices. */
function partsOf(count: number, triangles: ArrayLike<number>) {
  const parent = Int32Array.from({length: count}, (_, i) => i)
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!
    return i
  }
  for (let i = 0; i < triangles.length; i += 3)
    for (let k = 1; k < 3; k++) {
      const a = root(triangles[i]!),
        b = root(triangles[i + k]!)
      parent[max(a, b)] = min(a, b)
    }
  return parent.map((_, i) => root(i))
}

export function vertexNormals(p: ArrayLike<number>, t: ArrayLike<number>, count: number) {
  const out = new Float64Array(3 * count)
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i]!,
      b = 3 * t[i + 1]!,
      c = 3 * t[i + 2]!
    const ux = p[b]! - p[a]!,
      uy = p[b + 1]! - p[a + 1]!,
      uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!,
      vy = p[c + 1]! - p[a + 1]!,
      vz = p[c + 2]! - p[a + 2]!
    for (const j of [a, b, c]) {
      out[j]! += uy * vz - uz * vy
      out[j + 1]! += uz * vx - ux * vz
      out[j + 2]! += ux * vy - uy * vx
    }
  }
  for (let j = 0; j < out.length; j += 3) {
    const l = Math.hypot(out[j]!, out[j + 1]!, out[j + 2]!) || 1
    for (let k = 0; k < 3; k++) out[j + k]! /= l
  }
  return out
}

interface SheetInput {
  cut: Float64Array
  fit: Float64Array
  indices: ArrayLike<number>
  weld: Weld
  /** Distance between nodes. Zero takes every vertex for a node. */
  spacing: number
}

export function clothSheet({cut: rawCut, fit: rawFit, indices, weld, spacing}: SheetInput): ClothSheet {
  const n = weld.first.length,
    cut = averaged(rawCut, weld),
    fit = averaged(rawFit, weld)
  const list: number[] = []
  for (let i = 0; i < indices.length; i += 3) {
    const a = weld.map[indices[i]!]!,
      b = weld.map[indices[i + 1]!]!,
      c = weld.map[indices[i + 2]!]!
    if (a !== b && b !== c && c !== a) list.push(a, b, c)
  }
  const t = Int32Array.from(list),
    part = partsOf(n, t),
    normal = vertexNormals(cut, t, n)

  const boxes = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    let box = boxes.get(part[i]!)
    if (!box) boxes.set(part[i]!, (box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]))
    for (let k = 0; k < 3; k++) {
      box[k] = min(box[k]!, cut[3 * i + k]!)
      box[k + 3] = max(box[k + 3]!, cut[3 * i + k]!)
    }
  }
  const rigid = new Int32Array(n).fill(-1)
  let soft = 0
  for (let i = 0; i < n; i++) {
    const b = boxes.get(part[i]!)!
    if (spacing && Math.hypot(b[3]! - b[0]!, b[4]! - b[1]!, b[5]! - b[2]!) < trimSize) rigid[i] = part[i]!
    else soft++
  }
  if (!soft || !t.length) throw Error('This garment has no cloth to settle.')

  const {sites, owner} = spacing ? gather(cut, normal, rigid, spacing) : everyVertex(n)
  const count = sites.length
  // Trim belongs to the cloth nearest to its middle.
  if (spacing) seatTrim(cut, rigid, owner)

  const triangles: number[] = [],
    known = new Set<string>()
  for (let i = 0; i < t.length; i += 3) {
    if (rigid[t[i]!]! >= 0) continue
    const a = owner[t[i]!]!,
      b = owner[t[i + 1]!]!,
      c = owner[t[i + 2]!]!
    if (a === b || b === c || c === a) continue
    const key = [a, b, c].sort((p, q) => p - q).join()
    if (known.has(key)) continue
    known.add(key)
    triangles.push(a, b, c)
  }
  // A strap or a cord is a single row of nodes, with no triangle between them.
  const joins: number[] = [],
    joined = new Set<number>()
  const pair = (a: number, b: number) => min(a, b) * count + max(a, b)
  for (let i = 0; i < triangles.length; i++) joined.add(pair(triangles[i]!, triangles[i % 3 === 2 ? i - 2 : i + 1]!))
  const join = (a: number, b: number) => {
    if (a === b || joined.has(pair(a, b))) return
    joined.add(pair(a, b))
    joins.push(a, b)
  }
  for (let i = 0; i < t.length; i++) {
    const a = t[i]!,
      b = t[i % 3 === 2 ? i - 2 : i + 1]!
    if (rigid[a]! < 0) join(owner[a]!, owner[b]!)
  }
  const nodeCut = new Float64Array(3 * count),
    nodeFit = new Float64Array(3 * count),
    depth = new Float64Array(count)
  for (let j = 0; j < count; j++)
    for (let k = 0; k < 3; k++) {
      nodeCut[3 * j + k] = cut[3 * sites[j]! + k]!
      nodeFit[3 * j + k] = fit[3 * sites[j]! + k]!
    }
  if (spacing)
    for (let i = 0; i < n; i++) {
      if (rigid[i]! >= 0) continue
      const j = owner[i]!
      let behind = 0,
        d = 0
      for (let k = 0; k < 3; k++) {
        const e = nodeCut[3 * j + k]! - cut[3 * i + k]!
        behind += e * normal[3 * sites[j]! + k]!
        d += e * e
      }
      // Only what lies under the node itself: the sheet may curve over the rest of its patch.
      if (d - behind * behind < 0.16 * spacing * spacing) depth[j] = max(depth[j]!, min(0.006, behind))
    }
  if (spacing) sewLoose(count, nodeCut, triangles, joins, join)
  const facing = new Int8Array(triangles.length / 3)
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!]
    const e = (p: number, q: number, k: number) => nodeCut[3 * q + k]! - nodeCut[3 * p + k]!
    const nx = e(a, b, 1) * e(a, c, 2) - e(a, b, 2) * e(a, c, 1),
      ny = e(a, b, 2) * e(a, c, 0) - e(a, b, 0) * e(a, c, 2),
      nz = e(a, b, 0) * e(a, c, 1) - e(a, b, 1) * e(a, c, 0)
    let agree = 0
    for (const j of [a, b, c]) {
      const s = 3 * sites[j]!
      agree += nx * normal[s]! + ny * normal[s + 1]! + nz * normal[s + 2]!
    }
    facing[i / 3] = agree < 0 ? -1 : 1
  }
  return {
    count,
    spacing: spacing || meanEdge(nodeCut, triangles),
    vertex: sites.map(i => weld.first[i]!),
    nodeCut,
    nodeFit,
    depth,
    triangles: Int32Array.from(triangles),
    joins: Int32Array.from(joins),
    facing,
    owner,
    rigid,
    cut,
    fit,
  }
}

/** Joins parts that the drawing leaves loose, a cord in its eyelet or a strap on its edge, to the rest. */
function sewLoose(
  count: number,
  p: Float64Array,
  triangles: readonly number[],
  joins: readonly number[],
  join: (a: number, b: number) => void,
) {
  const flat = triangles.slice()
  for (let i = 0; i < joins.length; i += 2) flat.push(joins[i]!, joins[i + 1]!, joins[i]!)
  const part = partsOf(count, flat),
    sizes = new Map<number, number>()
  for (const k of part) sizes.set(k, (sizes.get(k) ?? 0) + 1)
  const order = [...sizes].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([k]) => k)
  const main: number[] = [],
    rest = new Map<number, number[]>(order.slice(1).map(k => [k, []]))
  for (let i = 0; i < count; i++) (rest.get(part[i]!) ?? main).push(i)
  // The largest part first. Each other part is sewn on where it comes nearest, at up to three places.
  for (const ids of rest.values()) {
    const near: [number, number, number][] = []
    for (const a of ids) {
      let best = Infinity,
        to = -1
      for (const b of main) {
        const d =
          (p[3 * a]! - p[3 * b]!) ** 2 + (p[3 * a + 1]! - p[3 * b + 1]!) ** 2 + (p[3 * a + 2]! - p[3 * b + 2]!) ** 2
        if (d < best) {
          best = d
          to = b
        }
      }
      near.push([best, a, to])
    }
    near.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const limit = max(near[0]![0], 0.012 ** 2)
    for (const [d, a, b] of near.slice(0, 3)) if (d <= 2 * limit) join(a, b)
    main.push(...ids)
  }
}

function meanEdge(p: Float64Array, t: readonly number[]) {
  let sum = 0
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i]!,
      b = 3 * t[i + 1]!
    sum += Math.hypot(p[a]! - p[b]!, p[a + 1]! - p[b + 1]!, p[a + 2]! - p[b + 2]!)
  }
  return (3 * sum) / max(1, t.length)
}

function everyVertex(n: number) {
  const all = Int32Array.from({length: n}, (_, i) => i)
  return {sites: all, owner: all.slice()}
}

/**
 * Spreads nodes evenly over the cloth and gives each vertex the nearest one. The inside of a shell, a
 * seam or a pocket shares the nodes of the cloth it lies on. Two sheets that face each other with a
 * gap between them, as the insides of two trouser legs do, never share one.
 */
function gather(p: Float64Array, normal: Float64Array, rigid: Int32Array, spacing: number) {
  const n = p.length / 3,
    grid = pointGrid(spacing, n)
  grid.build(p)
  const apart = (i: number, j: number) => {
    let facing = 0,
      ahead = 0
    for (let k = 0; k < 3; k++) {
      facing += normal[3 * i + k]! * normal[3 * j + k]!
      ahead += (p[3 * j + k]! - p[3 * i + k]!) * normal[3 * i + k]!
    }
    return facing < -0.2 && ahead > 0.0005
  }
  const owner = new Int32Array(n).fill(-1),
    distance = new Float64Array(n)
  let sites: number[] = []
  const claim = (radius: number) => {
    owner.fill(-1)
    distance.fill(radius * radius)
    for (const [s, i] of sites.entries()) take(s, i)
  }
  const take = (s: number, i: number) => {
    const x = p[3 * i]!,
      y = p[3 * i + 1]!,
      z = p[3 * i + 2]!
    grid.near(x, y, z, j => {
      if (rigid[j]! >= 0) return
      const d = (p[3 * j]! - x) ** 2 + (p[3 * j + 1]! - y) ** 2 + (p[3 * j + 2]! - z) ** 2
      if (d >= distance[j]! || apart(i, j)) return
      distance[j] = d
      owner[j] = s
    })
  }
  const fill = (radius: number) => {
    // Visit the vertices in strides, so that the first nodes are far apart and the gaps fill evenly.
    let stride = max(1, Math.round(0.618 * n))
    while (divisor(stride, n) > 1) stride++
    for (let m = 0, i = 0; m < n; m++, i = (i + stride) % n)
      if (rigid[i]! < 0 && (owner[i]! < 0 || distance[i]! > radius * radius)) {
        sites.push(i)
        take(sites.length - 1, i)
      }
  }
  claim(spacing)
  fill(0.8 * spacing)
  // Even the nodes out: each moves to the vertex nearest to the middle of its patch.
  for (let round = 0; round < 6; round++) {
    const middle = new Float64Array(3 * sites.length),
      shares = new Float64Array(sites.length)
    for (let i = 0; i < n; i++) {
      const s = owner[i]!
      if (s < 0) continue
      shares[s]!++
      for (let k = 0; k < 3; k++) middle[3 * s + k]! += p[3 * i + k]!
    }
    const best = new Float64Array(sites.length).fill(Infinity),
      next = sites.slice()
    for (let i = 0; i < n; i++) {
      const s = owner[i]!
      if (s < 0) continue
      let d = 0
      for (let k = 0; k < 3; k++) d += (p[3 * i + k]! - middle[3 * s + k]! / shares[s]!) ** 2
      // The outer face stands for the patch: contact and folds are measured there.
      let inward = 0
      for (let k = 0; k < 3; k++) inward += (middle[3 * s + k]! / shares[s]! - p[3 * i + k]!) * normal[3 * i + k]!
      if (inward > 0) d += inward * spacing
      if (d < best[s]!) {
        best[s] = d
        next[s] = i
      }
    }
    sites = next.filter((_, s) => shares[s]! > 0)
    claim(spacing)
  }
  fill(spacing)
  claim(1.5 * spacing)
  for (let i = 0; i < n; i++)
    if (owner[i]! < 0 && rigid[i]! < 0) {
      sites.push(i)
      take(sites.length - 1, i)
      owner[i] = sites.length - 1
      distance[i] = 0
    }
  return {sites: Int32Array.from(sites), owner}
}

function divisor(a: number, b: number): number {
  return b ? divisor(b, a % b) : a
}

function seatTrim(p: Float64Array, rigid: Int32Array, owner: Int32Array) {
  const parts = trimParts(rigid)
  if (!parts.size) return
  const cloth: number[] = []
  for (let i = 0; i < rigid.length; i++) if (rigid[i]! < 0) cloth.push(i)
  const points = new Float64Array(3 * cloth.length)
  for (const [m, i] of cloth.entries()) for (let k = 0; k < 3; k++) points[3 * m + k] = p[3 * i + k]!
  const grid = pointGrid(0.012, cloth.length)
  grid.build(points)
  for (const ids of parts.values()) {
    const c = [0, 0, 0]
    for (const i of ids) for (let k = 0; k < 3; k++) c[k]! += p[3 * i + k]! / ids.length
    let best = Infinity,
      seat = -1
    const visit = (m: number) => {
      const d = (points[3 * m]! - c[0]!) ** 2 + (points[3 * m + 1]! - c[1]!) ** 2 + (points[3 * m + 2]! - c[2]!) ** 2
      if (d < best) {
        best = d
        seat = m
      }
    }
    grid.near(c[0]!, c[1]!, c[2]!, visit)
    if (seat < 0) for (let m = 0; m < cloth.length; m++) visit(m)
    for (const i of ids) owner[i] = owner[cloth[seat]!]!
  }
}

function trimParts(rigid: Int32Array) {
  const parts = new Map<number, number[]>()
  for (let i = 0; i < rigid.length; i++) {
    if (rigid[i]! < 0) continue
    const list = parts.get(rigid[i]!)
    if (list) list.push(i)
    else parts.set(rigid[i]!, [i])
  }
  return parts
}

/** Moves the welded vertices with the solved nodes. */
export function followSheet(sheet: ClothSheet, x: Float64Array): Float64Array {
  const {count, owner, rigid, nodeCut, nodeFit, cut, fit, triangles: t} = sheet
  if (owner.length === count && owner.every((node, i) => node === i)) return x.slice()
  const turn = nodeRotations(sheet, x)
  // The nodes near each node, itself first.
  const ring: Set<number>[] = Array.from({length: count}, (_, i) => new Set([i]))
  for (let i = 0; i < sheet.joins.length; i += 2) {
    ring[sheet.joins[i]!]!.add(sheet.joins[i + 1]!)
    ring[sheet.joins[i + 1]!]!.add(sheet.joins[i]!)
  }
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      ring[t[i + k]!]!.add(t[i + ((k + 1) % 3)]!)
      ring[t[i + ((k + 1) % 3)]!]!.add(t[i + k]!)
    }
  const around = ring.map(near => {
    const all = new Set(near)
    for (const j of near) for (const m of ring[j]!) all.add(m)
    return Int32Array.from(all)
  })
  const radius = 1.9 * sheet.spacing
  const out = new Float64Array(fit.length)
  const carry = (px: number, py: number, pz: number, near: ArrayLike<number>, at: ArrayLike<number>, o: number[]) => {
    let sum = 0
    o.fill(0)
    for (let m = 0; m < near.length; m++) {
      const j = 3 * near[m]!
      const d = (at[0]! - nodeCut[j]!) ** 2 + (at[1]! - nodeCut[j + 1]!) ** 2 + (at[2]! - nodeCut[j + 2]!) ** 2
      const s = max(m ? 0 : 1e-4, 1 - d / (radius * radius)),
        weight = s * s * s
      if (!weight) continue
      sum += weight
      const r = 9 * near[m]!,
        dx = px - nodeFit[j]!,
        dy = py - nodeFit[j + 1]!,
        dz = pz - nodeFit[j + 2]!
      for (let k = 0; k < 3; k++) {
        o[k]! += weight * (x[j + k]! + turn[r + k]! * dx + turn[r + 3 + k]! * dy + turn[r + 6 + k]! * dz)
      }
    }
    for (let k = 0; k < 3; k++) o[k]! /= sum
  }
  const o = [0, 0, 0]
  for (let i = 0; i < rigid.length; i++) {
    if (rigid[i]! >= 0) continue
    const j = 3 * i
    carry(fit[j]!, fit[j + 1]!, fit[j + 2]!, around[owner[i]!]!, [cut[j]!, cut[j + 1]!, cut[j + 2]!], o)
    for (let k = 0; k < 3; k++) out[j + k] = o[k]!
  }
  for (const ids of trimParts(rigid).values()) {
    const c = [0, 0, 0],
      at = [0, 0, 0]
    for (const i of ids)
      for (let k = 0; k < 3; k++) {
        c[k]! += fit[3 * i + k]! / ids.length
        at[k]! += cut[3 * i + k]! / ids.length
      }
    const s = owner[ids[0]!]!,
      r = 9 * s
    carry(c[0]!, c[1]!, c[2]!, around[s]!, at, o)
    for (const i of ids)
      for (let k = 0; k < 3; k++) {
        let d = o[k]!
        for (let m = 0; m < 3; m++) d += turn[r + 3 * m + k]! * (fit[3 * i + m]! - c[m]!)
        out[3 * i + k] = d
      }
  }
  return out
}

/** How the cloth around each node turned from the fit: 3 × 3, by column. */
function nodeRotations(sheet: ClothSheet, x: Float64Array): Float64Array {
  const {count, nodeFit: p, triangles: t, spacing} = sheet
  const from = new Float64Array(3 * count),
    to = new Float64Array(3 * count)
  sheetNormals(sheet, p, from)
  sheetNormals(sheet, x, to)
  const A = new Float64Array(9 * count)
  const add = (i: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const o = 9 * i
    A[o]! += bx * ax
    A[o + 1]! += by * ax
    A[o + 2]! += bz * ax
    A[o + 3]! += bx * ay
    A[o + 4]! += by * ay
    A[o + 5]! += bz * ay
    A[o + 6]! += bx * az
    A[o + 7]! += by * az
    A[o + 8]! += bz * az
  }
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = 3 * t[i + k]!,
        b = 3 * t[i + ((k + 1) % 3)]!
      const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!] as const,
        v = [x[b]! - x[a]!, x[b + 1]! - x[a + 1]!, x[b + 2]! - x[a + 2]!] as const
      add(a / 3, ...u, ...v)
      add(b / 3, ...u, ...v)
    }
  for (let i = 0; i < sheet.joins.length; i += 2) {
    const a = 3 * sheet.joins[i]!,
      b = 3 * sheet.joins[i + 1]!
    const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!] as const,
      v = [x[b]! - x[a]!, x[b + 1]! - x[a + 1]!, x[b + 2]! - x[a + 2]!] as const
    add(a / 3, ...u, ...v)
    add(b / 3, ...u, ...v)
  }
  const s = 4 * spacing * spacing
  for (let i = 0; i < count; i++) {
    const j = 3 * i
    add(i, s * from[j]!, s * from[j + 1]!, s * from[j + 2]!, to[j]!, to[j + 1]!, to[j + 2]!)
  }
  const out = new Float64Array(9 * count)
  const q = [0, 0, 0, 1]
  for (let i = 0; i < count; i++) {
    q[0] = q[1] = q[2] = 0
    q[3] = 1
    rotationOf(A.subarray(9 * i, 9 * i + 9), q, out, 9 * i)
  }
  return out
}

/** The rotation in a matrix (Müller et al., "A robust method to extract the rotational part", 2016). */
function rotationOf(A: Float64Array, q: number[], R: Float64Array, o: number) {
  for (let pass = 0; ; pass++) {
    const [a, b, c, d] = q as [number, number, number, number]
    R[o] = 1 - 2 * (b * b + c * c)
    R[o + 1] = 2 * (a * b + c * d)
    R[o + 2] = 2 * (a * c - b * d)
    R[o + 3] = 2 * (a * b - c * d)
    R[o + 4] = 1 - 2 * (a * a + c * c)
    R[o + 5] = 2 * (b * c + a * d)
    R[o + 6] = 2 * (a * c + b * d)
    R[o + 7] = 2 * (b * c - a * d)
    R[o + 8] = 1 - 2 * (a * a + b * b)
    if (pass === 24) return
    let x = 0,
      y = 0,
      z = 0,
      dot = 0
    for (let k = 0; k < 9; k += 3) {
      const rx = R[o + k]!,
        ry = R[o + k + 1]!,
        rz = R[o + k + 2]!
      x += ry * A[k + 2]! - rz * A[k + 1]!
      y += rz * A[k]! - rx * A[k + 2]!
      z += rx * A[k + 1]! - ry * A[k]!
      dot += rx * A[k]! + ry * A[k + 1]! + rz * A[k + 2]!
    }
    const f = 1 / (Math.abs(dot) + 1e-12),
      angle = sqrt(x * x + y * y + z * z) * f
    if (angle < 1e-7) return
    const sin = Math.sin(angle / 2) / angle,
      e = x * f * sin,
      g = y * f * sin,
      m = z * f * sin,
      cos = Math.cos(angle / 2)
    q[0] = cos * a + e * d + g * c - m * b
    q[1] = cos * b - e * c + g * d + m * a
    q[2] = cos * c + e * b - g * a + m * d
    q[3] = cos * d - e * a - g * b - m * c
  }
}

/** Outward normals of the nodes, by the side each showed in the fit. */
export function sheetNormals(sheet: ClothSheet, x: ArrayLike<number>, out: Float64Array) {
  out.fill(0)
  const {triangles: t, facing} = sheet
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i]!,
      b = 3 * t[i + 1]!,
      c = 3 * t[i + 2]!,
      sign = facing[i / 3]!
    const ux = x[b]! - x[a]!,
      uy = x[b + 1]! - x[a + 1]!,
      uz = x[b + 2]! - x[a + 2]!
    const vx = x[c]! - x[a]!,
      vy = x[c + 1]! - x[a + 1]!,
      vz = x[c + 2]! - x[a + 2]!
    const nx = sign * (uy * vz - uz * vy),
      ny = sign * (uz * vx - ux * vz),
      nz = sign * (ux * vy - uy * vx)
    for (const j of [a, b, c]) {
      out[j]! += nx
      out[j + 1]! += ny
      out[j + 2]! += nz
    }
  }
  for (let j = 0; j < out.length; j += 3) {
    const l = Math.hypot(out[j]!, out[j + 1]!, out[j + 2]!) || 1
    out[j]! /= l
    out[j + 1]! /= l
    out[j + 2]! /= l
  }
}

/** A uniform grid over points, rebuilt in place. */
export function pointGrid(cell: number, count: number) {
  const size = 1 << max(8, 32 - Math.clz32(count)),
    start = new Int32Array(size + 1),
    items = new Int32Array(count),
    cells = new Int32Array(count),
    visited = new Int32Array(27)
  const at = (x: number, y: number, z: number) =>
    ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0) & (size - 1)
  return {
    build(p: ArrayLike<number>) {
      start.fill(0)
      for (let i = 0; i < count; i++) {
        const c = at(floor(p[3 * i]! / cell), floor(p[3 * i + 1]! / cell), floor(p[3 * i + 2]! / cell))
        cells[i] = c
        start[c]!++
      }
      for (let i = 0, sum = 0; i <= size; i++) {
        sum += start[i]!
        start[i] = sum
      }
      for (let i = count - 1; i >= 0; i--) items[--start[cells[i]!]!] = i
    },
    /** Calls `visit` once for each point in the cells around a place, and for a few far ones. */
    near(x: number, y: number, z: number, visit: (i: number) => void) {
      const X = floor(x / cell),
        Y = floor(y / cell),
        Z = floor(z / cell)
      let seen = 0
      for (let i = -1; i < 2; i++)
        for (let j = -1; j < 2; j++)
          next: for (let k = -1; k < 2; k++) {
            const c = at(X + i, Y + j, Z + k)
            for (let m = 0; m < seen; m++) if (visited[m] === c) continue next
            visited[seen++] = c
            for (let m = start[c]!; m < start[c + 1]!; m++) visit(items[m]!)
          }
    },
  }
}
