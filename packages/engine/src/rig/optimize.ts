// Levels of detail for a game export. One surface error, in metres, is shared by the whole
// character: dense seams and laces shrink first and large shapes keep their silhouette, which a
// fixed share per mesh cannot do.
import * as T from 'three'
import {MeshoptSimplifier} from 'meshoptimizer/meshopt_simplifier.module.js'

export const simplifierReady: Promise<void> = MeshoptSimplifier.ready

/** Two-vertex-wide hair strands in one mesh, `rows` pairs of vertices each. */
interface Strands {
  rows: number
}
const strandMeshes: Record<string, Strands> = {
  'Individual brow hairs': {rows: 7},
  'Articulated lashes': {rows: 11},
  'Beard hairs': {rows: 7},
}

const strandsOf = (name: string, geometry: T.BufferGeometry): Strands | undefined =>
  geometry.userData.hairRows ? {rows: geometry.userData.hairRows as number} : strandMeshes[name]

/** Triangles of a beard at the full level of a rigged export. */
const beardBudget = 24000

/** Expressions whose shape the simplifier watches, next to the neutral face. */
const watched = [
  'eyeBlinkLeft',
  'eyeBlinkRight',
  'jawOpen',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthFunnel',
  'mouthPucker',
  'browInnerUp',
  'mouthUpperUpLeft',
]
// How far a surface may drift, in metres, for a full turn of its normal or one texture width.
const normalWeight = 0.004,
  uvWeight = 1,
  // For a mesh that has its picture in the vertices: metres for a change from black to white.
  colorWeight = 0.02
// Hair cards overlap in many layers, so one of them may drift further than a surface may.
const hairCards = 'Baked hair cards',
  hairTolerance = 4,
  // The face is what people look at. Everything that moves with it stays twice as close.
  faceTolerance = 0.5
// Metres kept free between two layers of a moving character, and the furthest one may sink.
const movingRoom = 0.004,
  deepest = 0.01
const smallest = 0.00005,
  largest = 0.02

interface Region {
  indices: Uint32Array
  materialIndex?: number
}
interface Source {
  geometry: T.BufferGeometry
  regions: Region[]
  positions: Float32Array
  attributes: Float32Array
  weights: number[]
  locks: Uint8Array | null
  /** How many times the shared error this mesh may drift. */
  tolerance: number
  triangles: number
}

const trianglesOf = (g: T.BufferGeometry): number => (g.index?.count ?? g.attributes.position.count) / 3
const countOf = (parts: Uint32Array[]): number => parts.reduce((n, part) => n + part.length, 0) / 3

// Material regions meet in vertices of the same place. Lock those, so that no gap opens between
// two regions that are simplified on their own.
function sharedPlaces(positions: Float32Array, regions: Region[]): Uint8Array | null {
  if (regions.length < 2) return null
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length)
  const place = (v: number) => bits[3 * v] + '/' + bits[3 * v + 1] + '/' + bits[3 * v + 2]
  const owner = new Map<string, number>(),
    shared = new Set<string>()
  for (const [i, {indices}] of regions.entries())
    for (const v of new Set(indices)) {
      const key = place(v),
        first = owner.get(key)
      if (first === undefined) owner.set(key, i)
      else if (first !== i) shared.add(key)
    }
  if (!shared.size) return null
  return Uint8Array.from({length: positions.length / 3}, (_, v) => Number(shared.has(place(v))))
}

/** Brightness and redness of vertex colours. The simplifier takes 32 columns, which leaves two beside the expressions. */
function toneOf(colors: ArrayLike<number>): Float32Array {
  const tone = new Float32Array((colors.length / 3) * 2)
  for (let i = 0, j = 0; i < colors.length; i += 3, j += 2) {
    tone[j] = (colors[i] + colors[i + 1] + colors[i + 2]) / 3
    tone[j + 1] = colors[i] - colors[i + 1]
  }
  return tone
}

