// Brows and lashes of a game export as closed, opaque shapes: one sweep per brow and per lid. They need no
// blending and hold up in a stylised look, where single hairs shimmer or vanish.
import * as T from 'three'

/** Vertices around a sweep. */
const sides = 10
const browMesh = 'Individual brow hairs',
  lashMesh = 'Articulated lashes'
/** Hair fainter than this at its root is a stray, not part of the shape. */
const faint = 0.08
/** Half the thickness of a brow, an upper and a lower lash line, in metres. */
const depths = {brow: 0.00078, upper: 0.0003, lower: 0.00015}
/** How much of the length of the lashes a lash line keeps. Closed and opaque, full length reads as a slab. */
const lengths = {upper: 0.7, lower: 0.35}

interface Hair {
  /** The first vertex: its weights and expressions hold for the whole hair. */
  vertex: number
  points: T.Vector3[]
}
interface Station {
  center: T.Vector3
  /** From the middle of the section to its edge, across the sweep. */
  reach: T.Vector2
  depth: number
  hairs: Hair[]
}

const quantile = (sorted: readonly number[], t: number) => sorted[Math.floor((sorted.length - 1) * t)]
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** The middle line of every visible hair. A hair is `rows` pairs of vertices. */
function hairsOf(geometry: T.BufferGeometry, rows: number): Hair[] {
  const {position, color} = geometry.attributes,
    hairs: Hair[] = []
  const read = (v: number) => new T.Vector3().fromBufferAttribute(position, v)
  for (let vertex = 0; vertex < position.count; vertex += 2 * rows) {
    if (color?.itemSize === 4 && color.getW(vertex + 2) < faint) continue
    const points = Array.from({length: rows}, (_, k) => read(vertex + 2 * k).lerp(read(vertex + 2 * k + 1), 0.5))
    if (points[0].distanceToSquared(points.at(-1)!) > 1e-8) hairs.push({vertex, points})
  }
  return hairs
}

/** Sections along x. Quantiles leave out the few hairs that stand away from the rest. */
function stationsOf(hairs: Hair[], kind: keyof typeof depths): Station[] {
  const brow = kind === 'brow',
    samples = hairs.flatMap(hair => (brow ? hair.points : [hair.points[0]]).map(point => ({point, hair})))
  if (samples.length < 2) return []
  const xs = samples.map(({point}) => point.x).sort((a, b) => a - b),
    from = quantile(xs, 0.005),
    span = quantile(xs, 0.995) - from
  if (span < 1e-3) return []
  const steps = brow ? 36 : 28,
    window = (span * 1.65) / steps
  const stations = Array.from({length: steps + 1}, (_, j): Station => {
    const x = from + (span * j) / steps
    let near = samples.filter(({point}) => Math.abs(point.x - x) < window)
    if (!near.length) near = [samples.reduce((a, b) => (Math.abs(a.point.x - x) < Math.abs(b.point.x - x) ? a : b))]
    const used = [...new Set(near.map(({hair}) => hair))],
      center = new T.Vector3(x, mean(near.map(({point}) => point.y)), mean(near.map(({point}) => point.z)))
    if (!brow) {
      const tips = used.map(({points}) => points.at(-1)!)
      const reach = new T.Vector2(mean(tips.map(p => p.y)) - center.y, mean(tips.map(p => p.z)) - center.z)
      return {center, reach: reach.multiplyScalar(lengths[kind] / 2), depth: depths[kind], hairs: used}
    }
    const ys = near.map(({point}) => point.y).sort((a, b) => a - b),
      low = quantile(ys, 0.035),
      high = quantile(ys, 0.965)
    center.y = (low + high) / 2
    const half = Math.max(0.00016, (high - low) / 2)
    // The brow lies on the forehead: lean the section the way its hairs do.
    let along = 0,
      square = 1e-7
    for (const {point} of near) {
      along += (point.y - center.y) * (point.z - center.z)
      square += (point.y - center.y) ** 2
    }
    const lean = Math.max(-1, Math.min(1, along / square))
    return {center, reach: new T.Vector2(half, half * lean), depth: depths.brow, hairs: used}
  })
  // Few hairs meet in one section, so a longer one among them would show as a notch.
  return stations.map((station, j) => {
    const near = stations.slice(Math.max(0, j - 2), j + 3)
    return {
      ...station,
      center: new T.Vector3(station.center.x, mean(near.map(s => s.center.y)), mean(near.map(s => s.center.z))),
      reach: new T.Vector2(mean(near.map(s => s.reach.x)), mean(near.map(s => s.reach.y))),
    }
  })
}

