// Cloth cut out of the wearer's own surface. A shell takes the part of the skin a garment covers,
// moves it out to a drafted shape and keeps it clear of the body, so one draft fits any figure. In a
// pose it follows the bones with softened weights and is then pushed clear of the skin again.
import {Matrix4, Quaternion, Vector3} from 'three'
import type {NightBody, NightBuilder, NightCut, NightFrame, NightItem} from '../types/night-outerwear.ts'
import type {BindReference} from '../types/patterns.ts'
import {bodyColliders} from './cloth-contact.ts'
import {jacketBuilder} from './jacket-builder.ts'
import {smooth} from './sand-finish.ts'

const {abs, hypot, max, min} = Math

/** A point of the cloth. `skin` is where it was cut from, `out` the direction away from the body there. */
export interface ShellNode {
  p: Vector3
  normal: Vector3
  skin: Vector3
  out: Vector3
  near: number[]
  edge: boolean
  /** The joints it follows and how much, over `majors`. */
  weights: Float32Array
  /** The part of the body it must stay clear of: the arm, the leg or the trunk of one side. */
  limb: Limb
  /** On an edge or a seam line, which later lines must not move. */
  fixed: boolean
}
export type Limb = 'trunk' | 'arm_l' | 'arm_r' | 'leg_l' | 'leg_r'

/** A place on the cloth that trim is sewn to. */
export interface Anchor {
  nodes: readonly [number, number, number]
  weights: readonly [number, number, number]
}
/** A point on the cloth with its outward normal, and where it is held. */
export interface ClothPoint {
  p: Vector3
  normal: Vector3
  anchor: Anchor
}
type Field = (node: ShellNode) => number

// The bones a garment follows. Twist and corrective joints count towards the bone they belong to.
const limbs = ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot']
const majors = [
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'spine_04',
  'spine_05',
  'neck_01',
  ...limbs.flatMap(name => [name + '_l', name + '_r']),
]
function majorOf(name: string): number {
  const exact = majors.indexOf(name)
  if (exact >= 0) return exact
  const side = name.endsWith('_r') ? '_r' : '_l'
  const start = (prefix: string) => name.startsWith(prefix)
  if (start('neck') || start('head')) return majors.indexOf('neck_01')
  if (start('clavicle')) return majors.indexOf('clavicle' + side)
  if (start('upperarm')) return majors.indexOf('upperarm' + side)
  if (start('lowerarm')) return majors.indexOf('lowerarm' + side)
  if (/^(hand|wrist|thumb|index|middle|ring|pinky)/.test(name)) return majors.indexOf('hand' + side)
  if (start('thigh')) return majors.indexOf('thigh' + side)
  if (start('calf')) return majors.indexOf('calf' + side)
  if (/^(foot|ball|ankle|\w*toe)/.test(name)) return majors.indexOf('foot' + side)
  if (start('spine_05')) return majors.indexOf('spine_05')
  if (start('spine_04')) return majors.indexOf('spine_04')
  return start('spine') ? majors.indexOf('spine_03') : 0
}
export const majorIndex = (name: string): number => majors.indexOf(name)

type SkinnedFrame = NightFrame & Partial<Pick<BindReference, 'skin'>>

/** Which limb each skin vertex belongs to, by the bone that moves it most. */
function skinLimbs(body: NightBody, skin: BindReference['skin'], count: number): {limb: Limb[]; weights: Float32Array} {
  const table = body.jointNames.map(majorOf),
    weights = new Float32Array(count * majors.length)
  const limb: Limb[] = []
  for (let i = 0; i < count; i++) {
    const row = weights.subarray(i * majors.length, (i + 1) * majors.length)
    for (let h = skin.offsets[i]; h < skin.offsets[i + 1]; h++) row[table[skin.jointIds[h]]] += skin.weights[h]
    let best = 0
    for (let k = 1; k < row.length; k++) if (row[k] > row[best]) best = k
    const name = majors[best],
      side = name.endsWith('_r') ? 'r' : 'l'
    limb.push(
      /^(upperarm|lowerarm|hand)/.test(name)
        ? `arm_${side}`
        : /^(thigh|calf|foot)/.test(name)
          ? `leg_${side}`
          : 'trunk',
    )
  }
  return {limb, weights}
}
const skins = new WeakMap<object, ReturnType<typeof skinLimbs>>()
function limbsOf(body: NightBody, frame: SkinnedFrame) {
  const skin = frame.skin
  if (!skin) return null
  let found = skins.get(skin.weights as object)
  if (!found) skins.set(skin.weights as object, (found = skinLimbs(body, skin, frame.positions.length / 3)))
  return found
}

// Cloth on a limb ignores the trunk beside it and the other limbs, and the trunk ignores the arms. Where a
// limb leaves the trunk both count.
const blind: Record<Limb, readonly Limb[]> = {
  trunk: ['arm_l', 'arm_r'],
  arm_l: ['arm_r', 'leg_l', 'leg_r'],
  arm_r: ['arm_l', 'leg_l', 'leg_r'],
  leg_l: ['leg_r', 'arm_l', 'arm_r'],
  leg_r: ['leg_l', 'arm_l', 'arm_r'],
}

