// Settles a garment on a posed body: gravity, bending by fabric, contact with the skin and the
// clothes beneath, and contact of the cloth with itself. The result has the vertices of the authored
// fit, so a drape stays a displacement of the fit.
//
// A drawn garment is far too fine to solve: shells with an inside, seams, stitches and ribs laid over
// each other. `clothSheet` first gathers all of it into one even sheet of nodes. The sheet is solved
// with extended position-based dynamics in many small steps, and every drawn vertex then follows the
// nodes around it, each turning with the cloth. Buttons, zip teeth and stitches ride rigidly.
//
// There are no random numbers and no clocks, so a garment settles the same way every time.
// Units are metres, kilograms and seconds, with Y up.
import {layerTree} from './cloth-contact.ts'
import {clothSheet, followSheet, pointGrid, sheetNormals, weldVertices, type ClothSheet} from './settle-sheet.ts'
import type {TriangleTree} from '../types/wardrobe.ts'

const {min, max, sqrt, floor} = Math

export interface SettleFabric {
  /** Mass of the cloth, in kg/m². */
  density: number
  /** Resistance to stretching, in N/m. */
  stretch: number
  /** Resistance to bending, in N·m. */
  bend: number
  /** Friction coefficient on skin and cloth. */
  friction: number
  /** Share of the cut's own curvature that the fabric keeps, 0 (falls flat) .. 1 (moulded). */
  shape?: number | undefined
}

export interface SettleSurface {
  positions: ArrayLike<number>
  indices: ArrayLike<number>
}

export type SettleTie = readonly [a: number, b: number, stiffness: number]

export interface SettleInput {
  /** The authored fit in the current pose. */
  positions: ArrayLike<number>
  indices: ArrayLike<number>
  /** The shape the cloth was cut to. Its lengths are the ones the fabric keeps; the fit by default. */
  cut?: ArrayLike<number> | undefined
  /** The skin. Faces point outwards. */
  body: SettleSurface
  /** Settled garments worn beneath. Only the faces that look away from the skin are touched. */
  layers?: readonly SettleSurface[] | undefined
  /** The fabric at a vertex. */
  fabric: (vertex: number) => SettleFabric
  /** Vertices that stay where they are. */
  pins?: ArrayLike<number> | undefined
  /** Vertices sewn together, by a common number. Vertices at one place in the cut are always joined. */
  sewn?: ArrayLike<number> | undefined
  /** Pairs of vertices kept at their distance in the cut, with a stiffness in N/m: tacks, pressed pleats. */
  ties?: readonly SettleTie[] | undefined
  /** Distance between the nodes of the solved sheet, in metres. Zero solves the mesh as it is. */
  spacing?: number | undefined
  /** Distance kept from the body, in metres. */
  clearance?: number | undefined
  /** Distance kept between two layers of the same cloth, in metres. */
  thickness?: number | undefined
  /** Cloth that is fastened to the body, 0 .. 1: a waistband, a strap. */
  held?: ((vertex: number) => number) | undefined
  /** How firmly cloth at a vertex that lies on the body in the fit stays at its place, 0 .. 1. Half by default. */
  hold?: ((vertex: number) => number) | undefined
  /** How firmly cloth keeps from swinging aside, 0 .. 1: the open front of a coat hangs where it was put. */
  steady?: ((vertex: number) => number) | undefined
  /** How far to go from the fit to the settled cloth, 0 .. 1. */
  amount?: number | undefined
  /** Simulated time, in seconds. */
  seconds?: number | undefined
  progress?: ((value: number) => void) | undefined
}

export interface SettleStats {
  nodes: number
  steps: number
  meanMovementMm: number
  maxMovementMm: number
  /** Smallest distance from a vertex that moved to the body. */
  minGapMm: number
  /** Stretch of the fabric over its cut that 99% of it stays under, in percent. */
  stretchPercent: number
}

export interface SettleResult {
  positions: Float64Array
  stats: SettleStats
}

const gravity = 9.81
const h = 1 / 1200
/** Steps between two searches for contacts. The cloth moves well under a millimetre per step. */
const searchEvery = 10
const reach = 0.03
const fade = 0.036

