import * as T from 'three'
import {normals} from '../math/mesh.ts'
import {min, max, abs, clamp, mix, vec, draw, weights, release} from './core.ts'
import type {
  GLBFile,
  GLBInput,
  GLBNode,
  GarmentImportOptions,
  GarmentSample,
  ImportedGarment,
  ImportedPanel,
  SkinAttributes,
  SurfaceHit,
  SurfaceNode,
  WardrobeBody,
  WardrobeFrame,
  WardrobeLook,
} from '../types/conform.ts'

// GLB byte imports are self-contained. In particular an embedded asset cannot
// trigger a second file request through an image or a buffer URI.
export async function readLocalGLB(input: GLBInput): Promise<T.Group> {
  if (typeof (input as GLBFile)?.arrayBuffer === 'function') input = await (input as GLBFile).arrayBuffer()
  if (ArrayBuffer.isView(input)) input = new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice().buffer
  if (!(input instanceof ArrayBuffer) || input.byteLength < 20) throw Error('Select a binary .glb garment.')
  const v = new DataView(input),
    u = (i: number): number => v.getUint32(i, true)
  if (
    u(0) !== 0x46546c67 ||
    u(4) !== 2 ||
    u(8) !== input.byteLength ||
    u(16) !== 0x4e4f534a ||
    u(12) > input.byteLength - 20
  )
    throw Error('Expected a valid GLB 2.0 file.')
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(input, 20, u(12))))
  for (const item of [...(doc.buffers || []), ...(doc.images || [])]) {
    if (item.uri && !item.uri.startsWith('data:'))
      throw Error('Embed all images and buffers inside the GLB before importing.')
  }
  const manager = new T.LoadingManager()
  manager.setURLModifier(url => {
    if (url.startsWith('blob:') || url.startsWith('data:')) return url
    throw Error('Only embedded GLB files are supported.')
  })
  const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js')
  const product = await new GLTFLoader(manager).parseAsync(input, '')
  product.scene.updateMatrixWorld(true)
  return product.scene
}

// Compact median-split BVH. It is needed only while a garment is being fitted.
function searchSurface(body: Pick<WardrobeBody, 'anchor' | 'triangles'>, slot: string): (v: T.Vector3) => SurfaceHit {
  const p = body.anchor,
    t = body.triangles,
    ids: number[] = [],
    center = new Float32Array(t.length)
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k] * 3,
      b = t[k + 1] * 3,
      c = t[k + 2] * 3
    const x = abs((p[a] + p[b] + p[c]) / 3),
      y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3
    if (
      slot === 'bottom'
        ? x > 0.223 || y > 1.216
        : slot === 'head'
          ? y < 1.28 || x > 0.203
          : y < 0.69 || y > 1.53 || x > 0.49
    )
      continue
    ids.push(k)
    for (let i = 0; i < 3; i++) center[k + i] = (p[a + i] + p[b + i] + p[c + i]) / 3
  }
  const tmp = vec()
  function build(ids: number[]): SurfaceNode {
    const box = new T.Box3()
    for (const k of ids) for (let i = 0; i < 3; i++) box.expandByPoint(tmp.fromArray(p, 3 * t[k + i]))
    if (ids.length < 11) return {box, ids}
    const size = box.getSize(tmp),
      dim = size.x > size.y ? (size.x > size.z ? 0 : 2) : size.y > size.z ? 1 : 2
    ids.sort((a, b) => center[a + dim] - center[b + dim])
    const mid = ids.length >> 1
    return {box, left: build(ids.slice(0, mid)), right: build(ids.slice(mid))}
  }
  const root = build(ids),
    tri = new T.Triangle(),
    q = vec(),
    bary = vec(),
    near = vec()
  let best: number, found: number, point: T.Vector3
  function distance(box: T.Box3): number {
    return tmp.copy(point).clamp(box.min, box.max).distanceToSquared(point)
  }
  function visit(node: SurfaceNode): void {
    if (node.ids) {
      for (const k of node.ids) {
        tri.a.fromArray(p, 3 * t[k])
        tri.b.fromArray(p, 3 * t[k + 1])
        tri.c.fromArray(p, 3 * t[k + 2])
        tri.closestPointToPoint(point, q)
        const d = q.distanceToSquared(point)
        if (d < best && tri.getBarycoord(q, tmp)) {
          best = d
          found = k
          near.copy(q)
          bary.copy(tmp)
        }
      }
      return
    }
    const l = distance(node.left.box),
      r = distance(node.right.box)
    if (l <= r) {
      if (l <= best) visit(node.left)
      if (r <= best) visit(node.right)
    } else {
      if (r <= best) visit(node.right)
      if (l <= best) visit(node.left)
    }
  }
  return (v: T.Vector3): SurfaceHit => {
    point = v
    best = Infinity
    found = -1
    visit(root)
    if (found < 0) throw Error('Could not fit a malformed mesh vertex.')
    return {ids: [t[found], t[found + 1], t[found + 2]], coeff: bary.toArray(), near}
  }
}