export interface Shell {
  nodes: ShellNode[]
  faces: number[]
  /** Which side of each `split` line a face lies on, one bit per line in the order they were made. */
  sides: number[]
  /** Adds a seam line where the field is zero, and marks the faces beyond it. Returns its bit. */
  split(field: Field): number
  /** Adds a free grid of cloth, such as a skirt. Rows run down from `sample(…, 0)`; a closed one wraps. */
  weave(cols: number, rows: number, sample: (u: number, v: number) => WovenPoint, closed?: boolean): number[][]
  relax(
    passes: number,
    options?: {hold?: number; gap?: (node: ShellNode) => number; only?: (node: ShellNode) => boolean},
  ): void
  /** Raises the cloth along its normals, mm. */
  fold(height: Field): void
  normals(): void
  /** Open edges as loops of node indices. */
  loops(): number[][]
  sew(b: NightBuilder, panel: (face: number, centre: Vector3) => Panel): void
  trim: Trimmer
}
export interface WovenPoint {
  p: Vector3
  out: Vector3
  weights: Partial<Record<string, number>>
  /** Cloth it is sewn to, whose movement it shares by this much. */
  joined?: {weights: Float32Array; share: number}
  limb: Limb
}
export interface Panel {
  region: string
  /** Panels with different keys do not share vertices, so each has its own grain. */
  key: string
  /** Where a point lies on the fabric, metres. */
  chart(node: ShellNode): [number, number]
}

interface Sewn {
  nodes: ShellNode[]
  faces: number[]
  /** The node of each vertex, or -1 for trim. */
  source: Int32Array
  trim: {id: number; anchor: Anchor}[]
}

