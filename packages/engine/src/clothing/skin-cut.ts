import {Matrix4, Vector3} from 'three'
import type {NightBody, NightBuilder, NightFrame, SurfacePoint} from '../types/night-outerwear.ts'
import type {BindReference} from '../types/patterns.ts'
import {bodyColliders} from './cloth-contact.ts'
import {grid, smooth} from './sand-finish.ts'

/** Metres inside (positive) or outside (negative) the outline of the garment. */
export type Outline = (p: Vector3) => number

interface SkinNode extends SurfacePoint {
  /** The point of the skin the node was cut from, and the direction away from it. */
  skin: Vector3
  out: Vector3
  near: number[]
  edge: boolean
}

/** A garment sheet cut out of the wearer's skin, with its open edges in winding order. */
export interface SkinSheet {
  nodes: SkinNode[]
  faces: number[]
  edges: SurfacePoint[][]
}

// Close-fitting pieces follow every contour of the wearer, so take the sheet from the skin itself and
// clip it along an outline. Membrane tension then spans the hollows that stretch cloth never reaches.
export function skinCut(
  body: NightBody,
  frame: NightFrame,
  outline: Outline,
  {gap = 0.0024, tension = 48}: {gap?: number; tension?: number} = {},
): SkinSheet {
  const {positions: p} = frame,
    t = body.triangles!
  const inside = new Float32Array(p.length / 3)
  const point = new Vector3()
  for (let i = 0; i < inside.length; i++) inside[i] = outline(point.fromArray(p, 3 * i))
  const nodes: SkinNode[] = [],
    ids = new Map<number, number>()
  const add = (key: number, at: Vector3) => {
    let id = ids.get(key)
    if (id === undefined) {
      id = nodes.length
      nodes.push({p: at, normal: new Vector3(), skin: at.clone(), out: new Vector3(), near: [], edge: false})
      ids.set(key, id)
    }
    return id
  }
  const corner = (i: number) => add(i, new Vector3().fromArray(p, 3 * i))
  const cross = (i: number, j: number) => {
    const a = Math.min(i, j),
      b = Math.max(i, j)
    const from = new Vector3().fromArray(p, 3 * a),
      to = new Vector3().fromArray(p, 3 * b)
    return add((a + 1) * inside.length + b, from.lerp(to, inside[a] / (inside[a] - inside[b])))
  }
  let faces: number[] = []
  for (let i = 0; i < t.length; i += 3) {
    const ring: number[] = []
    for (let k = 0; k < 3; k++) {
      const a = t[i + k],
        b = t[i + ((k + 1) % 3)]
      if (inside[a] > 0) ring.push(corner(a))
      if (inside[a] > 0 !== inside[b] > 0) ring.push(cross(a, b))
    }
    for (let k = 2; k < ring.length; k++) faces.push(ring[0], ring[k - 1], ring[k])
  }
  faces = largestPiece(faces, nodes.length)
  const next = openEdges(faces)
  for (let i = 0; i < faces.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = faces[i + k],
        b = faces[i + ((k + 1) % 3)]
      nodes[a].near.push(b)
      if (next.has(a) && next.get(a) === b) nodes[b].near.push(a)
    }
  // An edge only relaxes along itself, or the whole sheet would shrink away from its outline.
  const before = new Map([...next].map(([a, b]) => [b, a]))
  for (const [a, b] of next) {
    nodes[a].edge = true
    nodes[a].near = [before.get(a) ?? b, b]
  }
  const used = nodes.filter(node => node.near.length)
  // Hold each point off the skin it was cut from. The nearest skin can belong to the other thigh.
  faceNormals(nodes, faces)
  for (const node of used) node.out.copy(node.normal)
  const moved = nodes.map(() => new Vector3())
  for (let pass = 0; pass < tension; pass++) {
    for (const [i, node] of nodes.entries()) {
      if (!node.near.length) continue
      const to = moved[i].set(0, 0, 0)
      for (const j of node.near) to.add(nodes[j].p)
      to.divideScalar(node.near.length).lerp(node.p, node.edge ? 0.6 : 0.35)
    }
    for (const [i, node] of nodes.entries()) if (node.near.length) node.p.copy(moved[i])
    for (const node of used) {
      const short = gap - moved[0].subVectors(node.p, node.skin).dot(node.out)
      if (short > 0) node.p.addScaledVector(node.out, short)
    }
  }
  faceNormals(nodes, faces)
  return {nodes, faces, edges: loops(next).map(loop => loop.map(i => nodes[i]))}
}

