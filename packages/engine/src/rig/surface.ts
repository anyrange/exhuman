import type {BufferGeometry} from 'three'
import type {EpicArchive} from '../types/engine.ts'
import type {FrameCore} from '../types/frame.ts'
import {BufferAttribute, Vector3} from 'three'
import {normals} from '../math/mesh.ts'
import {HEAD} from '../head/archive.ts'

// Calculate normal deltas on the welded source topology. The exported UV
// split copies are identical, including the seams around the ears and lips.
export function shapeNormals(
  g: BufferGeometry,
  b: Pick<EpicArchive, 'baseIndex' | 'triangles'>,
  m: Pick<FrameCore, 'positions'>,
): void {
  if (!g.morphAttributes.position?.length) return
  const ids = b.baseIndex,
    base = m.positions,
    temp = base.slice(),
    normal = new Float32Array(base.length)
  const src = normals(base, b.triangles)
  g.morphAttributes.normal = g.morphAttributes.position.map(attr => {
    const delta = attr.array
    for (let i = 0; i < ids.length; i++) {
      const k = ids[i] * 3
      if (k >= HEAD * 3) continue
      for (let t = 0; t < 3; t++) temp[k + t] = base[k + t] + delta[i * 3 + t]
    }
    normals(temp, b.triangles, normal)
    const dst = new Float32Array(delta.length)
    for (let i = 0; i < ids.length; i++) {
      const k = ids[i] * 3
      if (k >= HEAD * 3) continue
      for (let t = 0; t < 3; t++) {
        const d = normal[k + t] - src[k + t]
        dst[i * 3 + t] = Math.abs(d) > 0.0002 ? d : 0
      }
    }
    const out = new BufferAttribute(dst, 3)
    out.name = attr.name
    return out
  })
}
// Three's default tangent builder yields a zero for degenerate UV triangles.
// Fall back to an orthogonal frame there to avoid invalid glTF tangents.
export function portableTangents(g: BufferGeometry): void {
  if (!g.index || !g.attributes.normal || !g.attributes.uv) return
  g.computeTangents()
  const t = g.attributes.tangent,
    n = g.attributes.normal
  const v = new Vector3(),
    p = new Vector3()
  for (let i = 0; i < t.count; i++) {
    v.fromBufferAttribute(t, i)
    if (v.lengthSq() > 0.99 && v.lengthSq() < 1.01) continue
    p.fromBufferAttribute(n, i)
    if (Math.abs(p.y) < 0.9) v.set(0, 1, 0)
    else v.set(1, 0, 0)
    v.cross(p).normalize()
    t.setXYZW(i, v.x, v.y, v.z, 1)
  }
}