export function shell(body: NightBody, frame: SkinnedFrame, keep: (p: Vector3) => number, refine = 1): Shell {
  const p = frame.positions,
    t = body.triangles
  if (!t) throw Error('A body mesh is required to cut cloth from it.')
  const limbs = limbsOf(body, frame),
    size = majors.length
  let nodes: ShellNode[] = [],
    faces: number[] = [],
    sides: number[] = []
  const ids = new Map<number, number>(),
    inside = new Float32Array(p.length / 3)
  const point = new Vector3()
  for (let i = 0; i < inside.length; i++) inside[i] = keep(point.fromArray(p, 3 * i))
  const add = (at: Vector3, weights: Float32Array, limb: Limb): number => {
    nodes.push({
      p: at,
      normal: new Vector3(),
      skin: at.clone(),
      out: new Vector3(),
      near: [],
      edge: false,
      weights,
      limb,
      fixed: false,
    })
    return nodes.length - 1
  }
  const between = (a: number, b: number, f: number): number => {
    const x = nodes[a],
      y = nodes[b],
      weights = x.weights.map((w, k) => w + (y.weights[k] - w) * f)
    const id = add(x.p.clone().lerp(y.p, f), weights, f < 0.5 ? x.limb : y.limb)
    nodes[id].skin.copy(x.skin).lerp(y.skin, f)
    return id
  }
  const corner = (i: number) => {
    let id = ids.get(i)
    if (id === undefined) {
      const weights = limbs ? limbs.weights.slice(i * size, (i + 1) * size) : new Float32Array(size)
      ids.set(i, (id = add(new Vector3().fromArray(p, 3 * i), weights, limbs?.limb[i] ?? 'trunk')))
    }
    return id
  }
  for (let i = 0; i < t.length; i += 3)
    if (inside[t[i]] > -0.03 || inside[t[i + 1]] > -0.03 || inside[t[i + 2]] > -0.03)
      faces.push(corner(t[i]), corner(t[i + 1]), corner(t[i + 2]))
  sides = new Array(faces.length / 3).fill(0)
  // Each pass cuts every triangle into four, and rounds the skin's flat facets off a little.
  for (let pass = 0; pass < refine; pass++) {
    const middle = new Map<string, number>(),
      next: number[] = []
    const mid = (a: number, b: number) => {
      const key = min(a, b) + ',' + max(a, b)
      let id = middle.get(key)
      if (id === undefined) middle.set(key, (id = between(a, b, 0.5)))
      return id
    }
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]],
        x = mid(a, b),
        y = mid(b, c),
        z = mid(c, a)
      next.push(a, x, z, x, b, y, z, y, c, x, y, z)
    }
    faces = next
    sides = new Array(faces.length / 3).fill(0)
  }

  // A line drawn across the mesh: points close to it move onto it, other edges are cut there.
  function divide(value: (node: ShellNode) => number): Float32Array {
    let f = Float32Array.from(nodes, value)
    const nearest = new Map<number, {to: number; f: number}>()
    for (let i = 0; i < faces.length; i++) {
      const a = faces[i],
        b = faces[i - (i % 3) + ((i + 1) % 3)]
      if (f[a] > 0 === f[b] > 0) continue
      const s = f[a] / (f[a] - f[b])
      if (s < 0.22 && !nodes[a].fixed && !((nearest.get(a)?.f ?? Infinity) < s)) nearest.set(a, {to: b, f: s})
      if (s > 0.78 && !nodes[b].fixed && !((nearest.get(b)?.f ?? Infinity) < 1 - s)) nearest.set(b, {to: a, f: 1 - s})
    }
    const from = nodes.map(n => ({p: n.p.clone(), skin: n.skin.clone()}))
    for (const [i, {to, f: s}] of nearest) {
      nodes[i].p.lerpVectors(from[i].p, from[to].p, s)
      nodes[i].skin.lerpVectors(from[i].skin, from[to].skin, s)
      nodes[i].fixed = true
      f[i] = 0
    }
    const cuts = new Map<string, number>(),
      values = Array.from(f)
    const cross = (a: number, b: number) => {
      const key = min(a, b) + ',' + max(a, b)
      let id = cuts.get(key)
      if (id === undefined) {
        cuts.set(key, (id = between(a, b, values[a] / (values[a] - values[b]))))
        nodes[id].fixed = true
        values.push(0)
      }
      return id
    }
    const next: number[] = [],
      marks: number[] = []
    for (let i = 0; i < faces.length; i += 3) {
      const ring = [faces[i], faces[i + 1], faces[i + 2]],
        mark = sides[i / 3]
      for (const sign of [1, -1]) {
        const poly: number[] = []
        for (let k = 0; k < 3; k++) {
          const a = ring[k],
            b = ring[(k + 1) % 3],
            va = values[a] * sign,
            vb = values[b] * sign
          if (va >= 0) poly.push(a)
          if (va * vb < 0) poly.push(cross(a, b))
        }
        if (poly.length < 3 || !poly.some(k => values[k] * sign > 0)) {
          // A face lying on the line belongs to neither side: keep it once.
          if (sign > 0 && ring.every(k => values[k] === 0)) {
            next.push(...ring)
            marks.push(mark)
          }
          continue
        }
        for (let k = 2; k < poly.length; k++) {
          next.push(poly[0], poly[k - 1], poly[k])
          marks.push(mark | (sign > 0 ? 1 << 30 : 0))
        }
      }
    }
    faces = next
    sides = marks
    f = Float32Array.from(values)
    return f
  }
  divide(node => keep(node.p))
  // Of what lies inside the outline only the largest piece is the garment.
  {
    const kept: number[] = []
    for (let i = 0; i < faces.length; i += 3)
      if (sides[i / 3] & (1 << 30)) kept.push(faces[i], faces[i + 1], faces[i + 2])
    faces = largest(kept, nodes.length)
    compact()
    sides = new Array(faces.length / 3).fill(0)
  }
  function compact() {
    const map = new Map<number, number>(),
      left: ShellNode[] = []
    faces = faces.map(i => {
      let id = map.get(i)
      if (id === undefined) {
        map.set(i, (id = left.length))
        left.push(nodes[i])
      }
      return id
    })
    nodes = left
  }
  let stale = true
  function connect() {
    if (!stale) return
    stale = false
    const next = open(faces),
      sets = nodes.map(() => new Set<number>())
    for (let i = 0; i < faces.length; i++) {
      const a = faces[i],
        b = faces[i - (i % 3) + ((i + 1) % 3)]
      sets[a].add(b)
      sets[b].add(a)
    }
    for (const [i, node] of nodes.entries()) {
      node.near = [...sets[i]]
      node.edge = false
    }
    const before = new Map([...next].map(([a, b]) => [b, a]))
    for (const [a, b] of next) {
      nodes[a].edge = true
      // An edge only relaxes along itself, or the sheet would shrink away from its outline.
      nodes[a].near = [before.get(a) ?? b, b]
    }
  }
  function normals() {
    faceNormals(nodes, faces)
  }
  normals()
  for (const node of nodes) node.out.copy(node.normal)

  let lines = 0
  const tree = bodyColliders(body as Parameters<typeof bodyColliders>[0], frame)[0].tree
  const ignored = limbs ? blinders(limbs.limb) : null
  const api: Shell = {
    get nodes() {
      return nodes
    },
    get faces() {
      return faces
    },
    get sides() {
      return sides
    },
    split(field) {
      divide(field)
      const bit = 1 << lines++
      sides = sides.map(mark => (mark & (1 << 30) ? (mark & ~(1 << 30)) | bit : mark))
      stale = true
      normals()
      for (const node of nodes) if (!node.out.lengthSq()) node.out.copy(node.normal)
      return bit
    },
    weave(cols, rows, sample, closed = true) {
      const grid: number[][] = [],
        around = closed ? cols : cols + 1
      for (let j = 0; j <= rows; j++) {
        const row: number[] = []
        for (let i = 0; i < around; i++) {
          const {p: at, out, weights, limb, joined} = sample(i / cols, j / rows),
            w = new Float32Array(size)
          for (const [name, value] of Object.entries(weights)) w[majors.indexOf(name)] = value ?? 0
          if (joined) for (let k = 0; k < size; k++) w[k] += (joined.weights[k] - w[k]) * joined.share
          const id = add(at, w, limb)
          nodes[id].out.copy(out)
          row.push(id)
        }
        if (closed) row.push(row[0])
        grid.push(row)
        if (j)
          for (let i = 0; i < cols; i++) {
            const above = grid[j - 1]
            faces.push(above[i], row[i], row[i + 1], above[i], row[i + 1], above[i + 1])
            sides.push(0, 0)
          }
      }
      stale = true
      normals()
      return grid
    },
    relax(passes, {hold = 0.4, gap, only} = {}) {
      connect()
      const moved = nodes.map(() => new Vector3())
      for (let pass = 0; pass < passes; pass++) {
        for (const [i, node] of nodes.entries()) {
          if (!node.near.length || (only && !only(node))) {
            moved[i].copy(node.p)
            continue
          }
          const to = moved[i].set(0, 0, 0)
          for (const j of node.near) to.add(nodes[j].p)
          to.divideScalar(node.near.length).lerp(node.p, node.edge ? max(hold, 0.6) : hold)
        }
        for (const [i, node] of nodes.entries()) node.p.copy(moved[i])
        if (gap && (pass % 4 === 3 || pass === passes - 1))
          for (const node of nodes) {
            if (only && !only(node)) continue
            const {p: q} = node
            if (!tree.closest(q.x, q.y, q.z, 0.05, ignored?.[node.limb] ?? null)) continue
            const short = gap(node) - (tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz)
            if (short > 0) q.set(q.x + tree.nx * short, q.y + tree.ny * short, q.z + tree.nz * short)
          }
      }
      normals()
    },
    fold(height) {
      const lift = nodes.map(height)
      for (const [i, node] of nodes.entries()) node.p.addScaledVector(node.normal, 0.001 * lift[i])
      normals()
    },
    normals,
    loops: () => loops(open(faces)),
    sew(b, panel) {
      const made = new Map<string, number>(),
        shade = (connect(), hollows(nodes))
      const centre = new Vector3()
      for (let f = 0; f < faces.length; f += 3) {
        const ring = [faces[f], faces[f + 1], faces[f + 2]]
        centre.set(0, 0, 0)
        for (const i of ring) centre.addScaledVector(nodes[i].skin, 1 / 3)
        const {region, key, chart} = panel(f / 3, centre)
        const [x, y, z] = ring.map(i => {
          const name = key + '/' + region + '/' + i
          let id = made.get(name)
          if (id === undefined) {
            made.set(name, (id = b.vertex(region, nodes[i].p, ...chart(nodes[i]))))
            b.occlusion[id] = shade[i]
            record.source.push([id, i])
          }
          return id
        })
        b.tri(x, y, z)
      }
    },
    trim: undefined as unknown as Trimmer,
  }
  const record: {source: [number, number][]; trim: Sewn['trim']} = {source: [], trim: []}
  api.trim = trimmer(api, record.trim)
  records.set(api, () => {
    connect()
    const count = max(-1, ...record.source.slice(-1).map(([id]) => id), ...record.trim.slice(-1).map(({id}) => id)) + 1
    const source = new Int32Array(max(count, record.source.length + record.trim.length)).fill(-1)
    for (const [id, i] of record.source) source[id] = i
    return {nodes, faces, source, trim: record.trim}
  })
  return api
}
const records = new WeakMap<Shell, () => Sewn>()

