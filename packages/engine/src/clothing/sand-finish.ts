// Folded tape and hardware in the same local frame as the cut. Dimensions
// are metres. The profile rolls around the edge and returns on the inside.
import type {
  ContactTree,
  EdgePoint,
  GridRows,
  GridSample,
  GridVertex,
  PanelBuilder,
  SandBuilder,
  SeamNode,
} from '../types/garments.ts'
import {Vector3} from 'three'

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t
export const smooth = (t: number): number => ((t = Math.max(0, Math.min(1, t))), t * t * (3 - 2 * t))
// A tension crease rolls up on one side of the pull and hollows on the other.
export const crease = (t: number): number => bell(t) - 0.44 * bell((t - 1.31) / 0.72)
export const bell = (t: number): number => Math.exp(-t * t)
const tau = Math.PI * 2

export function grid(
  b: Pick<PanelBuilder, 'vertex' | 'quad'>,
  name: string,
  n: number,
  m: number,
  sample: GridSample,
  reverse = false,
): GridRows {
  const rows: GridRows = []
  for (let j = 0; j <= m; j++) {
    const row: GridVertex[] = [],
      prev = rows[j - 1]
    let u = 0
    for (let i = 0; i <= n; i++) {
      const p = sample(i / n, j / m, i, j)
      if (i) u += p.distanceTo(row[i - 1].p)
      const v = j ? prev[i].v + p.distanceTo(prev[i].p) : 0
      const id = b.vertex(name, p, u, v)
      row.push({id, p, v, node: null, normal: null} as unknown as GridVertex)
      if (i && j) {
        const a = prev[i - 1].id,
          c = prev[i].id,
          d = row[i - 1].id
        if (reverse) b.quad(a, d, id, c)
        else b.quad(a, c, id, d)
      }
    }
    rows.push(row)
  }
  rows.flip = reverse
  return rows
}

function crossGrain(line: EdgePoint[], side: number) {
  return line.map(({normal}, i) => {
    const t = new Vector3().subVectors((line[i + 1] ?? line[i]).p, (line[i - 1] ?? line[i]).p).normalize()
    const across = new Vector3().crossVectors(normal, t)
    // The two halves of a neck or waist band meet on the centre plane.
    if (!i && Math.abs(line[i].p.x) < 1e-6 && Math.abs(t.x) > 0.95) across.x = 0
    return across.normalize().multiplyScalar(side)
  })
}

// An edge curve is sampled on the finished panel, so the binding also
// follows the smaller tension folds. Keep both selvedges slightly proud.
export function tape(
  b: SandBuilder,
  name: string,
  line: EdgePoint[],
  width: number,
  side: number,
  rolled = true,
  lift = 0,
): void {
  const profile = rolled
    ? [
        [-0.3, -1.65],
        [-0.85, -0.95],
        [-0.9, 0.2],
        [-0.35, 1.16],
        [0.65, 1.58],
        [1.35, 1.33],
        [1.95, 1.01],
        [2.45, 1.26],
        [width - 1.55, 1.3],
        [width - 0.94, 0.95],
        [width - 0.4, 1.16],
        [width, 0.7],
        [width, -0.48],
      ]
    : [
        [-width / 2, -0.35],
        [-width * 0.48, 0.42],
        [-width * 0.27, 0.72],
        [0, 0.56],
        [width * 0.27, 0.72],
        [width * 0.48, 0.42],
        [width / 2, -0.35],
      ]
  const frames = crossGrain(line, side)
  const strip = grid(
    b,
    name,
    line.length - 1,
    profile.length - 1,
    (_, v, i, j) => {
      const [x, h] = profile[j],
        {p, normal} = line[i]
      return p
        .clone()
        .addScaledVector(frames[i], x * 0.001)
        .addScaledVector(normal, (h + lift) * 0.001)
    },
    side < 0,
  )
  for (const [j, row] of strip.entries())
    for (const v of row) {
      b.occlusion[v.id] = rolled
        ? [0.69, 0.62, 0.4, 0.1, 0, 0.03, 0.24, 0, 0, 0.23, 0.02, 0.29, 0.55][j]
        : [0.39, 0.23, 0.03, 0.14, 0.04, 0.19, 0.4][j]
    }
}