function sourceOf(geometry: T.BufferGeometry, tolerance: number): Source | null {
  const {index, morphAttributes, groups} = geometry
  const {position, normal, uv, color} = geometry.attributes
  const targets = (morphAttributes.position ?? []) as T.BufferAttribute[]
  if (!index || !position || index.count < 9 || (targets.length && !geometry.morphTargetsRelative)) return null
  const all = [...Object.values(geometry.attributes), ...Object.values(morphAttributes).flat()]
  if (all.some(a => (a as T.InterleavedBufferAttribute).isInterleavedBufferAttribute)) return null
  const {count} = position
  const positions = Float32Array.from(position.array)
  const indices = Uint32Array.from(index.array)
  const regions = (groups.length ? groups : [{start: 0, count: indices.length, materialIndex: undefined}]).map(
    ({start, count, materialIndex}) => ({indices: indices.slice(start, start + count), materialIndex}),
  )
  const chosen = [...targets]
    .sort((a, b) => Number(watched.includes(b.name)) - Number(watched.includes(a.name)))
    .slice(0, watched.length)
  const parts: [data: ArrayLike<number>, size: number, weight: number][] = []
  if (normal) parts.push([normal.array, 3, normalWeight])
  if (uv) parts.push([uv.array, 2, uvWeight])
  else if (color?.itemSize === 3) parts.push([toneOf(color.array), 2, colorWeight])
  for (const {array} of chosen) parts.push([array, 3, 1])
  const weights = parts.flatMap(([, size, weight]) => Array<number>(size).fill(weight))
  const attributes = new Float32Array(count * weights.length)
  let column = 0
  for (const [data, size] of parts) {
    for (let v = 0; v < count; v++)
      for (let k = 0; k < size; k++) attributes[v * weights.length + column + k] = data[v * size + k]
    column += size
  }
  const locks = sharedPlaces(positions, regions)
  return {geometry, regions, positions, attributes, weights, locks, tolerance, triangles: indices.length / 3}
}

type Simplified = [indices: Uint32Array, error: number]
const simplify = (
  {positions, attributes, weights, locks, tolerance}: Source,
  part: Uint32Array,
  error: number,
  target = 0,
): Simplified =>
  part.length < 9
    ? [part, 0]
    : MeshoptSimplifier.simplifyWithAttributes(
        part,
        positions,
        3,
        attributes,
        weights.length,
        weights,
        locks,
        target,
        error * tolerance,
        ['ErrorAbsolute'],
      )

function remapAttribute(attr: T.BufferAttribute, remap: Uint32Array, unique: number): T.BufferAttribute {
  const {itemSize, array: src} = attr
  const dst = new (src.constructor as new (length: number) => T.TypedArray)(unique * itemSize)
  for (let old = 0; old < remap.length; old++) {
    const next = remap[old]
    if (next < unique) for (let k = 0; k < itemSize; k++) dst[next * itemSize + k] = src[old * itemSize + k]
  }
  const result = new T.BufferAttribute(dst, itemSize, attr.normalized)
  result.name = attr.name
  return result
}

/** Keep only the vertices of `parts`, one part per material region. Attributes are replaced, not written to. */
export function rebuild(geometry: T.BufferGeometry, parts: Region[]): (attr: T.BufferAttribute) => T.BufferAttribute {
  const kept = new Uint32Array(parts.reduce((n, {indices}) => n + indices.length, 0))
  const groups: T.BufferGeometry['groups'] = []
  let used = 0
  for (const {indices, materialIndex} of parts) {
    kept.set(indices, used)
    if (indices.length) groups.push({start: used, count: indices.length, materialIndex})
    used += indices.length
  }
  const [remap, unique] = MeshoptSimplifier.compactMesh(kept)
  const move = (attr: T.BufferAttribute) => remapAttribute(attr, remap, unique)
  for (const [name, attr] of Object.entries(geometry.attributes))
    geometry.setAttribute(name, move(attr as T.BufferAttribute))
  for (const [name, list] of Object.entries(geometry.morphAttributes))
    geometry.morphAttributes[name as 'position'] = (list as T.BufferAttribute[]).map(move)
  geometry.setIndex(new T.BufferAttribute(unique <= 65535 ? Uint16Array.from(kept) : kept, 1))
  if (geometry.groups.length) geometry.groups = groups
  return move
}

/** Rows each strand keeps at a share of the triangles. */
const rowsAt = (rows: number, share: number): number =>
  Math.max(2, Math.min(rows, Math.round(1 + (rows - 1) * Math.max(0.34, share))))

/**
 * Thin a mesh of separate strands: fewer rows along each one, then fewer and wider strands. Edge
 * collapse would turn them into slivers and drop them.
 */