/** The limb of each skin vertex, or null when the frame has no skin weights. */
export const skinLimb = (body: NightBody, frame: SkinnedFrame): readonly Limb[] | null =>
  limbsOf(body, frame)?.limb ?? null

/** Takes a corner of each limb the cloth of another must not feel. */
function blinders(limb: Limb[]): Record<Limb, Set<number>> {
  const sets = Object.fromEntries(Object.keys(blind).map(name => [name, new Set<number>()])) as Record<
    Limb,
    Set<number>
  >
  for (const [i, own] of limb.entries())
    for (const [name, others] of Object.entries(blind)) if (others.includes(own)) sets[name as Limb].add(i)
  return sets
}

function largest(faces: number[], count: number): number[] {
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
/** The edges with a face on one side only, from node to node. */
function open(faces: number[]): Map<number, number> {
  const end = (i: number) => faces[i - (i % 3) + ((i + 1) % 3)]
  let count = 0
  for (let i = 0; i < faces.length; i++) if (faces[i] >= count) count = faces[i] + 1
  // The edges that start at each node, as a list through `more`.
  const first = new Int32Array(count).fill(-1),
    more = new Int32Array(faces.length)
  for (let i = 0; i < faces.length; i++) {
    more[i] = first[faces[i]]
    first[faces[i]] = i
  }
  const next = new Map<number, number>()
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i],
      b = end(i)
    let k = first[b]
    while (k >= 0 && end(k) !== a) k = more[k]
    if (k < 0) next.set(a, b)
  }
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
const edgeA = new Vector3(),
  edgeB = new Vector3()
function faceNormals(nodes: {p: Vector3; normal: Vector3}[], faces: ArrayLike<number>) {
  for (const {normal} of nodes) normal.set(0, 0, 0)
  for (let i = 0; i < faces.length; i += 3) {
    const u = nodes[faces[i]],
      v = nodes[faces[i + 1]],
      w = nodes[faces[i + 2]]
    edgeA.subVectors(v.p, u.p).cross(edgeB.subVectors(w.p, u.p))
    u.normal.add(edgeA)
    v.normal.add(edgeA)
    w.normal.add(edgeA)
  }
  for (const {normal} of nodes) normal.normalize()
}
// How far each point lies below its surroundings, as lost light.
function hollows(nodes: ShellNode[]): Float32Array {
  let at = nodes.map(({p}) => p.clone())
  for (let pass = 0; pass < 5; pass++)
    at = at.map((own, i) => {
      const {near, edge} = nodes[i]
      if (edge || !near.length) return own
      const sum = new Vector3()
      for (const j of near) sum.add(at[j])
      return sum.divideScalar(near.length)
    })
  return Float32Array.from(nodes, ({p, normal}, i) => max(0, min(0.6, (at[i].sub(p).dot(normal) - 0.0006) * 210)))
}

// ---------------------------------------------------------------------------------------------
// Trim: thread, bands, pockets and buttons sewn onto the finished cloth.

export interface Trimmer {
  /** The outermost cloth met by a ray that starts at `from`, inside the garment, and runs along `along`. */
  cast(from: Vector3, along: Vector3, only?: (node: ShellNode) => boolean): ClothPoint | null
  /** The point at the edge or face nearest to a node. */
  at(node: number): ClothPoint
  /** A sheet of trim: `place` gives a point of the cloth and how far off it lies, mm. */
  patch(b: NightBuilder, region: string, cols: number, rows: number, place: PlaceTrim, flip?: boolean): number[][]
  /** Cloth or thread along a path, `profile` across it: offset and height in mm, and shade. */
  ribbon(
    b: NightBuilder,
    region: string,
    line: ClothPoint[],
    profile: readonly (readonly [number, number, number?])[],
    chart?: (at: ClothPoint, offset: number) => [number, number],
  ): void
  /** Single stitches along a path. */
  stitch(
    b: NightBuilder,
    region: string,
    line: ClothPoint[],
    options?: {length?: number; gap?: number; width?: number; lift?: number},
  ): void
  /** The cloth turned under along an open edge. */
  turn(b: NightBuilder, region: string, loop: number[], thickness?: number, depth?: number): void
  /** A round button; every point of it is held by its centre. */
  button(
    b: NightBuilder,
    region: string,
    at: ClothPoint,
    radius: number,
    options?: {thread?: string; lift?: number; dome?: boolean},
  ): void
}
export type PlaceTrim = (
  u: number,
  v: number,
  i: number,
  j: number,
) => {at: ClothPoint; lift: number; shade?: number; aside?: Vector3; uv?: [number, number]}