function faceNormals(nodes: SurfacePoint[], faces: ArrayLike<number>) {
  const a = new Vector3(),
    b = new Vector3()
  for (const {normal} of nodes) normal.set(0, 0, 0)
  for (let i = 0; i < faces.length; i += 3) {
    const [u, v, w] = [nodes[faces[i]], nodes[faces[i + 1]], nodes[faces[i + 2]]]
    a.subVectors(v.p, u.p).cross(b.subVectors(w.p, u.p))
    for (const node of [u, v, w]) node.normal.add(a)
  }
  for (const {normal} of nodes) normal.normalize()
}

// An outline can also cross a hand or the other side of a limb. Only the largest piece is the garment.
function largestPiece(faces: number[], count: number): number[] {
  const root = Int32Array.from({length: count}, (_, i) => i)
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]]
    return i
  }
  for (let i = 0; i < faces.length; i += 3) {
    root[find(faces[i + 1])] = find(faces[i])
    root[find(faces[i + 2])] = find(faces[i])
  }
  const size = new Map<number, number>()
  for (let i = 0; i < faces.length; i += 3) size.set(find(faces[i]), (size.get(find(faces[i])) ?? 0) + 1)
  const [main] = [...size].sort((a, b) => b[1] - a[1])[0] ?? []
  return faces.filter((_, i) => find(faces[i - (i % 3)]) === main)
}

function openEdges(faces: number[]): Map<number, number> {
  const pairs = new Set<string>()
  const each = (visit: (a: number, b: number) => void) => {
    for (let i = 0; i < faces.length; i += 3) for (let k = 0; k < 3; k++) visit(faces[i + k], faces[i + ((k + 1) % 3)])
  }
  each((a, b) => pairs.add(a + ',' + b))
  const next = new Map<number, number>()
  each((a, b) => {
    if (!pairs.has(b + ',' + a)) next.set(a, b)
  })
  return next
}

function loops(next: Map<number, number>): number[][] {
  const out: number[][] = [],
    left = new Set(next.keys())
  for (const start of next.keys()) {
    const loop: number[] = []
    for (let i: number | undefined = start; i !== undefined && left.delete(i); i = next.get(i)) loop.push(i)
    if (loop.length > 11) out.push(loop)
  }
  return out
}

/** The open edge as an evenly spaced closed line, ready for `turnedEdge`. */
export function hemLine(edge: SurfacePoint[], step = 0.005): SurfacePoint[] {
  const at = [0]
  for (let i = 1; i <= edge.length; i++) at.push(at[i - 1] + edge[i % edge.length].p.distanceTo(edge[i - 1].p))
  const length = at[edge.length],
    count = Math.max(12, Math.round(length / step))
  let line: SurfacePoint[] = []
  for (let k = 0, i = 0; k < count; k++) {
    const s = (k / count) * length
    while (at[i + 1] < s) i++
    const a = edge[i],
      b = edge[(i + 1) % edge.length],
      f = (s - at[i]) / Math.max(1e-9, at[i + 1] - at[i])
    line.push({p: a.p.clone().lerp(b.p, f), normal: a.normal.clone().lerp(b.normal, f).normalize()})
  }
  for (let pass = 0; pass < 3; pass++)
    line = line.map(({p, normal}, k) => {
      const a = line[(k + count - 1) % count],
        b = line[(k + 1) % count]
      return {
        p: a.p.clone().lerp(b.p, 0.5).lerp(p, 0.5),
        normal: a.normal.clone().add(b.normal).add(normal).normalize(),
      }
    })
  return [...line, line[0]]
}