// A double fold of bias tape. The rounded outer turn, compressed stitch
// beds and underside each have their own normals and contact shading.
export function binding(b: SandBuilder, line: EdgePoint[], side: number, turn: number): EdgePoint | undefined {
  const profile = [
    [6, -1.6, 0.62],
    [1, -1.65, 0.68],
    [-0.6, -1.35, 0.68],
    [-1.5, -0.3, 0.56],
    [-1.8, 1, 0.41],
    [-1.5, 2.5, 0.16],
    [-0.65, 3.55, 0.03],
    [0.35, 3.98, 0],
    [1.4, 3.84, 0.05],
    [2, 3.22, 0.26],
    [2.45, 3.65, 0.05],
    [4.6, 3.86, 0],
    [6.15, 3.6, 0.03],
    [6.7, 3.05, 0.21],
    [7.25, 3.42, 0.04],
    [8.1, 3.2, 0.05],
    [8.75, 2.35, 0.18],
    [9, 1.12, 0.43],
    [8.7, -0.58, 0.7],
    [6, -1.6, 0.62],
  ]
  // Round the front corner with one tangent across the turn. The rear
  // binding terminates beneath this arc, one thickness lower.
  if (Number.isFinite(turn)) {
    line = line.slice()
    const a = line[turn - 6],
      d = line[turn + 9],
      tip = line[turn]
    const c = tip.p.clone().lerp(d.p, 0.2)
    const b = a.p.clone().lerp(tip.p, 0.64)
    b.y = mix(a.p.y, tip.p.y, 0.15)
    for (let j = 1; j < 15; j++) {
      const t = j / 15,
        r = 1 - t
      line[turn - 6 + j] = {
        p: a.p
          .clone()
          .multiplyScalar(r * r * r)
          .addScaledVector(b, 3 * r * r * t)
          .addScaledVector(c, 3 * r * t * t)
          .addScaledVector(d.p, t * t * t),
        normal: a.normal.clone().lerp(d.normal, t).normalize(),
      }
    }
    // Keep the transition off the seam cusp at the overlap.
    for (let pass = 0; pass < 5; pass++)
      line = line.map((v, i) => {
        if (i <= turn - 6 || i === line.length - 1) return v
        const a = line[i - 1],
          c = line[i + 1]
        return {
          p: a.p.clone().lerp(c.p, 0.5).lerp(v.p, 0.32),
          normal: a.normal.clone().lerp(c.normal, 0.5).lerp(v.normal, 0.32).normalize(),
        }
      })
  }
  for (let pass = 0; pass < 4; pass++)
    line = line.map((v, i) => {
      if (!i || i === line.length - 1) return v
      return {
        p: line[i - 1].p
          .clone()
          .lerp(line[i + 1].p, 0.5)
          .lerp(v.p, 0.54),
        normal: line[i - 1].normal
          .clone()
          .lerp(line[i + 1].normal, 0.5)
          .lerp(v.normal, 0.4)
          .normalize(),
      }
    })
  const frames = crossGrain(line, side)
  const rows = grid(
    b,
    'binding',
    line.length - 1,
    profile.length - 1,
    (u, v, i, j) => {
      const [x, h] = profile[j],
        {p, normal} = line[i]
      const center = smooth((i - turn + 2) / 7)
      return p
        .clone()
        .addScaledVector(frames[i], (x - 3.6 * center) * 0.001)
        .addScaledVector(
          normal,
          (h + 0.24 * center + (Number.isFinite(turn) ? 2.95 * bell((i - turn) / 6) : 0)) * 0.001,
        )
    },
    side < 0,
  )
  for (const [j, row] of rows.entries()) for (const v of row) b.occlusion[v.id] = profile[j][2]
  if (Number.isFinite(turn)) {
    const v = line[turn - 1]
    return {p: rows[11][turn - 1].p.clone().addScaledVector(v.normal, -0.0038), normal: v.normal}
  }
}

export function snap(b: PanelBuilder, {p, normal}: EdgePoint, radius: number, offset = 0.0008): void {
  const a = new Vector3(1, 0, 0)
  if (Math.abs(normal.x) > 0.85) a.set(0, 1, 0)
  const side = new Vector3().crossVectors(normal, a).normalize()
  a.crossVectors(side, normal)
  const profile = [
    [1, -0.22],
    [1, 0.16],
    [0.95, 0.29],
    [0.85, 0.32],
    [0.79, 0.25],
    [0.75, 0.29],
    [0.7, 0.49],
    [0.5, 0.62],
    [0.28, 0.69],
    [0.001, 0.72],
  ]
  grid(b, 'snaps', 24, profile.length - 1, (u, v, i, j) => {
    const [r, h] = profile[j]
    return p
      .clone()
      .addScaledVector(normal, radius * h + offset)
      .addScaledVector(a, radius * r * Math.cos(tau * u))
      .addScaledVector(side, radius * r * Math.sin(tau * u))
  })
}