export function settleCloth(input: SettleInput): SettleResult {
  const {body, progress} = input
  const fit = Float64Array.from(input.positions),
    cut = input.cut ? Float64Array.from(input.cut) : fit
  const clearance = input.clearance ?? 0.002,
    thickness = input.thickness ?? 0.003,
    amount = min(1, max(0, input.amount ?? 1))
  if (!fit.length || fit.length % 3 || !input.indices.length || cut.length !== fit.length)
    throw Error('This garment has no cloth to settle.')

  const weld = weldVertices(cut, input.sewn)
  const sheet = clothSheet({cut, fit, indices: input.indices, weld, spacing: input.spacing ?? 0.012})
  const skin = layerTree({positions: Float32Array.from(body.positions), indices: body.indices})
  const under = (input.layers ?? [])
    .map(layer => ({positions: layer.positions, indices: outerFaces(layer, skin)}))
    .filter(layer => layer.indices.length)
    .map(layer => layerTree({positions: Float32Array.from(layer.positions), indices: layer.indices}))

  const solved = solveSheet(sheet, {
    trees: [skin, ...under],
    fabrics: Array.from(sheet.vertex, input.fabric),
    held: heldNodes(sheet, weld.map, input.held),
    pins: Array.from(input.pins ?? [], i => sheet.owner[weld.map[i]!]!),
    ties: (input.ties ?? []).map(([a, b, k]) => [sheet.owner[weld.map[a]!]!, sheet.owner[weld.map[b]!]!, k] as const),
    clearance,
    thickness,
    hold: Array.from(sheet.vertex, input.hold ?? (() => 0.5)),
    steady: Array.from(sheet.vertex, input.steady ?? (() => 0)),
    seconds: input.seconds ?? 1,
    progress,
  })

  const positions = followSheet(sheet, solved.x)
  const pinned = new Set(Array.from(input.pins ?? [], i => weld.map[i]!))
  let gap = Infinity,
    total = 0,
    most = 0
  const out = new Float64Array(fit.length)
  // Every drawn vertex clears the skin, or keeps the gap the fit had where that was smaller.
  const n = weld.first.length
  for (let i = 0; i < n; i++) {
    const j = 3 * i,
      s = sheet.fit
    let x = s[j]! + amount * (positions[j]! - s[j]!),
      y = s[j + 1]! + amount * (positions[j + 1]! - s[j + 1]!),
      z = s[j + 2]! + amount * (positions[j + 2]! - s[j + 2]!)
    if (pinned.has(i)) {
      x = s[j]!
      y = s[j + 1]!
      z = s[j + 2]!
    } else if (sheet.rigid[i]! < 0) {
      const had = skin.closest(s[j]!, s[j + 1]!, s[j + 2]!, 0.01) ? along(skin) : 0.01
      const least = min(max(had, 0.0003), 0.5 * clearance)
      for (let pass = 0; pass < 3 && skin.closest(x, y, z, 0.02); pass++) {
        const depth = least - along(skin)
        if (depth <= 1e-6) break
        x += depth * skin.nx
        y += depth * skin.ny
        z += depth * skin.nz
      }
      if (skin.closest(x, y, z, 0.02)) gap = min(gap, along(skin))
    }
    positions[j] = x
    positions[j + 1] = y
    positions[j + 2] = z
  }
  clearFaces({
    positions,
    fit: sheet.fit,
    faces: Array.from(input.indices, i => weld.map[i]!),
    fixed: i => pinned.has(i) || sheet.rigid[i]! >= 0,
    skin,
    least: 0.5 * clearance,
  })
  for (let i = 0; i < weld.map.length; i++) {
    const j = 3 * weld.map[i]!
    let dd = 0
    for (let k = 0; k < 3; k++) {
      const d = positions[j + k]! - sheet.fit[j + k]!
      out[3 * i + k] = fit[3 * i + k]! + d
      dd += d * d
    }
    if (!Number.isFinite(dd)) throw Error('The cloth did not come to rest. Try a stiffer fabric or a closer fit.')
    total += sqrt(dd)
    most = max(most, sqrt(dd))
  }
  return {
    positions: out,
    stats: {
      nodes: sheet.count,
      steps: solved.steps,
      meanMovementMm: (1000 * total) / weld.map.length,
      maxMovementMm: 1000 * most,
      minGapMm: Number.isFinite(gap) ? 1000 * gap : 20,
      stretchPercent: solved.stretchPercent,
    },
  }
}

/** The faces of a layer that cloth above it can touch. Its lining looks at the skin and would push inwards. */
function outerFaces(layer: SettleSurface, skin: TriangleTree) {
  const {positions: p, indices} = layer,
    out: number[] = []
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [3 * indices[i]!, 3 * indices[i + 1]!, 3 * indices[i + 2]!]
    const at = (k: number) => (p[a + k]! + p[b + k]! + p[c + k]!) / 3
    if (skin.closest(at(0), at(1), at(2), 0.15)) {
      const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!] as const,
        v = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!] as const
      const facing =
        (u[1] * v[2] - u[2] * v[1]) * skin.nx +
        (u[2] * v[0] - u[0] * v[2]) * skin.ny +
        (u[0] * v[1] - u[1] * v[0]) * skin.nz
      if (facing < 0) continue
    }
    out.push(indices[i]!, indices[i + 1]!, indices[i + 2]!)
  }
  return out
}

