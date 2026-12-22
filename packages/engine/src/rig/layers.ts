import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'

const reach = 0.012
const aside = new T.Vector3(0.013, 0.007, -0.011)

/**
 * The gap, in metres, from each vertex to every outer layer over it, nearest first and Infinity
 * where there is none. `layers` runs from the body outwards; the outermost one is left out.
 */
export function layerGaps(layers: T.BufferGeometry[]): Map<T.BufferGeometry, T.BufferAttribute> {
  const gaps = new Map<T.BufferGeometry, T.BufferAttribute>()
  const trees = layers.map((g, i) => (i ? new MeshBVH(g, {indirect: true}) : null))
  const ray = new T.Ray(),
    box = new T.Box3()
  for (const [i, g] of layers.entries()) {
    const outer = trees.slice(i + 1).flatMap(tree => tree ?? [])
    if (!outer.length) continue
    const {position, normal} = g.attributes
    const found = new Float32Array(position.count * outer.length).fill(Infinity)
    for (const [k, tree] of outer.entries()) {
      tree.getBoundingBox(box).expandByScalar(reach)
      for (let v = 0; v < position.count; v++) {
        ray.origin.fromBufferAttribute(position as T.BufferAttribute, v)
        if (!box.containsPoint(ray.origin)) continue
        ray.direction.fromBufferAttribute(normal as T.BufferAttribute, v)
        let hit = tree.raycastFirst(ray, T.DoubleSide, 0, reach)
        // A ray through an exact edge can miss both of its triangles. Look again beside it.
        if (!hit) {
          ray.direction.add(aside).normalize()
          hit = tree.raycastFirst(ray, T.DoubleSide, 0, reach)
        }
        if (hit) found[v * outer.length + k] = hit.distance
      }
    }
    for (let v = 0; v < found.length; v += outer.length) found.subarray(v, v + outer.length).sort()
    gaps.set(g, new T.BufferAttribute(found, outer.length))
  }
  return gaps
}