function trimmer(sheet: Shell, trim: Sewn['trim']): Trimmer {
  // Faces by height and, for sleeves, by distance from the middle, with a corner and two edges of each.
  type Bins = Record<'x' | 'y', Map<number, number[]>>
  let bins: Bins | null = null,
    count = 0,
    shape = new Float64Array(0)
  const step = 0.012
  const index = (): Bins => {
    const {nodes, faces} = sheet
    if (bins && count === faces.length) return bins
    count = faces.length
    bins = {x: new Map(), y: new Map()}
    shape = new Float64Array(count * 3)
    for (let f = 0; f < count; f += 3) {
      const [a, c, d] = [nodes[faces[f]].p, nodes[faces[f + 1]].p, nodes[faces[f + 2]].p]
      shape.set([a.x, a.y, a.z, c.x - a.x, c.y - a.y, c.z - a.z, d.x - a.x, d.y - a.y, d.z - a.z], 3 * f)
      for (const axis of ['x', 'y'] as const) {
        const low = Math.floor(min(a[axis], c[axis], d[axis]) / step),
          high = Math.floor(max(a[axis], c[axis], d[axis]) / step)
        for (let k = low; k <= high; k++) {
          const list = bins[axis].get(k)
          if (list) list.push(f)
          else bins[axis].set(k, [f])
        }
      }
    }
    return bins
  }
  const held = {count: 0, first: new Map<number, number>()}
  const pointAt = (nodes: Anchor['nodes'], weights: Anchor['weights']): ClothPoint => {
    const p = new Vector3(),
      normal = new Vector3()
    for (let k = 0; k < 3; k++) {
      p.addScaledVector(sheet.nodes[nodes[k]].p, weights[k])
      normal.addScaledVector(sheet.nodes[nodes[k]].normal, weights[k])
    }
    return {p, normal: normal.normalize(), anchor: {nodes, weights}}
  }
  const vertex = (b: NightBuilder, region: string, p: Vector3, anchor: Anchor, u: number, v: number, shade: number) => {
    const id = b.vertex(region, p, u, v)
    b.occlusion[id] = shade
    trim.push({id, anchor})
    return id
  }
  const across = (line: ClothPoint[]) =>
    line.map(({normal}, i) =>
      new Vector3()
        .subVectors((line[i + 1] ?? line[i]).p, (line[i - 1] ?? line[i]).p)
        .cross(normal)
        .normalize(),
    )
  const api: Trimmer = {
    cast({x: ox, y: oy, z: oz}, {x, y, z}, only) {
      const found = index(),
        list = abs(y) < 1e-6 ? found.y.get(Math.floor(oy / step)) : found.x.get(Math.floor(ox / step))
      if (!list) return null
      let far = -1,
        face = -1,
        across = 0,
        down = 0
      for (const f of list) {
        const k = 3 * f
        const e1x = shape[k + 3],
          e1y = shape[k + 4],
          e1z = shape[k + 5],
          e2x = shape[k + 6],
          e2y = shape[k + 7],
          e2z = shape[k + 8]
        const hx = y * e2z - z * e2y,
          hy = z * e2x - x * e2z,
          hz = x * e2y - y * e2x,
          det = e1x * hx + e1y * hy + e1z * hz
        if (abs(det) < 1e-14) continue
        const sx = ox - shape[k],
          sy = oy - shape[k + 1],
          sz = oz - shape[k + 2],
          u = (sx * hx + sy * hy + sz * hz) / det
        if (u < -1e-4 || u > 1.0001) continue
        const qx = sy * e1z - sz * e1y,
          qy = sz * e1x - sx * e1z,
          qz = sx * e1y - sy * e1x,
          v = (x * qx + y * qy + z * qz) / det
        if (v < -1e-4 || u + v > 1.0001) continue
        const r = (e2x * qx + e2y * qy + e2z * qz) / det
        if (r <= far || (only && !only(sheet.nodes[sheet.faces[f]]))) continue
        far = r
        face = f
        across = u
        down = v
      }
      if (face < 0) return null
      const {faces} = sheet
      return pointAt([faces[face], faces[face + 1], faces[face + 2]], [1 - across - down, across, down])
    },
    at(node) {
      if (held.count !== sheet.faces.length) {
        held.count = sheet.faces.length
        held.first.clear()
        for (const [f, i] of sheet.faces.entries()) if (!held.first.has(i)) held.first.set(i, f)
      }
      const f = held.first.get(node)!,
        start = f - (f % 3),
        k = f % 3
      const ring = [0, 1, 2].map(i => sheet.faces[start + ((k + i) % 3)]) as [number, number, number]
      return pointAt(ring, [1, 0, 0])
    },
    patch(b, region, cols, rows, place, flip = false) {
      const grid: number[][] = [],
        points: Vector3[][] = [],
        lengths: number[][] = []
      for (let j = 0; j <= rows; j++) {
        const row: number[] = [],
          line: Vector3[] = [],
          heights: number[] = []
        let u = 0
        for (let i = 0; i <= cols; i++) {
          const {at, lift, shade = 0, aside, uv} = place(i / cols, j / rows, i, j)
          const p = at.p.clone().addScaledVector(at.normal, lift * 0.001)
          if (aside) p.add(aside)
          if (i) u += p.distanceTo(line[i - 1])
          const v = j ? lengths[j - 1][i] + p.distanceTo(points[j - 1][i]) : 0
          line.push(p)
          heights.push(v)
          row.push(vertex(b, region, p, at.anchor, uv?.[0] ?? u, uv?.[1] ?? v, shade))
          if (i && j) {
            const [a, c, d] = [grid[j - 1][i - 1], grid[j - 1][i], row[i - 1]]
            if (flip) b.quad(a, c, row[i], d)
            else b.quad(a, d, row[i], c)
          }
        }
        grid.push(row)
        points.push(line)
        lengths.push(heights)
      }
      return grid
    },
    ribbon(b, region, line, profile, chart) {
      const aside = across(line),
        along = [0]
      for (let i = 1; i < line.length; i++) along.push(along[i - 1] + line[i].p.distanceTo(line[i - 1].p))
      api.patch(
        b,
        region,
        profile.length - 1,
        line.length - 1,
        (_, v, i, j) => ({
          at: line[j],
          lift: profile[i][1],
          shade: profile[i][2] ?? 0,
          aside: aside[j].clone().multiplyScalar(profile[i][0] * 0.001),
          uv: chart?.(line[j], profile[i][0]) ?? [profile[i][0] * 0.001, along[j]],
        }),
        true,
      )
    },
    stitch(b, region, line, {length = 3.4, gap = 1.1, width = 0.9, lift = 0.35} = {}) {
      const at = [0]
      for (let i = 1; i < line.length; i++) at.push(at[i - 1] + line[i].p.distanceTo(line[i - 1].p) * 1000)
      const aside = across(line),
        total = at[at.length - 1]
      let k = 0
      const read = (d: number) => {
        while (k < line.length - 2 && at[k + 1] < d) k++
        while (k > 0 && at[k] > d) k--
        const f = max(0, min(1, (d - at[k]) / max(1e-6, at[k + 1] - at[k])))
        const near = f < 0.5 ? line[k] : line[k + 1]
        return {p: line[k].p.clone().lerp(line[k + 1].p, f), normal: near.normal, side: aside[k], anchor: near.anchor}
      }
      for (let d = gap; d + length <= total; d += length + gap) {
        const ends = [read(d), read(d + length)]
        const rows = ends.map(({p, normal, side, anchor}, j) =>
          [-1, 0, 1].map(x =>
            vertex(
              b,
              region,
              p
                .clone()
                .addScaledVector(side, x * width * 0.0005)
                .addScaledVector(normal, (x ? lift * 0.3 : lift) * 0.001),
              anchor,
              x * width * 0.0005,
              (d + j * length) * 0.001,
              x ? 0.25 : 0,
            ),
          ),
        )
        for (let i = 0; i < 2; i++) b.quad(rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i])
      }
    },
    turn(b, region, loop, thickness = 1.2, depth = 12) {
      const line = [...loop, loop[0]].map(i => api.at(i))
      const inward = line.map(({p, anchor}) => {
        // Into the cloth, from the edge towards the far corners of its face.
        const [, c, d] = anchor.nodes.map(i => sheet.nodes[i].p)
        return new Vector3().addVectors(c, d).multiplyScalar(0.5).sub(p)
      })
      const last = line.length - 1
      const sides = line.map(({normal}, i) => {
        const along = new Vector3().subVectors(line[i === last ? 1 : i + 1].p, line[i ? i - 1 : last - 1].p)
        const side = new Vector3().crossVectors(normal, along).normalize()
        return side.dot(inward[i]) < 0 ? side.negate() : side
      })
      const profile = [
        [0, 0, 0.02],
        [-0.45, -thickness * 0.3, 0.12],
        [-0.3, -thickness * 0.85, 0.3],
        [0.6, -thickness, 0.5],
        [depth, -thickness, 0.65],
      ]
      const place: PlaceTrim = (_, v, i, j) => ({
        at: line[i],
        lift: profile[j][1],
        shade: profile[j][2],
        aside: sides[i].clone().multiplyScalar(profile[j][0] * 0.001),
      })
      // Whichever way the loop runs, the outside of the turn faces out.
      const facing = new Vector3().subVectors(line[1].p, line[0].p).cross(sides[0]).dot(line[0].normal)
      api.patch(b, region, last, profile.length - 1, place, facing > 0)
    },
    button(b, region, at, radius, {thread, lift = 0, dome = false} = {}) {
      const right = new Vector3(0, 1, 0).cross(at.normal).normalize(),
        up = at.normal.clone().cross(right)
      const on = (x: number, y: number) =>
        right
          .clone()
          .multiplyScalar(x * 0.001)
          .addScaledVector(up, y * 0.001)
      const shape = dome
        ? [
            [1, 0, 0.5],
            [1, 0.9, 0.1],
            [0.86, 1.7, 0],
            [0.6, 2.3, 0],
            [0.3, 2.5, 0],
            [0.01, 2.6, 0],
          ]
        : [
            [0.92, 0, 0.6],
            [1, 0.7, 0.2],
            [0.98, 1.6, 0],
            [0.86, 1.95, 0],
            [0.74, 1.8, 0.05],
            [0.62, 1.35, 0.25],
            [0.3, 1.3, 0.1],
            [0.01, 1.3, 0.1],
          ]
      api.patch(
        b,
        region,
        18,
        shape.length - 1,
        (u, _v, _i, j) => {
          const [r, height, shade] = shape[j],
            a = 2 * Math.PI * u
          return {at, lift: height + lift, shade, aside: on(r * radius * Math.cos(a), r * radius * Math.sin(a))}
        },
        true,
      )
      if (!thread) return
      for (const x of [-0.2, 0.2])
        api.patch(b, thread, 2, 1, (u, v) => ({
          at,
          lift: 1.6 + lift,
          aside: on((x + (u - 0.5) * 0.16) * radius, (v - 0.5) * 0.62 * radius),
        }))
    },
  }
  return api
}