function align(meshes: T.Mesh[], slot: string): void {
  const bounds = new T.Box3(),
    piece = new T.Box3()
  for (const mesh of meshes)
    bounds.union(piece.setFromBufferAttribute(mesh.geometry.attributes.position as T.BufferAttribute))
  const size = bounds.getSize(vec()),
    center = bounds.getCenter(vec()),
    ratio = size.x / max(0.001, size.y)
  if (size.y < 1e-6 || size.x < 1e-6) throw Error('Auto fit needs a garment oriented upright along +Y.')
  // Use the original aspect ratio to distinguish a top from a jacket or a
  // full-length trouser from a short skirt. Preserve relative accessory sizes.
  let top: number, width: number, height: number, depth: number, z: number
  if (slot === 'outer') {
    top = 1.457
    width = max(0.432, min(0.987, 0.49 * ratio))
    height = max(0.399, min(0.626, width / ratio))
    depth = 0.314
    z = 0.033
  } else if (slot === 'bottom') {
    top = 1.066
    width = min(0.642, max(0.403, 0.42 * ratio))
    height = max(0.318, min(0.97, width / ratio))
    depth = 0.298
    z = 0.02
  } else {
    top = 1.743
    width = min(0.288, max(0.198, ratio * 0.221))
    height = min(0.468, max(0.073, width / ratio))
    depth = 0.246
    z = 0.018
  }
  const sx = width / size.x,
    sy = height / size.y,
    sz = size.z < 1e-5 ? sx : depth / size.z
  for (const mesh of meshes) {
    const p = mesh.geometry.attributes.position
    for (let k = 0; k < p.count; k++)
      p.setXYZ(k, (p.getX(k) - center.x) * sx, top + (p.getY(k) - bounds.max.y) * sy, (p.getZ(k) - center.z) * sz + z)
  }
}

const a = vec(),
  b = vec(),
  c = vec(),
  normal = vec(),
  tangent = vec(),
  binormal = vec(),
  q = vec(),
  r = vec()
function frame(p: ArrayLike<number>, n: ArrayLike<number>, ids: number[], f: number[]): T.Vector3 {
  const i = 3 * ids[0],
    j = 3 * ids[1],
    k = 3 * ids[2]
  a.fromArray(p, i)
  b.fromArray(p, j)
  c.fromArray(p, k)
  normal
    .fromArray(n, i)
    .multiplyScalar(f[0])
    .addScaledVector(q.fromArray(n, j), f[1])
    .addScaledVector(q.fromArray(n, k), f[2])
    .normalize()
  tangent.subVectors(b, a)
  tangent.addScaledVector(normal, -normal.dot(tangent)).normalize()
  if (tangent.lengthSq() < 0.001) tangent.subVectors(c, a).normalize()
  binormal.crossVectors(normal, tangent).normalize()
  return r.copy(a).multiplyScalar(f[0]).addScaledVector(b, f[1]).addScaledVector(c, f[2])
}
function fitGeometry(
  body: WardrobeBody,
  geo: T.BufferGeometry,
  search: (v: T.Vector3) => SurfaceHit,
  anchorNormals: Float32Array,
  auto: boolean,
): (m: WardrobeFrame, ease: number) => void {
  const p = geo.attributes.position,
    n = p.count
  for (const [key, data] of [
    ['skinIndex', new Uint16Array(4 * n)],
    ['skinWeight', new Float32Array(4 * n)],
  ] as [string, Uint16Array | Float32Array][])
    geo.setAttribute(key, new T.BufferAttribute(data, 4))
  const samples: GarmentSample[] = [],
    v = vec()
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i)
    if (!Number.isFinite(v.x + v.y + v.z)) throw Error('Garment contains non-finite coordinates.')
    const {ids, coeff, near} = search(v)
    weights(body, geo.attributes as SkinAttributes, i, ids, coeff)
    frame(body.anchor, anchorNormals, ids, coeff)
    v.sub(near)
    samples.push({
      ids,
      coeff,
      x: v.dot(tangent),
      y: v.dot(binormal),
      z: auto ? max(0.004, v.dot(normal)) : v.dot(normal),
    })
  }
  return (m: WardrobeFrame, ease: number): void => {
    const scale = m.stature / 174
    for (let i = 0; i < n; i++) {
      const s = samples[i],
        o = frame(m.positions, m.normals, s.ids, s.coeff)
      o.addScaledVector(tangent, s.x * scale)
        .addScaledVector(binormal, s.y * scale)
        .addScaledVector(normal, (s.z + ease) * scale)
      p.setXYZ(i, o.x, o.y, o.z)
    }
    p.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
  }
}