function thinStrands(geometry: T.BufferGeometry, {rows}: Strands, share: number): void {
  const step = rows * 2,
    total = geometry.attributes.position.count / step
  const keptRows = rowsAt(rows, share)
  const perStrand = 2 * (keptRows - 1)
  const kept = Math.min(total, Math.max(1, Math.round((share * trianglesOf(geometry)) / perStrand)))
  const every = total / kept
  const indices: number[] = []
  const source = geometry.index!.array,
    perSegment = (rows - 1) * 6
  for (let i = 0; i < kept; i++) {
    const n = Math.min(total - 1, Math.floor((i + 0.5) * every)),
      v = n * step
    // Both windings occur, one for each side of the face.
    const flipped = source[n * perSegment + 1] !== v + 1
    for (let r = 1; r < keptRows; r++) {
      const a = v + 2 * Math.round(((r - 1) * (rows - 1)) / (keptRows - 1)),
        b = v + 2 * Math.round((r * (rows - 1)) / (keptRows - 1))
      if (flipped) indices.push(a, b, a + 1, a + 1, b, b + 1)
      else indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const position = (geometry.attributes.position as T.BufferAttribute).clone(),
    p = position.array,
    widen = Math.min(3, every) - 1
  for (let i = 0; i < p.length; i += 6)
    for (let k = i; k < i + 3; k++) {
      const half = 0.5 * widen * (p[k + 3] - p[k])
      p[k] -= half
      p[k + 3] += half
    }
  geometry.setAttribute('position', position)
  rebuild(geometry, [{indices: Uint32Array.from(indices)}])
}

/**
 * A still picture draws every hair of a beard. In a rigged export each of its vertices is stored again for
 * every expression, so the full level already has fewer, wider hairs. `hairRows` notes their rows.
 * Await `simplifierReady` first.
 */
export function thinBeard(geometry: T.BufferGeometry): void {
  const share = beardBudget / trianglesOf(geometry)
  if (share >= 1) return
  const strand = strandMeshes['Beard hairs']
  thinStrands(geometry, strand, share)
  geometry.userData = {...geometry.userData, hairRows: rowsAt(strand.rows, share)}
}

/** Triangles of one garment at the full level of a game export, and how far its surface may move for that. */
const garmentBudget = 30000,
  garmentError = 0.00025

/**
 * Laces, stitches and piping are modelled for close-ups. Take away the detail that a game cannot show and
 * answer how far the surface moved, in metres. Await `simplifierReady` first.
 */
export function thinGarment(geometry: T.BufferGeometry): number {
  if (trianglesOf(geometry) <= garmentBudget) return 0
  const source = sourceOf(geometry, 1)
  if (!source) return 0
  const share = garmentBudget / source.triangles
  let error = 0
  const parts = source.regions.map(({indices, materialIndex}) => {
    const [kept, moved] = simplify(source, indices, garmentError, Math.floor((indices.length * share) / 3) * 3)
    error = Math.max(error, moved)
    return {materialIndex, indices: kept}
  })
  rebuild(geometry, parts)
  return error
}

export interface LevelStats {
  target: number
  trianglesBefore: number
  trianglesAfter: number
  /** The surface error of the level, in metres. Hair cards may drift four times as far. */
  error: number
}

export interface LevelOptions {
  /** The gaps from each vertex of a mesh to the clothing over it (`layerGaps`). */
  gaps?: ReadonlyMap<T.BufferGeometry, T.BufferAttribute>
  /** How far the full meshes already are from the live ones, in metres. */
  drift?: number
}

/**
 * Levels of an export scene, each simplified from the full meshes. `target` is a share of the
 * triangles (up to 1) or a triangle budget (above 1). `show` swaps a level in and `restore` puts
 * the full meshes back.
 */
export async function levelsOf(out: T.Object3D, {gaps, drift = 0}: LevelOptions = {}) {
  await MeshoptSimplifier.ready
  const strands = new Map<T.BufferGeometry, Strands>(),
    hair = new Set<T.BufferGeometry>(),
    // How many meshes draw each geometry: the soft edges of hair are drawn from the same cards.
    geometries = new Map<T.BufferGeometry, number>()
  out.traverse(object => {
    const {isMesh, geometry, name} = object as T.Mesh
    if (!isMesh || !geometry) return
    geometries.set(geometry, (geometries.get(geometry) ?? 0) + 1)
    if (name === hairCards) hair.add(geometry)
    const strand = strandsOf(name, geometry)
    if (
      strand &&
      geometry.index?.count === (geometry.attributes.position.count / (2 * strand.rows)) * (strand.rows - 1) * 6
    )
      strands.set(geometry, strand)
  })
  const drawn = (g: T.BufferGeometry) => geometries.get(g) ?? 1
  const full = [...geometries.keys()].map(g => ({
    g,
    attributes: {...g.attributes},
    morphAttributes: {...g.morphAttributes},
    index: g.index,
    groups: g.groups.map(group => ({...group})),
  }))
  const sum = () => [...geometries.keys()].reduce((n, g) => n + trianglesOf(g) * drawn(g), 0)
  const trianglesBefore = sum()
  let sources: Source[] | undefined
  // Triangles of every source at growing errors. Each step starts from the one before, which
  // is close enough to choose an error; the levels themselves start from the full mesh.
  const ladder: {error: number; counts: number[]}[] = []
  let climbing: Uint32Array[][] = []
  function climb(): boolean {
    sources ??= [...geometries.keys()]
      .filter(g => !strands.has(g))
      .flatMap(g => sourceOf(g, hair.has(g) ? hairTolerance : g.morphAttributes.position ? faceTolerance : 1) ?? [])
    const last = ladder.at(-1)
    if (!last) {
      climbing = sources.map(({regions}) => regions.map(({indices}) => indices))
      ladder.push({error: 0, counts: sources.map(({triangles}) => triangles)})
      return true
    }
    const error = last.error ? last.error * 2 : smallest
    if (error > largest) return false
    climbing = climbing.map((parts, i) => parts.map(part => simplify(sources![i], part, error)[0]))
    ladder.push({error, counts: climbing.map(countOf)})
    return true
  }

  function show(target: number): LevelStats {
    const wanted = Math.min(trianglesBefore, target > 1 ? target : Math.round(trianglesBefore * target))
    const share = wanted / trianglesBefore
    if (share === 1) {
      for (const [g, gap] of gaps ?? []) settleUnder(g, gap, 0)
      return {target, trianglesBefore, trianglesAfter: trianglesBefore, error: drift}
    }
    for (const [g, strand] of strands) thinStrands(g, strand, share)
    const strandTriangles = [...strands.keys()].reduce((n, g) => n + trianglesOf(g) * drawn(g), 0)
    const budget = wanted - strandTriangles
    const total = (step: number) =>
      ladder[step].counts.reduce((n, count, i) => n + count * drawn(sources![i].geometry), 0)
    let step = 0
    while (step < ladder.length || climb()) {
      if (total(step) <= budget) break
      step++
    }
    const fine = ladder[Math.max(0, Math.min(step, ladder.length) - 1)],
      coarse = ladder[Math.min(step, ladder.length - 1)]
    const from = total(ladder.indexOf(fine)),
      to = total(ladder.indexOf(coarse))
    const blend = from > to ? Math.min(1, Math.max(0, (from - budget) / (from - to))) : 1
    const shared = fine.error + (coarse.error - fine.error) * blend
    let error = shared
    const settling = new Map(gaps)
    for (const [i, source] of sources!.entries()) {
      const {geometry, regions, triangles} = source
      const keep = (fine.counts[i] + (coarse.counts[i] - fine.counts[i]) * blend) / triangles
      // The ladder adds up small errors, so one jump may need a little more to reach the same count.
      const limit = Math.min(largest, 4 * (coarse.error || smallest))
      const parts = regions.map(({indices, materialIndex}) => {
        const [kept, moved] = simplify(source, indices, limit, Math.floor((indices.length * keep) / 3) * 3)
        error = Math.max(error, moved / Math.max(1, source.tolerance))
        return {materialIndex, indices: kept}
      })
      if (countOf(parts.map(({indices}) => indices)) >= triangles) continue
      const move = rebuild(geometry, parts)
      const gap = settling.get(geometry)
      if (gap) settling.set(geometry, move(gap))
    }
    for (const [g, gap] of settling) settleUnder(g, gap, shared)
    for (const g of geometries.keys()) {
      g.computeBoundingBox()
      g.computeBoundingSphere()
    }
    return {target, trianglesBefore, trianglesAfter: sum(), error: error + drift}
  }
  function restore(): void {
    for (const {g, attributes, morphAttributes, index, groups} of full) {
      g.attributes = {...attributes}
      g.morphAttributes = {...morphAttributes}
      g.setIndex(index)
      g.groups = groups.map(group => ({...group}))
      g.computeBoundingBox()
      g.computeBoundingSphere()
    }
  }
  return {show, restore}
}

// Skin and tights a millimetre apart cut through each other once a knee bends, and sooner when both
// are simplified. Sink the covered one until there is room for that between every two layers.
function settleUnder(geometry: T.BufferGeometry, gaps: T.BufferAttribute, error: number): void {
  const room = movingRoom + 3 * error,
    {itemSize: layers, array: gap} = gaps
  const position = (geometry.attributes.position as T.BufferAttribute).clone()
  const p = position.array,
    n = geometry.attributes.normal.array
  for (let v = 0; v < position.count; v++) {
    let depth = 0
    for (let k = 0; k < layers; k++) depth = Math.max(depth, room * (k + 1) - gap[v * layers + k])
    depth = Math.min(depth, deepest)
    for (let k = 0; k < 3; k++) p[3 * v + k] -= n[3 * v + k] * depth
  }
  geometry.setAttribute('position', position)
}