/** The corners of a wide face can clear the skin while its middle does not. Lifts such faces off it. */
function clearFaces(options: {
  positions: Float64Array
  fit: Float64Array
  faces: readonly number[]
  fixed: (vertex: number) => boolean
  skin: TriangleTree
  least: number
}) {
  const {positions: p, fit, faces, fixed, skin, least} = options
  const spots = [
    [1 / 3, 1 / 3, 1 / 3],
    [0.5, 0.5, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
  ] as const
  const wide: number[] = []
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i]!,
      b = faces[i + 1]!,
      c = faces[i + 2]!
    if (max(span(p, a, b), span(p, b, c), span(p, c, a)) > 0.004) wide.push(i)
  }
  const gapAt = (q: Float64Array, ids: readonly number[], spot: readonly number[]) => {
    const at = (k: number) => ids.reduce((sum, id, m) => sum + spot[m]! * q[3 * id + k]!, 0)
    return skin.closest(at(0), at(1), at(2), 0.02) ? along(skin) : 0.02
  }
  for (let pass = 0; pass < 4; pass++) {
    let moved = false
    for (const i of wide) {
      const ids = [faces[i]!, faces[i + 1]!, faces[i + 2]!]
      if (ids.every(fixed)) continue
      for (const spot of spots) {
        const gap = gapAt(p, ids, spot)
        if (gap >= least - 1e-5) continue
        const {nx, ny, nz} = skin,
          lack = min(least, gapAt(fit, ids, spot)) - gap
        if (lack <= 1e-5) continue
        moved = true
        for (const id of ids) {
          if (fixed(id)) continue
          p[3 * id]! += lack * nx
          p[3 * id + 1]! += lack * ny
          p[3 * id + 2]! += lack * nz
        }
      }
    }
    if (!moved) break
  }
}

/** A node gathers cloth of several parts: a collar and the sleeve beneath it. It is held where any of it is. */
function heldNodes(sheet: ClothSheet, map: ArrayLike<number>, held: SettleInput['held']) {
  const out = new Array<number>(sheet.count).fill(0)
  if (held)
    for (let i = 0; i < map.length; i++) {
      const node = sheet.owner[map[i]!]!
      out[node] = max(out[node]!, held(i))
    }
  // Cloth right beside a fastening is sewn to it, or lies beneath it: it gives way over a few centimetres.
  const near = pointGrid(fade, sheet.count),
    fit = sheet.nodeFit
  near.build(fit)
  return out.map((value, i) => {
    let most = value
    if (value < 1)
      near.near(fit[3 * i]!, fit[3 * i + 1]!, fit[3 * i + 2]!, j => {
        if (out[j]! > 0.5) most = max(most, (1 - smoothstep(0.012, fade, span(fit, i, j))) ** 2)
      })
    return most
  })
}

const along = (t: TriangleTree) => t.dx * t.nx + t.dy * t.ny + t.dz * t.nz

interface SolveOptions {
  /** The skin first, then each layer beneath. */
  trees: readonly TriangleTree[]
  fabrics: readonly SettleFabric[]
  held: readonly number[]
  pins: readonly number[]
  ties: readonly SettleTie[]
  clearance: number
  thickness: number
  hold: readonly number[]
  steady: readonly number[]
  seconds: number
  progress: ((value: number) => void) | undefined
}

