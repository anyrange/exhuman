// Skin that clothes cover never shows in a game, but it can poke through them when a joint bends.
// A game export leaves it out and keeps a margin inside every opening.
import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'

/** What covers the skin: a garment, and how far from the skin it may be and still hide it. */
export interface Cover {
  geometry: T.BufferGeometry
  material: T.Material | T.Material[]
  reach: number
}

/** Metres from the skin at which a garment counts as worn close, and at which a shoe hides a foot. */
export const closeReach = 0.012,
  shoeReach = 0.045
/**
 * Metres of skin that stay inside an opening, the furthest loose cloth may hang from skin it hides, and how
 * far a look along that cloth goes before it counts as open.
 */
const margin = 0.025,
  loose = 0.06,
  along = 0.4
const aside = new T.Vector3(0.013, 0.007, -0.011)
// Start below the surface: skin that already sticks out of a garment a little is under it too.
const below = 0.002,
  above = 0.0005
/** An expression that moves a vertex further than this, in metres, may bring it into view. */
const moving = 0.0005

const seeThrough = (material: T.Material): boolean =>
  material.transparent || material.alphaTest > 0 || material.opacity < 1

/** The opaque triangles of the covers of one reach as one surface, or null without any. */
function surfaceOf(covers: Cover[]): MeshBVH | null {
  const positions: number[] = [],
    indices: number[] = []
  for (const {geometry, material} of covers) {
    const {position} = geometry.attributes,
      index = geometry.index!,
      list = [material].flat(),
      first = positions.length / 3
    for (let i = 0; i < position.count; i++) positions.push(position.getX(i), position.getY(i), position.getZ(i))
    const groups = geometry.groups.length ? geometry.groups : [{start: 0, count: index.count, materialIndex: 0}]
    for (const {start, count, materialIndex = 0} of groups) {
      if (!list[materialIndex] || seeThrough(list[materialIndex])) continue
      for (let i = start; i < start + count; i++) indices.push(first + index.getX(i))
    }
  }
  if (!indices.length) return null
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return new MeshBVH(geometry, {indirect: true})
}

/** Directions over the whole sphere, evenly spread. */
const directions = Array.from({length: 48}, (_, i) => {
  const y = 1 - (2 * i + 1) / 48,
    r = Math.sqrt(1 - y * y),
    a = i * Math.PI * (3 - Math.sqrt(5))
  return new T.Vector3(r * Math.cos(a), y, r * Math.sin(a))
})

function movedBy(body: T.BufferGeometry): Uint8Array {
  const moved = new Uint8Array(body.attributes.position.count)
  for (const {array} of new Set(body.morphAttributes.position ?? []))
    for (let v = 0; v < moved.length; v++)
      if (Math.hypot(array[3 * v], array[3 * v + 1], array[3 * v + 2]) > moving) moved[v] = 1
  return moved
}

/** Vertices of `points` closer than `radius` to one of the marked ones. */
function near(points: T.BufferAttribute, marked: Uint8Array, radius: number): Uint8Array {
  const cells = new Map<string, number[]>()
  const cell = (v: number): [number, number, number] => [
    Math.floor(points.getX(v) / radius),
    Math.floor(points.getY(v) / radius),
    Math.floor(points.getZ(v) / radius),
  ]
  for (let v = 0; v < marked.length; v++) {
    if (!marked[v]) continue
    const key = cell(v).join(),
      list = cells.get(key)
    if (list) list.push(v)
    else cells.set(key, [v])
  }
  const a = new T.Vector3(),
    b = new T.Vector3()
  return marked.map((mark, v) => {
    if (mark) return 1
    a.fromBufferAttribute(points, v)
    const [x, y, z] = cell(v)
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (let k = z - 1; k <= z + 1; k++)
          for (const other of cells.get([i, j, k].join()) ?? [])
            if (a.distanceToSquared(b.fromBufferAttribute(points, other)) < radius * radius) return 1
    return 0
  })
}

/** Which triangles of the body no opening shows: the indices of all others, or null when all stay. */
export function visibleSkin(body: T.BufferGeometry, covers: Cover[]): Uint32Array | null {
  const position = body.attributes.position as T.BufferAttribute,
    normal = body.attributes.normal as T.BufferAttribute,
    index = body.index!
  const reaches = [...new Set(covers.map(({reach}) => reach))].flatMap(reach => {
    const tree = surfaceOf(covers.filter(cover => cover.reach === reach))
    return tree ? [{reach, tree}] : []
  })
  if (!reaches.length) return null
  const skin = new MeshBVH(body, {indirect: true})
  const moved = movedBy(body)
  const ray = new T.Ray(),
    p = new T.Vector3(),
    n = new T.Vector3()
  const clothAhead = (far: number) => reaches.some(({tree}) => tree.raycastFirst(ray, T.DoubleSide, 0, far))
  const covered = (v: number): boolean => {
    if (moved[v]) return false
    p.fromBufferAttribute(position, v)
    ray.direction.copy(n.fromBufferAttribute(normal, v))
    ray.origin.copy(p).addScaledVector(n, -below)
    const close = () => reaches.some(({tree, reach}) => tree.raycastFirst(ray, T.DoubleSide, 0, reach + below))
    if (close()) return true
    // A ray through an exact edge can miss both of its triangles. Look again beside it.
    ray.direction.add(aside).normalize()
    if (close()) return true
    // Trouser legs hang loose and cloth bridges the hollows of the body. Skin in there is hidden when nothing
    // looks in from any side. Under a skirt the way down is open.
    if (!clothAhead(loose)) {
      ray.direction.copy(n)
      if (!clothAhead(loose)) return false
    }
    ray.origin.copy(p).addScaledVector(n, above)
    // One way out may be a ray that slipped between two triangles. An opening has more.
    let out = 0
    for (const direction of directions) {
      if (direction.dot(n) < 0.1) continue
      ray.direction.copy(direction)
      if (!clothAhead(along) && !skin.raycastFirst(ray, T.DoubleSide, 0, along) && ++out > 1) return false
    }
    return true
  }
  const open = Uint8Array.from({length: position.count}, (_, v) => Number(!covered(v)))
  const kept = near(position, open, margin)
  const indices: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (triangle.some(v => kept[v])) indices.push(...triangle)
  }
  return indices.length === index.count ? null : Uint32Array.from(indices)
}
