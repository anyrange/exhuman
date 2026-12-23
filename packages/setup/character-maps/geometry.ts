import {normals} from '../../engine/src/math/mesh.ts'

/** The body's neutral surface, as the archive holds it. */
export interface BodyMesh {
  /** Vertex positions in centimetres. */
  readonly base: Float32Array
  readonly index: Uint32Array
  readonly quads: Uint32Array
  readonly diagonal: Uint8Array
}

function distance(v: Float32Array, i: number, j: number) {
  const a = i * 3
  const b = j * 3
  return Math.hypot(v[a] - v[b], v[a + 1] - v[b + 1], v[a + 2] - v[b + 2])
}

/**
 * The quads as triangles. The two historical bakes differ in how they split 219 quads: occlusion used
 * the shortest diagonal, skin uses the archive's quality split.
 */
function split({base, index, quads, diagonal}: BodyMesh, skin: boolean) {
  const t = new Uint32Array((quads.length / 4) * 6)
  for (let i = 0, j = 0; i < quads.length; i += 4) {
    const a = index[quads[i]]
    const b = index[quads[i + 1]]
    const c = index[quads[i + 2]]
    const d = index[quads[i + 3]]
    const flip = skin ? diagonal[i / 4] : distance(base, a, c) > distance(base, b, d)
    t[j++] = a
    t[j++] = b
    t[j++] = flip ? d : c
    t[j++] = flip ? b : a
    t[j++] = c
    t[j++] = d
  }
  return t
}

/** The mesh in metres with its normals, split for one of the two bakes. */
export function triangulate(mesh: BodyMesh, skin: boolean) {
  const positions = Float32Array.from(mesh.base, x => x * 0.01)
  const triangles = split(mesh, skin)
  return {positions, triangles, normals: normals(positions, triangles)}
}

/**
 * The local change in normal per unit length, smoothed twice across distinct neighbors to reduce
 * triangulation artifacts.
 */
export function curvature({positions: p, normals: n, triangles: t}: ReturnType<typeof triangulate>) {
  const neighbors = Array.from({length: p.length / 3}, () => new Set<number>())
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i]
    const b = t[i + 1]
    const c = t[i + 2]
    neighbors[a].add(b).add(c)
    neighbors[b].add(c).add(a)
    neighbors[c].add(a).add(b)
  }
  let values = Float32Array.from(neighbors, (ring, i) => {
    let change = 0
    let length = 0
    for (const j of ring) {
      change += distance(n, i, j)
      length += distance(p, i, j)
    }
    return Math.min(1, change / Math.max(0.00001, 500 * length))
  })
  for (let k = 0; k < 2; k++)
    values = values.map((v, i) => {
      let sum = 0
      for (const j of neighbors[i]) sum += values[j]
      return (sum + 2 * v) / (2 + neighbors[i].size)
    })
  return values
}