function solveSheet(sheet: ClothSheet, options: SolveOptions) {
  const {trees, fabrics, clearance, thickness, hold, steady} = options
  const n = sheet.count,
    rest = sheet.nodeCut,
    start = sheet.nodeFit
  const x = start.slice(),
    previous = start.slice(),
    v = new Float64Array(3 * n)
  const {triangles: t} = sheet
  const area = new Float64Array(t.length / 3),
    mass = new Float64Array(n)
  for (let i = 0; i < t.length; i += 3) {
    area[i / 3] = triangleArea(rest, t[i]!, t[i + 1]!, t[i + 2]!)
    for (let k = 0; k < 3; k++) mass[t[i + k]!]! += (area[i / 3]! / 3) * fabrics[t[i + k]!]!.density
  }
  let average = 0
  for (const m of mass) average += m / n
  const w = Float64Array.from(mass, m => 1 / max(m, 0.2 * average))
  for (const i of options.pins) w[i] = 0

  // Stretch: one link per edge. Bend: four nodes around each inner edge, whose weighted sum is the
  // curvature there (Bergou et al., "A quadratic bending model for inextensible surfaces", 2006).
  // Fastened cloth has the shape it is worn in, which can differ from the cut: a collar over an arm.
  const {held} = options
  const lengthOf = (a: number, b: number) => {
    const share = min(held[a]!, held[b]!)
    return (1 - share) * span(rest, a, b) + share * span(start, a, b)
  }
  const links: number[] = [],
    lengths: number[] = [],
    gives: number[] = []
  const folds: number[] = [],
    weights: number[] = [],
    bows: number[] = [],
    bends: number[] = []
  const edges = new Map<number, number>()
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = t[i + k]!,
        b = t[i + ((k + 1) % 3)]!,
        c = t[i + ((k + 2) % 3)]!
      const key = min(a, b) * n + max(a, b),
        other = edges.get(key)
      if (other === undefined) {
        edges.set(key, c)
        links.push(a, b)
        lengths.push(lengthOf(a, b))
        gives.push(2 / (fabrics[a]!.stretch + fabrics[b]!.stretch) / (h * h))
        continue
      }
      if (other < 0 || other === c) continue
      edges.set(key, -1)
      const worn = held[a]! + held[b]! + held[c]! + held[other]! > 2 ? start : rest
      const e = span(worn, a, b),
        A = triangleArea(worn, a, b, c),
        B = triangleArea(worn, a, b, other)
      if (e < 1e-5 || A < 1e-8 || B < 1e-8) continue
      // Cotangents at both ends of the edge, in each triangle.
      const ca = cotangent(worn, a, b, c),
        cb = cotangent(worn, b, a, c),
        da = cotangent(worn, a, b, other),
        db = cotangent(worn, b, a, other)
      const q = [cb + db, ca + da, -(ca + cb), -(da + db)]
      const sum = [0, 0, 0],
        ids = [a, b, c, other]
      for (let m = 0; m < 4; m++) for (let d = 0; d < 3; d++) sum[d]! += q[m]! * worn[3 * ids[m]! + d]!
      const shape = 0.5 * ((fabrics[a]!.shape ?? 0) + (fabrics[b]!.shape ?? 0))
      folds.push(...ids)
      weights.push(...q)
      bows.push(shape * Math.hypot(...(sum as [number, number, number])))
      bends.push((A + B) / (1.5 * (fabrics[a]!.bend + fabrics[b]!.bend)) / (h * h))
    }
  const stretchLinks = lengths.length
  for (let i = 0; i < sheet.joins.length; i += 2) {
    const a = sheet.joins[i]!,
      b = sheet.joins[i + 1]!
    links.push(a, b)
    lengths.push(lengthOf(a, b))
    gives.push(1 / 2000 / (h * h))
  }
  for (const [a, b, stiffness] of options.ties)
    if (a !== b) {
      links.push(a, b)
      lengths.push(span(rest, a, b))
      gives.push(1 / stiffness / (h * h))
    }
  const pairs = Int32Array.from(links),
    length = Float64Array.from(lengths),
    give = Float64Array.from(gives),
    linkOrder = colorOrder(pairs, 2, n)
  const fold = Int32Array.from(folds),
    weight = Float64Array.from(weights),
    bow = Float64Array.from(bows),
    bend = Float64Array.from(bends),
    foldOrder = colorOrder(fold, 4, n)

  // Cloth that lies on the body in the fit stays there: waistbands, cuffs, a neckline.
  const grip = new Float64Array(n),
    margin = trees.map(() => new Float64Array(n))
  for (const [k, tree] of trees.entries())
    for (let i = 0; i < n; i++) {
      const gap = tree.closest(start[3 * i]!, start[3 * i + 1]!, start[3 * i + 2]!, reach) ? along(tree) : reach
      // The node stands for a stack of cloth. Its innermost vertex keeps the clearance.
      const inside = max(0, sheet.depth[i]!)
      margin[k]![i] = k ? clearance * 0.5 + inside : min(clearance + inside, max(gap, 0.0006 + inside))
      if (k) continue
      const s = 1 - smoothstep(0.0025, 0.009, gap - inside)
      // Cloth that lies on top of a shoulder or an arm is carried there, also with some room beneath.
      const carried = (1 - smoothstep(0.006, 0.018, gap - inside)) * smoothstep(0.2, 0.6, tree.ny)
      grip[i] = max(400 * options.held[i]!, 60 * hold[i]! * max(s * s, gap < reach ? 0.4 * carried : 0))
    }

  const tethers = tie(
    pairs.subarray(0, 2 * (stretchLinks + sheet.joins.length / 2)),
    length,
    Array.from({length: n}, (_, i) => i).filter(i => !w[i] || options.held[i]! > 0.5),
    n,
  )

  const steps = max(1, Math.round(options.seconds / h))
  const planes = trees.map(() => new Float64Array(4 * n)),
    touching = trees.map(() => new Uint8Array(n)),
    due = trees.map(() => new Int32Array(n))
  const self = selfContact(sheet, w, thickness)
  const falling = Math.exp(-h * 2.5)
  // The fit stretches cloth over a bent knee or a bust. Snapping back to its cut it would pass through
  // the body, so it shrinks over the first third of the way.
  const worn = Float64Array.from(length, (_, c) => span(start, pairs[2 * c]!, pairs[2 * c + 1]!)),
    away = Float64Array.from(tethers.node, (to, i) => (to < 0 ? 0 : span(start, i, to)))
  for (let step = 0; step < steps; step++) {
    if (step % searchEvery === 0) {
      for (const [k, tree] of trees.entries()) findPlanes(tree, x, v, w, planes[k]!, touching[k]!, due[k]!, step)
      if (step % (3 * searchEvery) === 0) self.find(x)
    }
    // Falls freely at first, then comes to rest.
    const late = smoothstep(0.45, 1, step / steps)
    const keep = falling * Math.exp(-h * 40 * late)
    const shrunk = smoothstep(0, 0.35, step / steps)
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue
      const down = grip[i]! * grip[i]! * h,
        aside = max(grip[i]!, 16 * steady[i]!) ** 2 * h
      for (let j = 3 * i, k = 0; k < 3; k++, j++) {
        previous[j] = x[j]!
        let speed = v[j]! * keep
        if (k === 1) speed -= gravity * h
        const pull = k === 1 ? down : aside
        // Implicit, so that a stiff grip cannot overshoot.
        speed = (speed + pull * (start[j]! - x[j]!)) / (1 + pull * h)
        x[j]! += speed * h
      }
    }
    for (let o = 0; o < linkOrder.length; o++) {
      const c = linkOrder[o]!,
        a = pairs[2 * c]!,
        b = pairs[2 * c + 1]!,
        wa = w[a]!,
        wb = w[b]!
      if (wa + wb === 0) continue
      const i = 3 * a,
        j = 3 * b
      const dx = x[i]! - x[j]!,
        dy = x[i + 1]! - x[j + 1]!,
        dz = x[i + 2]! - x[j + 2]!
      const d = sqrt(dx * dx + dy * dy + dz * dz)
      if (d < 1e-9) continue
      const s = (worn[c]! + shrunk * (length[c]! - worn[c]!) - d) / (d * (wa + wb + give[c]!))
      x[i]! += wa * s * dx
      x[i + 1]! += wa * s * dy
      x[i + 2]! += wa * s * dz
      x[j]! -= wb * s * dx
      x[j + 1]! -= wb * s * dy
      x[j + 2]! -= wb * s * dz
    }
    for (let o = 0; o < foldOrder.length; o++) {
      const c = 4 * foldOrder[o]!
      const a = fold[c]!,
        b = fold[c + 1]!,
        d = fold[c + 2]!,
        e = fold[c + 3]!
      const qa = weight[c]!,
        qb = weight[c + 1]!,
        qd = weight[c + 2]!,
        qe = weight[c + 3]!
      const i = 3 * a,
        j = 3 * b,
        k = 3 * d,
        l = 3 * e
      const sx = qa * x[i]! + qb * x[j]! + qd * x[k]! + qe * x[l]!,
        sy = qa * x[i + 1]! + qb * x[j + 1]! + qd * x[k + 1]! + qe * x[l + 1]!,
        sz = qa * x[i + 2]! + qb * x[j + 2]! + qd * x[k + 2]! + qe * x[l + 2]!
      const s = sqrt(sx * sx + sy * sy + sz * sz)
      // Cloth flatter than its cut stays so. Pushing it back would need to know which way it bent.
      if (s <= bow[c / 4]! || s < 1e-9) continue
      const sum = qa * qa * w[a]! + qb * qb * w[b]! + qd * qd * w[d]! + qe * qe * w[e]!
      if (sum === 0) continue
      const f = (bow[c / 4]! - s) / (s * (sum + bend[c / 4]!))
      const fa = f * qa * w[a]!,
        fb = f * qb * w[b]!,
        fd = f * qd * w[d]!,
        fe = f * qe * w[e]!
      x[i]! += fa * sx
      x[i + 1]! += fa * sy
      x[i + 2]! += fa * sz
      x[j]! += fb * sx
      x[j + 1]! += fb * sy
      x[j + 2]! += fb * sz
      x[k]! += fd * sx
      x[k + 1]! += fd * sy
      x[k + 2]! += fd * sz
      x[l]! += fe * sx
      x[l + 1]! += fe * sy
      x[l + 2]! += fe * sz
    }
    // Weight travels one link per pass, so a long skirt would stretch. A tether stops it at its length.
    for (let i = 0; i < n; i++) {
      const to = tethers.node[i]!
      if (to < 0 || to === i || !w[i]) continue
      const a = 3 * i,
        b = 3 * to
      const dx = x[a]! - x[b]!,
        dy = x[a + 1]! - x[b + 1]!,
        dz = x[a + 2]! - x[b + 2]!
      const d = sqrt(dx * dx + dy * dy + dz * dz),
        most = max(tethers.reach[i]!, (1 - shrunk) * away[i]!)
      if (d <= most) continue
      const s = most / d - 1
      x[a]! += s * dx
      x[a + 1]! += s * dy
      x[a + 2]! += s * dz
    }
    self.solve(x)
    limitSpeed(x, previous)
    for (let k = trees.length - 1; k >= 0; k--) pushOut(x, previous, planes[k]!, touching[k]!, margin[k]!, fabrics)
    for (let i = 0; i < 3 * n; i++) v[i] = max(-1.5, min(1.5, (x[i]! - previous[i]!) / h))
    if (options.progress && step % 64 === 0) options.progress(step / steps)
  }

  evenOut(x, pairs.subarray(0, 2 * stretchLinks), w, fabrics)

  const strains = new Float64Array(stretchLinks)
  for (let c = 0; c < stretchLinks; c++)
    strains[c] = length[c]! > 1e-4 ? span(x, pairs[2 * c]!, pairs[2 * c + 1]!) / length[c]! - 1 : 0
  strains.sort()
  return {x, steps, stretchPercent: 100 * max(0, strains[floor(0.99 * (stretchLinks - 1))] ?? 0)}
}