// ---------------------------------------------------------------------------------------------
// Posing

interface Held {
  sewn: Sewn
  joints: Uint8Array
  weights: Float32Array
  rest: Float32Array
  /** Near a shoulder: how far each node lies from the skin in the fitting pose. */
  shoulder?: Map<number, {space: number; share: number}>
}
const held = new WeakMap<ArrayLike<number>, Map<string, Held>>()
const keyOf = (item: NightItem) => item.type + JSON.stringify(Object.values(item.regions).map(({fit}) => fit))
const spread = 4

/** Call at the end of a cut: keeps what the pose needs to know about each vertex. */
export function finishShell(sheet: Shell, frame: NightFrame, item: NightItem): void {
  const sewn = records.get(sheet)!()
  const {nodes} = sewn
  // Weights that change over a hand's width, not over a skin crease.
  const used = majors.map((_, k) => k).filter(k => nodes.some(({weights: w}) => w[k] > 0.004)),
    width = used.length
  let rows = new Float32Array(nodes.length * width),
    next = new Float32Array(rows.length)
  for (const [i, {weights: w}] of nodes.entries()) for (let k = 0; k < width; k++) rows[i * width + k] = w[used[k]]
  for (let pass = 0; pass < 14; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      const {near} = nodes[i],
        n = near.length
      for (let k = 0; k < width; k++) {
        let sum = 0
        for (let j = 0; j < n; j++) sum += rows[near[j] * width + k]
        const own = rows[i * width + k]
        next[i * width + k] = n ? 0.3 * own + (0.7 * sum) / n : own
      }
    }
    ;[rows, next] = [next, rows]
  }
  const joints = new Uint8Array(nodes.length * spread),
    weights = new Float32Array(nodes.length * spread),
    rest = new Float32Array(nodes.length * 3)
  for (let i = 0; i < nodes.length; i++) {
    let total = 0
    for (let slot = 0; slot < spread; slot++) {
      let best = -1
      for (let k = 0; k < width; k++)
        if (rows[i * width + k] > 0 && (best < 0 || rows[i * width + k] > rows[i * width + best])) best = k
      if (best < 0) break
      joints[i * spread + slot] = used[best]
      total += weights[i * spread + slot] = rows[i * width + best]
      rows[i * width + best] = 0
    }
    if (total) for (let slot = 0; slot < spread; slot++) weights[i * spread + slot] /= total
    nodes[i].p.toArray(rest, 3 * i)
  }
  let list = held.get(frame.positions)
  if (!list) held.set(frame.positions, (list = new Map()))
  if (list.size > 6) list.delete(list.keys().next().value!)
  list.set(keyOf(item), {sewn, joints, weights, rest})
}