export async function loadGarment(
  body: WardrobeBody,
  bytes: GLBInput,
  {slot = 'outer', fit = 'auto'}: GarmentImportOptions = {},
): Promise<ImportedGarment> {
  if (!['outer', 'bottom', 'head'].includes(slot)) throw Error('Choose an outer, bottom or head garment slot.')
  if (!['auto', 'anchor'].includes(fit)) throw Error('Choose auto or anchor fitting.')
  const scene = await readLocalGLB(bytes),
    group = new T.Group(),
    pieces: ImportedPanel[] = []
  group.name = 'Imported ' + slot
  const dispose = () => {
    for (const piece of pieces) release(piece.mesh)
    group.clear()
    group.removeFromParent()
  }
  try {
    scene.traverse((node: GLBNode) => {
      if (!node.isMesh || !node.geometry?.attributes.position?.count) return
      if (node.isInstancedMesh) throw Error('Convert garment instances to mesh geometry before export.')
      const geo = node.geometry.clone()
      const p = new T.BufferAttribute(new Float32Array(3 * geo.attributes.position.count), 3)
      // Incoming quantized or interleaved positions cannot safely store metre
      // coordinates. The fitted mesh always has its own floating-point stream.
      geo.setAttribute('position', p)
      geo.deleteAttribute('normal')
      if (node.matrixWorld.determinant() < 0) {
        // Baking a mirrored transform reverses winding. Reverse each triangle
        // with it so the outside of a single-sided material remains visible.
        const index = geo.index?.array.slice() || Uint32Array.from({length: p.count}, (_, i) => i)
        for (let j = 0; j < index.length; j += 3) {
          const v = index[j + 1]
          index[j + 1] = index[j + 2]
          index[j + 2] = v
        }
        geo.setIndex(new T.BufferAttribute(index, 1))
      }
      const v = vec()
      if (node.isSkinnedMesh) node.skeleton!.update()
      for (let i = 0; i < p.count; i++) {
        node.getVertexPosition!(i, v).applyMatrix4(node.matrixWorld)
        p.setXYZ(i, v.x, v.y, v.z)
      }
      geo.morphAttributes = {}
      geo.deleteAttribute('tangent')
      const mats = (Array.isArray(node.material) ? node.material : [node.material!]).map(m => m.clone())
      const mesh = draw(node.name || 'Garment panel', geo, mats.length === 1 ? mats[0] : mats)
      pieces.push({mesh, mats, original: mats.map(m => m.color?.clone())})
      group.add(mesh)
    })
    if (!pieces.length) throw Error('No triangle meshes found in this GLB.')
    if (fit === 'auto') align(group.children as T.Mesh[], slot)
    const search = searchSurface(body, slot),
      n = normals(body.anchor, body.triangles)
    let vertices = 0
    for (const item of pieces) {
      vertices += item.mesh.geometry.attributes.position.count
      item.fit = fitGeometry(body, item.mesh.geometry, search, n, fit === 'auto')
    }
    function update(m: WardrobeFrame, look: WardrobeLook): T.Group {
      const amount = slot === 'outer' ? look.outerFit : slot === 'bottom' ? look.bottomFit : 0
      const ease = (clamp(0.5 + (amount || 0) * 0.005) - 0.5) * 0.025
      for (const p of pieces) {
        p.fit!(m, ease)
        p.mats.forEach((mat, i) => {
          mat.wireframe = look.shade === 'wire'
          if (mat.color) mat.color.copy(p.original[i]!)
          if (mat.color && (look.shade === 'clay' || look.shade === 'rig')) mat.color.set('#c6c1bd')
        })
      }
      return group
    }
    return {group, update, dispose, info: {slot, fit, meshes: pieces.length, vertices, name: pieces[0].mesh.name}}
  } catch (error) {
    dispose()
    throw error
  } finally {
    scene.traverse((node: GLBNode) => {
      if (!node.isMesh) return
      node.geometry!.dispose()
      for (const mat of Array.isArray(node.material) ? node.material : [node.material!]) mat.dispose()
    })
  }
}