/** Takes the ripple of single nodes out of the cloth. A fold spans several and stays; so does a pressed edge. */
function evenOut(x: Float64Array, pairs: Int32Array, w: Float64Array, fabrics: readonly SettleFabric[]) {
  const n = w.length,
    sum = new Float64Array(3 * n),
    count = new Uint8Array(n)
  for (const amount of [0.5, -0.53, 0.5, -0.53]) {
    sum.fill(0)
    count.fill(0)
    for (let c = 0; c < pairs.length; c += 2) {
      const a = pairs[c]!,
        b = pairs[c + 1]!
      count[a]!++
      count[b]!++
      for (let k = 0; k < 3; k++) {
        sum[3 * a + k]! += x[3 * b + k]!
        sum[3 * b + k]! += x[3 * a + k]!
      }
    }
    for (let i = 0; i < n; i++) {
      // The rim of a hem would be drawn in: it has cloth on one side only.
      if (!w[i] || count[i]! < 5) continue
      const share = amount * (1 - (fabrics[i]!.shape ?? 0))
      for (let j = 3 * i; j < 3 * i + 3; j++) x[j]! += share * (sum[j]! / count[i]! - x[j]!)
    }
  }
}

/**
 * The nearest fastened node of each node and the way to it along the cloth (Kim et al., "Long range
 * attachments", 2012). The way along the links is a few percent longer than the straight one.
 */