type Cut = (b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem) => void

/** Shells keep clear of the skin by themselves, so the general projection must leave them alone. */
export const shellClearance = -1

/** The `pose` of a design made of one shell. `gap` is what it keeps between itself and the skin, metres. */
export function shellPose(cut: Cut, gap = 0.0025) {
  return (
    made: NightCut,
    ref: SkinnedFrame,
    frame: NightFrame,
    body: NightBody,
    out: Float32Array,
    item?: NightItem,
  ): void => {
    if (!item) return
    const key = keyOf(item)
    let data = held.get(ref.positions)?.get(key)
    if (!data) {
      const b = jacketBuilder(ref as Parameters<typeof jacketBuilder>[0]) as NightBuilder
      b.occlusion = []
      cut(b, body, ref, item)
      data = held.get(ref.positions)?.get(key)
      if (!data) return
    }
    const {sewn, joints, weights, rest} = data,
      {nodes, faces, source, trim} = sewn
    const turned = majors.map(name => {
      const j = body.jointNames.indexOf(name),
        matrix = new Matrix4()
      if (j < 0) return matrix
      const q = new Quaternion()
        .fromArray(frame.rotations, 4 * j)
        .multiply(new Quaternion().fromArray(ref.rotations, 4 * j).invert())
      const from = new Vector3().fromArray(ref.joints, 3 * j),
        to = new Vector3().fromArray(frame.joints, 3 * j)
      return matrix.makeRotationFromQuaternion(q).setPosition(to.sub(from.applyQuaternion(q)))
    })
    const n = nodes.length,
      p = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [rest[3 * i], rest[3 * i + 1], rest[3 * i + 2]]
      for (let k = 0; k < spread; k++) {
        const w = weights[i * spread + k]
        if (!w) continue
        const e = turned[joints[i * spread + k]].elements
        p[3 * i] += w * (e[0] * x + e[4] * y + e[8] * z + e[12])
        p[3 * i + 1] += w * (e[1] * x + e[5] * y + e[9] * z + e[13])
        p[3 * i + 2] += w * (e[2] * x + e[6] * y + e[10] * z + e[14])
      }
    }
    settleShoulders(p, data, body, frame, ref)
    clear(p, nodes, body, frame, ref, gap)
    const posed = nodes.map((_, i) => ({p: new Vector3().fromArray(p, 3 * i), normal: new Vector3()}))
    faceNormals(posed, faces)
    for (let id = 0; id < source.length; id++) if (source[id] >= 0) posed[source[id]].p.toArray(out, 3 * id)
    const from = new Matrix4(),
      to = new Matrix4(),
      offset = new Vector3(),
      base = new Vector3()
    for (const {id, anchor} of trim) {
      frameOf(nodes, anchor, base, from)
      offset
        .fromArray(made.positions, 3 * id)
        .sub(base)
        .applyMatrix4(from.transpose())
      frameOf(posed, anchor, base, to)
      offset
        .applyMatrix4(to)
        .add(base)
        .toArray(out, 3 * id)
    }
  }
}
const along = new Vector3(),
  side = new Vector3(),
  up = new Vector3()
function frameOf(nodes: {p: Vector3; normal: Vector3}[], {nodes: ring, weights}: Anchor, at: Vector3, basis: Matrix4) {
  at.set(0, 0, 0)
  up.set(0, 0, 0)
  for (let k = 0; k < 3; k++) {
    at.addScaledVector(nodes[ring[k]].p, weights[k])
    up.addScaledVector(nodes[ring[k]].normal, weights[k])
  }
  up.normalize()
  along.subVectors(nodes[ring[1]].p, nodes[ring[0]].p)
  along.addScaledVector(up, -along.dot(up)).normalize()
  side.crossVectors(up, along)
  basis.makeBasis(along, side, up)
}