function sweep(tracks: {stations: Station[]; brow: boolean}[], source: T.BufferGeometry): T.BufferGeometry | undefined {
  const xyz: number[] = [],
    index: number[] = [],
    rings: Hair[][] = []
  for (const {stations, brow} of tracks) {
    const first = xyz.length / 3,
      steps = stations.length - 1
    for (const [j, {center, reach, depth, hairs}] of stations.entries()) {
      const taper = 0.17 + 0.83 * Math.min(1, j / 3, (steps - j) / 3),
        radius = Math.max(1e-6, reach.length())
      rings.push(hairs)
      for (let k = 0; k < sides; k++) {
        const angle = (k * 2 * Math.PI) / sides
        // A lash grows out of the lid, so its section starts there instead of lying around it.
        const along = taper * Math.cos(angle) + (brow ? 0 : taper),
          across = (taper * depth * Math.sin(angle)) / radius
        const v = xyz.length / 3,
          next = v + (k === sides - 1 ? 1 - sides : 1)
        xyz.push(center.x, center.y + along * reach.x - across * reach.y, center.z + along * reach.y + across * reach.x)
        if (j) index.push(v - sides, next - sides, v, v, next - sides, next)
      }
    }
    const last = xyz.length / 3 - sides
    for (let k = 1; k < sides - 1; k++) index.push(first, first + k + 1, first + k, last, last + k, last + k + 1)
    // The section of a lower lash points down, which turns the sweep inside out.
    orient(xyz, index, first)
  }
  if (!xyz.length) return undefined
  const geometry = new T.BufferGeometry(),
    count = xyz.length / 3
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(xyz), 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()

  // Each section moves as one, with the hairs it stands for.
  const {skinIndex, skinWeight} = source.attributes,
    ids = new Uint16Array(4 * count),
    weights = new Float32Array(4 * count)
  for (let v = 0; v < count; v++) {
    const from = rings[Math.floor(v / sides)][0].vertex
    for (let k = 0; k < 4; k++) {
      ids[4 * v + k] = skinIndex.getComponent(from, k)
      weights[4 * v + k] = skinWeight.getComponent(from, k)
    }
  }
  geometry.setAttribute('skinIndex', new T.BufferAttribute(ids, 4))
  geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4))
  const targets = source.morphAttributes.position
  if (targets?.length) {
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = targets.map(target => {
      const moved = new T.BufferAttribute(new Float32Array(3 * count), 3)
      moved.name = target.name
      const delta = new T.Vector3(),
        one = new T.Vector3()
      for (const [ring, hairs] of rings.entries()) {
        delta.set(0, 0, 0)
        for (const {vertex} of hairs) delta.add(one.fromBufferAttribute(target, vertex))
        delta.divideScalar(hairs.length)
        for (let k = 0; k < sides; k++) moved.setXYZ(ring * sides + k, delta.x, delta.y, delta.z)
      }
      return moved
    })
  }
  return geometry
}

/** Turn the triangles of a closed part around if they enclose a negative volume. */
function orient(xyz: number[], index: number[], firstVertex: number): void {
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    origin = new T.Vector3().fromArray(xyz, 3 * firstVertex)
  let start = index.length
  while (start > 0 && index[start - 1] >= firstVertex) start--
  let volume = 0
  for (let i = start; i < index.length; i += 3) {
    a.fromArray(xyz, 3 * index[i]).sub(origin)
    b.fromArray(xyz, 3 * index[i + 1]).sub(origin)
    c.fromArray(xyz, 3 * index[i + 2]).sub(origin)
    volume += a.dot(b.cross(c))
  }
  if (volume < 0) for (let i = start; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]
}

/** The colour of the hairs together: their material times the mean of its vertex colours. */
function hairColor({geometry, material}: T.Mesh): T.Color {
  const result = (material as T.MeshStandardMaterial).color.clone(),
    colors = geometry.attributes.color
  if (!colors) return result
  const sum = new T.Color(0, 0, 0),
    one = new T.Color()
  for (let i = 0; i < colors.count; i++) sum.add(one.fromBufferAttribute(colors as T.BufferAttribute, i))
  return result.multiply(sum.multiplyScalar(1 / colors.count))
}

export interface FaceHairOptions {
  mode: 'solid' | 'none'
  /** For each lash, whether it grows on the upper lid. */
  upperLashes?: readonly boolean[] | undefined
}

/**
 * Replace the brows and lashes of an export scene by solid ones, or take them out. Call it once every mesh is
 * skinned: the solid ones take over the weights and expressions of the hairs.
 */
export function replaceFaceHair(out: T.Object3D, {mode, upperLashes}: FaceHairOptions): {dispose(): void} {
  const made: {dispose(): void}[] = []
  for (const mesh of out.children.slice() as T.SkinnedMesh[]) {
    const brow = mesh.name === browMesh
    if (!brow && mesh.name !== lashMesh && mesh.name !== 'Eyelash cards') continue
    if (mode === 'solid') {
      if (mesh.name === 'Eyelash cards')
        throw Error(
          'These lashes are a picture on a card and have no solid form. Choose another shape with lashes.set.',
        )
      const rows = brow ? 7 : 11,
        hairs = hairsOf(mesh.geometry, rows)
      const left = (hair: Hair) => hair.points[0].x > 0,
        upper = (hair: Hair) => !!upperLashes?.[hair.vertex / (2 * rows)]
      const tracks = [true, false].flatMap((side): {stations: Station[]; brow: boolean}[] => {
        const own = hairs.filter(hair => left(hair) === side)
        return brow
          ? [{brow, stations: stationsOf(own, 'brow')}]
          : [
              {brow, stations: stationsOf(own.filter(upper), 'upper')},
              {
                brow,
                stations: stationsOf(
                  own.filter(hair => !upper(hair)),
                  'lower',
                ),
              },
            ]
      })
      const geometry = sweep(tracks, mesh.geometry)
      if (geometry) {
        const name = brow ? 'Solid brows' : 'Solid lashes'
        const material = new T.MeshStandardMaterial({name, color: hairColor(mesh), roughness: 0.75})
        const solid = new T.SkinnedMesh(geometry, material)
        solid.name = name
        out.add(solid)
        solid.bind(mesh.skeleton, mesh.bindMatrix)
        made.push(geometry, material)
      }
    }
    mesh.removeFromParent()
  }
  return {
    dispose() {
      for (const thing of made) thing.dispose()
    },
  }
}