function tie(pairs: Int32Array, length: Float64Array, anchors: readonly number[], n: number) {
  const node = new Int32Array(n).fill(-1),
    reach = new Float64Array(n).fill(Infinity)
  const near: number[][] = Array.from({length: n}, () => [])
  for (let c = 0; c < pairs.length / 2; c++) {
    near[pairs[2 * c]!]!.push(pairs[2 * c + 1]!, length[c]!)
    near[pairs[2 * c + 1]!]!.push(pairs[2 * c]!, length[c]!)
  }
  let front = anchors.slice()
  for (const i of front) {
    node[i] = i
    reach[i] = 0
  }
  while (front.length) {
    const next = new Set<number>()
    for (const i of front)
      for (let k = 0; k < near[i]!.length; k += 2) {
        const j = near[i]![k]!,
          d = reach[i]! + near[i]![k + 1]!
        if (d >= reach[j]! - 1e-9) continue
        reach[j] = d
        node[j] = node[i]!
        next.add(j)
      }
    front = Array.from(next)
  }
  return {node, reach: reach.map(d => 0.98 * d)}
}

function smoothstep(from: number, to: number, value: number) {
  const s = min(1, max(0, (value - from) / (to - from)))
  return s * s * (3 - 2 * s)
}
function span(p: ArrayLike<number>, a: number, b: number) {
  return Math.hypot(p[3 * a]! - p[3 * b]!, p[3 * a + 1]! - p[3 * b + 1]!, p[3 * a + 2]! - p[3 * b + 2]!)
}
function triangleArea(p: ArrayLike<number>, a: number, b: number, c: number) {
  const u = span(p, a, b),
    v = span(p, b, c),
    w = span(p, c, a),
    s = (u + v + w) / 2
  return sqrt(max(0, s * (s - u) * (s - v) * (s - w)))
}
/** Cotangent of the angle at `a`, between `b` and `c`. A sliver is taken for a narrow triangle. */
function cotangent(p: ArrayLike<number>, a: number, b: number, c: number) {
  let dot = 0
  for (let k = 0; k < 3; k++) dot += (p[3 * b + k]! - p[3 * a + k]!) * (p[3 * c + k]! - p[3 * a + k]!)
  return max(-4, min(4, dot / max(1e-9, 2 * triangleArea(p, a, b, c))))
}