// A lowered arm lifts the cloth off the shoulder. Draw it back to where it lay in the fitting pose.
const armJoints = ['upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r'].map(name =>
  majors.indexOf(name),
)
function settleShoulders(p: Float32Array, data: Held, body: NightBody, frame: NightFrame, ref: SkinnedFrame) {
  const {
    sewn: {nodes},
    joints,
    weights,
    rest,
  } = data
  const limbs = limbsOf(body, ref)
  if (!limbs) return
  const ignored = blinders(limbs.limb),
    size = {triangles: body.triangles} as Parameters<typeof bodyColliders>[0]
  if (!data.shoulder) {
    data.shoulder = new Map()
    const tree = bodyColliders(size, ref)[0].tree
    for (let i = 0; i < nodes.length; i++) {
      let arm = 0
      for (let k = 0; k < spread; k++) if (armJoints.includes(joints[i * spread + k])) arm += weights[i * spread + k]
      const share = smooth(arm / 0.12) * smooth((1.02 - arm) / 0.1)
      if (share < 0.02 || !tree.closest(rest[3 * i], rest[3 * i + 1], rest[3 * i + 2], 0.06, ignored[nodes[i].limb]))
        continue
      data.shoulder.set(i, {space: tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz, share})
    }
  }
  if (!data.shoulder.size) return
  const tree = bodyColliders(size, frame)[0].tree
  let move = new Map<number, Vector3>()
  for (const [i, {space, share}] of data.shoulder) {
    const at = new Vector3()
    move.set(i, at)
    if (!tree.closest(p[3 * i], p[3 * i + 1], p[3 * i + 2], 0.06, ignored[nodes[i].limb])) continue
    const over = tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz - space - 0.001
    if (over > 0) at.set(tree.nx, tree.ny, tree.nz).multiplyScalar(-min(over, 0.03) * share)
  }
  for (let pass = 0; pass < 12; pass++) {
    const next = new Map<number, Vector3>()
    for (const [i, own] of move) {
      const sum = new Vector3(),
        {near} = nodes[i]
      for (const j of near) {
        const other = move.get(j)
        if (other) sum.add(other)
      }
      next.set(i, near.length ? sum.multiplyScalar(0.6 / near.length).addScaledVector(own, 0.4) : own)
    }
    move = next
  }
  for (const [i, {x, y, z}] of move) {
    p[3 * i] += x
    p[3 * i + 1] += y
    p[3 * i + 2] += z
  }
  // Cloth bunches where the arm folds against the body: even that out.
  const next = new Map<number, Vector3>()
  for (let pass = 0; pass < 16; pass++) {
    for (const [i, {share}] of data.shoulder) {
      const {near} = nodes[i],
        sum = new Vector3()
      for (const j of near) sum.set(sum.x + p[3 * j], sum.y + p[3 * j + 1], sum.z + p[3 * j + 2])
      if (near.length) next.set(i, sum.divideScalar(near.length).multiplyScalar(0.5 * share))
    }
    for (const [i, to] of next) {
      const keep = 1 - 0.5 * (data.shoulder.get(i)?.share ?? 0)
      p[3 * i] = p[3 * i] * keep + to.x
      p[3 * i + 1] = p[3 * i + 1] * keep + to.y
      p[3 * i + 2] = p[3 * i + 2] * keep + to.z
    }
  }
}

// Push the cloth out of the skin, and let the cloth around each dent come with it, so folds survive.
function clear(
  p: Float32Array,
  nodes: ShellNode[],
  body: NightBody,
  frame: NightFrame,
  ref: SkinnedFrame,
  gap: number,
) {
  const tree = bodyColliders({triangles: body.triangles} as Parameters<typeof bodyColliders>[0], frame)[0].tree
  const limbs = limbsOf(body, ref),
    ignored = limbs ? blinders(limbs.limb) : null
  const move = new Float32Array(p.length),
    next = new Float32Array(p.length)
  const check = new Uint8Array(nodes.length).fill(1)
  for (const passes of [10, 4, 2, 0]) {
    let any = false
    move.fill(0)
    for (const [i, {limb, near}] of nodes.entries()) {
      if (!near.length || !check[i]) continue
      const k = 3 * i
      if (!tree.closest(p[k], p[k + 1], p[k + 2], 0.05, ignored?.[limb] ?? null)) continue
      const short = gap - (tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz)
      if (short <= 0) continue
      any = true
      move[k] = tree.nx * short
      move[k + 1] = tree.ny * short
      move[k + 2] = tree.nz * short
    }
    if (!any) return
    for (let pass = 0; pass < passes; pass++) {
      next.set(move)
      for (const [i, {near}] of nodes.entries()) {
        if (!near.length) continue
        let x = 0,
          y = 0,
          z = 0
        for (const j of near) {
          x += move[3 * j]
          y += move[3 * j + 1]
          z += move[3 * j + 2]
        }
        const m = near.length,
          k = 3 * i
        const own = hypot(move[k], move[k + 1], move[k + 2]),
          around = hypot(x, y, z) / m,
          keep = own > around ? 0.7 : 0.1
        next[k] = keep * move[k] + ((1 - keep) * x) / m
        next[k + 1] = keep * move[k + 1] + ((1 - keep) * y) / m
        next[k + 2] = keep * move[k + 2] + ((1 - keep) * z) / m
      }
      move.set(next)
    }
    for (let i = 0; i < p.length; i++) p[i] += move[i]
    for (let i = 0; i < check.length; i++) check[i] = move[3 * i] || move[3 * i + 1] || move[3 * i + 2] ? 1 : 0
  }
}

/** Spread for sampled lines: `count + 1` points of `place`, leaving out what missed the cloth. */
export function trace(count: number, place: (t: number) => ClothPoint | null): ClothPoint[] {
  const line: ClothPoint[] = []
  for (let i = 0; i <= count; i++) {
    const point = place(i / count)
    if (point) line.push(point)
  }
  return line
}
export {smooth}