// The cloth turns under along an open edge and is held by a narrow bonded seam. Offsets in mm: across the
// sheet, then away from the skin.
const turned = [
  [5, 0.02],
  [3.4, 0.34],
  [1.4, 0.42],
  [0.1, 0.24],
  [-0.4, -0.3],
  [0, -0.95],
  [3, -1.15],
]
export function turnedEdge(
  b: Pick<NightBuilder, 'vertex' | 'quad' | 'occlusion'>,
  region: string,
  line: SurfacePoint[],
) {
  const last = line.length - 1
  const across = line.map(({normal}, i) => {
    const along = new Vector3().subVectors(line[i === last ? 1 : i + 1].p, line[i ? i - 1 : last - 1].p)
    return new Vector3().crossVectors(normal, along).normalize()
  })
  const rows = grid(b, region, last, turned.length - 1, (_, v, i, j) =>
    line[i].p
      .clone()
      .addScaledVector(across[i], turned[j][0] * 0.001)
      .addScaledVector(line[i].normal, turned[j][1] * 0.001),
  )
  for (const row of rows) for (const {id} of row) b.occlusion[id] = 0
}

/** The narrow strap that follows `line` over the skin: a flat tube, open at both ends. */
export function strap(
  b: Pick<NightBuilder, 'vertex' | 'quad' | 'occlusion'>,
  region: string,
  line: SurfacePoint[],
  width: number,
) {
  const section = [
    [0, -0.5],
    [0.5, -0.4],
    [0.52, 0.2],
    [0.44, 0.9],
    [0.2, 1.05],
    [-0.2, 1.05],
    [-0.44, 0.9],
    [-0.52, 0.2],
    [-0.5, -0.4],
    [0, -0.5],
  ]
  const across = line.map(({normal}, i) => {
    const along = new Vector3().subVectors((line[i + 1] ?? line[i]).p, (line[i - 1] ?? line[i]).p)
    return new Vector3().crossVectors(normal, along).normalize()
  })
  const rows = grid(b, region, line.length - 1, section.length - 1, (_, v, i, j) =>
    line[i].p
      .clone()
      .addScaledVector(across[i], section[j][0] * width)
      .addScaledVector(line[i].normal, section[j][1] * 0.001),
  )
  for (const row of rows) for (const {id} of row) b.occlusion[id] = 0
}

interface SkinBond {
  at: Uint32Array
  weights: Float32Array
  hold: Float32Array
}
const bonds = new WeakMap<Float32Array, SkinBond>()

type Sewn = {positions: Float32Array; indices: ArrayLike<number>}
type SkinnedFrame = NightFrame & Partial<Pick<BindReference, 'skin'>>

// Which side of the body moves each skin vertex: 1 left, -1 right, 0 the trunk.
function skinSides(body: NightBody, {skin}: SkinnedFrame, count: number): Int8Array {
  const sides = new Int8Array(count)
  if (!skin) return sides
  for (let i = 0; i < count; i++) {
    let best = 0,
      joint = -1
    for (let h = skin.offsets[i]; h < skin.offsets[i + 1]; h++)
      if (skin.weights[h] > best) {
        best = skin.weights[h]
        joint = skin.jointIds[h]
      }
    const name = body.jointNames[joint] ?? ''
    sides[i] = name.endsWith('_l') ? 1 : name.endsWith('_r') ? -1 : 0
  }
  return sides
}