/**
 * The plane of the nearest triangle under each node. It holds until the next search, which cloth in the
 * air can put off for as long as it needs to come near.
 */
function findPlanes(
  tree: TriangleTree,
  x: Float64Array,
  v: Float64Array,
  w: Float64Array,
  plane: Float64Array,
  touching: Uint8Array,
  due: Int32Array,
  step: number,
) {
  for (let i = 0; i < w.length; i++) {
    if (step < due[i]!) continue
    touching[i] = 0
    const j = 3 * i
    if (!w[i]) continue
    const near = tree.closest(x[j]!, x[j + 1]!, x[j + 2]!, reach)
    const {nx, ny, nz, dx, dy, dz} = tree
    const side = near ? along(tree) : reach,
      d = near ? sqrt(dx * dx + dy * dy + dz * dz) : reach
    const speed = Math.hypot(v[j]!, v[j + 1]!, v[j + 2]!)
    due[i] = step + (side > 0.008 ? min(12 * searchEvery, floor((side - 0.008) / ((speed + 0.15) * h))) : 0)
    if (!near) continue
    touching[i] = 1
    let ax = nx,
      ay = ny,
      az = nz
    // Around an edge the way out is away from the closest point, not along one face.
    if (side > 0 && d > 1e-6) {
      ax = dx / d
      ay = dy / d
      az = dz / d
    }
    plane[4 * i] = ax
    plane[4 * i + 1] = ay
    plane[4 * i + 2] = az
    plane[4 * i + 3] = ax * (x[j]! - dx) + ay * (x[j + 1]! - dy) + az * (x[j + 2]! - dz)
  }
}

/** Cloth moves less in a step than the skin is searched for ahead of it. */
function limitSpeed(x: Float64Array, previous: Float64Array) {
  const most = 0.0015
  for (let i = 0; i < x.length; i += 3) {
    const dx = x[i]! - previous[i]!,
      dy = x[i + 1]! - previous[i + 1]!,
      dz = x[i + 2]! - previous[i + 2]!
    const d = sqrt(dx * dx + dy * dy + dz * dz)
    if (d <= most) continue
    x[i] = previous[i]! + (dx * most) / d
    x[i + 1] = previous[i + 1]! + (dy * most) / d
    x[i + 2] = previous[i + 2]! + (dz * most) / d
  }
}

function pushOut(
  x: Float64Array,
  previous: Float64Array,
  plane: Float64Array,
  touching: Uint8Array,
  margin: Float64Array,
  fabrics: readonly SettleFabric[],
) {
  for (let i = 0; i < touching.length; i++) {
    if (!touching[i]) continue
    const j = 3 * i,
      nx = plane[4 * i]!,
      ny = plane[4 * i + 1]!,
      nz = plane[4 * i + 2]!
    const lack = margin[i]! - (nx * x[j]! + ny * x[j + 1]! + nz * x[j + 2]! - plane[4 * i + 3]!)
    if (lack <= 0) continue
    // Nothing goes further in. Cloth that starts deep comes out over some steps instead of being thrown.
    const inwards =
      (previous[j]! - x[j]!) * nx + (previous[j + 1]! - x[j + 1]!) * ny + (previous[j + 2]! - x[j + 2]!) * nz
    const depth = min(lack, 0.0008 + max(0, inwards))
    x[j]! += depth * nx
    x[j + 1]! += depth * ny
    x[j + 2]! += depth * nz
    const mx = x[j]! - previous[j]!,
      my = x[j + 1]! - previous[j + 1]!,
      mz = x[j + 2]! - previous[j + 2]!
    const out = mx * nx + my * ny + mz * nz
    const tx = mx - out * nx,
      ty = my - out * ny,
      tz = mz - out * nz
    const slide = sqrt(tx * tx + ty * ty + tz * tz)
    if (slide < 1e-12) continue
    const f = min(1, (fabrics[i]!.friction * depth) / slide)
    x[j]! -= f * tx
    x[j + 1]! -= f * ty
    x[j + 2]! -= f * tz
  }
}