// Sew matching panel edges for the fitting pass while retaining independent
// UVs. Relax the seam and neighboring courses together against the wearer.
export function settle(b: PanelBuilder, panels: GridRows[], tree: ContactTree, gap: number): void {
  const points: SeamNode[] = [],
    seams = new Map<string | false, SeamNode>()
  for (const rows of panels)
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j],
        prev = rows[j - 1]
      for (let i = 0; i < row.length; i++) {
        const v = row[i],
          p = v.p
        const edge = !i || !j || i === row.length - 1 || j === rows.length - 1
        const key = edge && Math.round(p.x * 1e6) + ',' + Math.round(p.y * 1e6) + ',' + Math.round(p.z * 1e6)
        let node = edge && seams.get(key)
        if (!node) {
          node = {p, edges: [], normal: new Vector3(), weight: 0, fold: 0, count: 0}
          if (edge) seams.set(key, node)
          points.push(node)
        }
        if (rows.fitWeight) node.weight = rows.fitWeight(i / (row.length - 1), j / (rows.length - 1))
        v.node = node
        v.normal = node.normal
        v.p = node.p
        if (i) connect(node, row[i - 1].node)
        if (prev?.[i]) connect(node, prev[i].node)
      }
    }
  function connect(a: SeamNode, b: SeamNode) {
    a.edges.push(b.p)
    b.edges.push(a.p)
  }
  // At a join the same course may have been sewn from either side.
  // Keep the first occurrence without allocating a Set per grid point.
  for (const {edges} of points)
    if (edges.length >= 4) {
      for (let i = edges.length - 1; i > 0; i--) if (edges.indexOf(edges[i]) < i) edges.splice(i, 1)
    }
  // Reuse the normal vector for the next position during relaxation.
  // normals() clears it before accumulating contributions at a seam.
  for (let k = 0; k < 12; k++) {
    for (const {p, normal: next, edges} of points) {
      next.set(0, 0, 0)
      for (let i = 0; i < edges.length; i++) next.add(edges[i])
      next.multiplyScalar(1 / edges.length).lerp(p, edges.length < 4 ? 0.974 : 0.46)
    }
    for (const {p, normal: next, weight} of points) {
      p.copy(next)
      if ((k === 0 || k === 5 || k === 11) && tree.closest(p.x, p.y, p.z, 0.056, null)) {
        const d = gap - tree.dx * tree.nx - tree.dy * tree.ny - tree.dz * tree.nz
        const shift = d > 0 ? d : Math.max(-0.009, d) * (weight || 0) * 0.77
        p.x += tree.nx * shift
        p.y += tree.ny * shift
        p.z += tree.nz * shift
      }
    }
  }
  // Resolve fine compression after the large-scale fit. Average across
  // sewn edges so the front and back never tear apart when folds cross.
  normals()
  for (const rows of panels)
    if (rows.fold)
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j],
          height = j / (rows.length - 1)
        for (let i = 0; i < row.length; i++) {
          const {node, p} = row[i]
          node.fold += rows.fold(i / (row.length - 1), height, p)
          node.count++
        }
      }
  for (const v of points) if (v.count) v.p.addScaledVector(v.normal, (0.001 * v.fold) / v.count)
  normals()
  // Estimate how much sky each fold loses to the fabric on either side.
  // The short and long baselines distinguish stitch dents from broad rolls.
  b.occlusion = []
  const dir = new Vector3()
  function slope(v: EdgePoint, a: EdgePoint | undefined, c: EdgePoint | undefined) {
    return a && c
      ? Math.max(
          0,
          dir.subVectors(a.p, v.p).normalize().dot(v.normal) + dir.subVectors(c.p, v.p).normalize().dot(v.normal),
        )
      : 0
  }
  for (const rows of panels)
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j]
      for (let i = 0; i < row.length; i++) {
        const v = row[i]
        v.p.toArray(b.positions, 3 * v.id)
        const horizon = Math.max(
          slope(v, row[i - 2], row[i + 2]),
          slope(v, rows[j - 2]?.[i], rows[j + 2]?.[i]),
          slope(v, row[i - 5], row[i + 5]),
          slope(v, rows[j - 5]?.[i], rows[j + 5]?.[i]),
        )
        b.occlusion[v.id] = Math.min(0.72, 0.88 * Math.max(0, horizon - 0.078))
      }
    }
  function normals() {
    for (const v of points) v.normal.set(0, 0, 0)
    const a = new Vector3(),
      c = new Vector3()
    for (const rows of panels)
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j]
        for (let i = 0; i < row.length; i++) {
          const v = row[i]
          a.subVectors((row[i + 1] ?? v).p, (row[i - 1] ?? v).p)
          c.subVectors((rows[j + 1]?.[i] ?? v).p, (rows[j - 1]?.[i] ?? v).p)
          v.normal.add(
            a
              .cross(c)
              .normalize()
              .multiplyScalar(rows.flip ? -1 : 1),
          )
        }
      }
    for (const v of points) v.normal.normalize()
  }
}