function bond(cut: Sewn, ref: SkinnedFrame, body: NightBody): SkinBond {
  const {positions: p, indices} = cut,
    n = p.length / 3,
    t = body.triangles!
  const tree = bodyColliders(body as Parameters<typeof bodyColliders>[0], ref)[0].tree
  const at = new Uint32Array(3 * n),
    weights = new Float32Array(6 * n),
    hold = new Float32Array(n)
  const others = [new Set<number>(), new Set<number>()]
  for (const [i, side] of skinSides(body, ref, ref.positions.length / 3).entries())
    if (side) others[side > 0 ? 1 : 0].add(i)
  const nodes = Array.from({length: n}, (_, i) => ({p: new Vector3().fromArray(p, 3 * i), normal: new Vector3()}))
  faceNormals(nodes, indices)
  const skin = new Vector3(),
    basis = new Matrix4(),
    offset = new Vector3()
  for (const [i, {p: from, normal}] of nodes.entries()) {
    // Thighs touch and overlap. Take the skin of the leg this cloth faces away from.
    let best = Infinity
    for (const other of others) {
      if (!tree.closest(from.x, from.y, from.z, 0.05, other)) continue
      const facing = normal.x * tree.nx + normal.y * tree.ny + normal.z * tree.nz
      const cost = Math.hypot(tree.dx, tree.dy, tree.dz) + 0.012 * (1 - facing)
      if (cost >= best) continue
      best = cost
      for (let k = 0; k < 3; k++) at[3 * i + k] = t[tree.face + k]
      weights.set([1 - tree.u - tree.v, tree.u, tree.v], 6 * i)
      offset.set(tree.dx, tree.dy, tree.dz)
    }
    if (best === Infinity) continue
    hold[i] = 1 - smooth((offset.length() - 0.005) / 0.009)
    patch(ref.positions, at, weights, i, skin, basis)
    offset.applyMatrix4(basis.transpose()).toArray(weights, 6 * i + 3)
  }
  return {at, weights, hold}
}

const edges = [new Vector3(), new Vector3(), new Vector3()]
function patch(p: ArrayLike<number>, at: Uint32Array, weights: Float32Array, i: number, skin: Vector3, basis: Matrix4) {
  const [x, y, z] = edges
  const [a, b, c] = [3 * at[3 * i], 3 * at[3 * i + 1], 3 * at[3 * i + 2]]
  x.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]).normalize()
  z.set(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2])
  z.crossVectors(x, z).normalize()
  y.crossVectors(z, x)
  basis.makeBasis(x, y, z)
  const [u, v, w] = [weights[6 * i], weights[6 * i + 1], weights[6 * i + 2]]
  skin.set(
    u * p[a] + v * p[b] + w * p[c],
    u * p[a + 1] + v * p[b + 1] + w * p[c + 1],
    u * p[a + 2] + v * p[b + 2] + w * p[c + 2],
  )
}

// The fitting lattice is coarser than the gap between two thighs and mixes them. Cloth this close follows
// its own triangle of the skin; where it spans a hollow the smoother lattice keeps it.
export function skinPose(
  cut: Sewn,
  ref: SkinnedFrame,
  frame: {positions: ArrayLike<number>},
  body: NightBody,
  out: Float32Array,
): void {
  let held = bonds.get(cut.positions)
  if (!held) bonds.set(cut.positions, (held = bond(cut, ref, body)))
  const {at, weights, hold} = held
  const skin = new Vector3(),
    basis = new Matrix4(),
    offset = new Vector3()
  for (let i = 0; i < hold.length; i++) {
    if (!hold[i]) continue
    patch(frame.positions, at, weights, i, skin, basis)
    offset
      .fromArray(weights, 6 * i + 3)
      .applyMatrix4(basis)
      .add(skin)
    for (let k = 0; k < 3; k++) out[3 * i + k] += (offset.getComponent(k) - out[3 * i + k]) * hold[i]
  }
}

/** Adds the sheet to the garment. `chart` places a point on the fabric, in metres. */
export function sewSheet(
  b: Pick<NightBuilder, 'vertex' | 'tri' | 'occlusion'>,
  region: string,
  {nodes, faces}: SkinSheet,
  chart: (p: Vector3) => [number, number],
): void {
  const ids = new Map<number, number>()
  const vertex = (i: number) => {
    let id = ids.get(i)
    if (id === undefined) {
      id = b.vertex(region, nodes[i].p, ...chart(nodes[i].p))
      b.occlusion[id] = 0
      ids.set(i, id)
    }
    return id
  }
  for (let i = 0; i < faces.length; i += 3) b.tri(vertex(faces[i]), vertex(faces[i + 1]), vertex(faces[i + 2]))
}