/**
 * Cloth against cloth. Each node is a small disc; two discs that face each other from different parts
 * of the garment stay on the side they were on. The side is remembered for as long as they are near.
 */
function selfContact(sheet: ClothSheet, w: Float64Array, thickness: number) {
  const n = sheet.count,
    radius = 1.05 * sheet.spacing,
    grid = pointGrid(1.5 * radius, n)
  let sides = new Map<number, number>()
  let pairs = new Int32Array(0),
    signs = new Float64Array(0),
    count = 0
  const normal = new Float64Array(3 * n)
  return {
    find(x: Float64Array) {
      sheetNormals(sheet, x, normal)
      grid.build(x)
      const next = new Map<number, number>()
      const found: number[] = [],
        side: number[] = []
      for (let i = 0; i < n; i++)
        grid.near(x[3 * i]!, x[3 * i + 1]!, x[3 * i + 2]!, j => {
          if (j <= i || (!w[i] && !w[j])) return
          const dx = x[3 * i]! - x[3 * j]!,
            dy = x[3 * i + 1]! - x[3 * j + 1]!,
            dz = x[3 * i + 2]! - x[3 * j + 2]!
          if (dx * dx + dy * dy + dz * dz > 2.25 * radius * radius) return
          if (span(sheet.nodeCut, i, j) < 3 * sheet.spacing) return
          const key = i * n + j
          if (next.has(key)) return
          let sign = sides.get(key)
          if (sign === undefined) {
            let a = 0
            for (let k = 0; k < 3; k++) a += (x[3 * j + k]! - x[3 * i + k]!) * normal[3 * i + k]!
            sign = a < 0 ? -1 : 1
          }
          next.set(key, sign)
          found.push(i, j)
          side.push(sign)
        })
      sides = next
      pairs = Int32Array.from(found)
      signs = Float64Array.from(side)
      count = side.length
    },
    solve(x: Float64Array) {
      for (let c = 0; c < count; c++) {
        const i = pairs[2 * c]!,
          j = pairs[2 * c + 1]!,
          a = 3 * i,
          b = 3 * j,
          sign = signs[c]!
        // Both discs agree on the direction between them.
        const facing =
          normal[a]! * normal[b]! + normal[a + 1]! * normal[b + 1]! + normal[a + 2]! * normal[b + 2]! < 0 ? -1 : 1
        let nx = normal[a]! + facing * normal[b]!,
          ny = normal[a + 1]! + facing * normal[b + 1]!,
          nz = normal[a + 2]! + facing * normal[b + 2]!
        const l = sqrt(nx * nx + ny * ny + nz * nz)
        if (l < 0.5) continue
        nx *= sign / l
        ny *= sign / l
        nz *= sign / l
        const dx = x[b]! - x[a]!,
          dy = x[b + 1]! - x[a + 1]!,
          dz = x[b + 2]! - x[a + 2]!
        const off = dx * nx + dy * ny + dz * nz
        if (off >= thickness) continue
        const aside = dx * dx + dy * dy + dz * dz - off * off
        if (aside > radius * radius) continue
        const share = (0.5 * min(thickness - off, 0.0008) * (1 - aside / (radius * radius))) / (w[i]! + w[j]!)
        x[a]! -= w[i]! * share * nx
        x[a + 1]! -= w[i]! * share * ny
        x[a + 2]! -= w[i]! * share * nz
        x[b]! += w[j]! * share * nx
        x[b + 1]! += w[j]! * share * ny
        x[b + 2]! += w[j]! * share * nz
      }
    },
  }
}

/**
 * Orders constraints into groups that share no node. In mesh order a pass pushes an error along the
 * rows, and the cloth leans to one side; group after group it spreads evenly.
 */
function colorOrder(nodes: Int32Array, width: number, particles: number): Int32Array {
  const count = nodes.length / width,
    used = new Uint32Array(particles),
    color = new Uint8Array(count),
    sizes = new Int32Array(33)
  for (let c = 0; c < count; c++) {
    let taken = 0
    for (let k = 0; k < width; k++) taken |= used[nodes[width * c + k]!]!
    const free = ~taken,
      k = free === 0 ? 32 : 31 - Math.clz32(free & -free)
    color[c] = k
    if (k < 32) for (let m = 0; m < width; m++) used[nodes[width * c + m]!]! |= 1 << k
    sizes[k]!++
  }
  for (let k = 0, sum = 0; k < 33; k++) {
    const size = sizes[k]!
    sizes[k] = sum
    sum += size
  }
  const order = new Int32Array(count)
  for (let c = 0; c < count; c++) order[sizes[color[c]!]!++] = c
  return order
}
