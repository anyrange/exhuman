// Short facial hairs share the shadow's neutral-template masks. Sample by triangle area
// so a dense lip topology doesn't get a denser beard than the cheeks.
import {BufferAttribute, BufferGeometry, DoubleSide, type Group, Mesh, MeshBasicMaterial, Vector3} from 'three'
import {
  chinLevel,
  colorOf,
  level,
  soulLevel,
  soulPatch,
  stubbleDefaults,
  stubbleMasks,
  stubbleZones,
  type StubbleOptions,
} from './stubble.ts'
import {random} from './surface.ts'

type Surface = {anchor: Float32Array; triangles: ArrayLike<number>}

export function follicles({anchor, triangles}: Surface) {
  const rand = random(64731)
  const masks = new Map(stubbleMasks(anchor).map(([i, ...zones]) => [i, zones]))
  const roots = []
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  for (let i = 0; i < triangles.length; i += 3) {
    const x = 3 * triangles[i],
      y = 3 * triangles[i + 1],
      z = 3 * triangles[i + 2]
    const p = masks.get(x),
      q = masks.get(y),
      r = masks.get(z)
    if (!p && !q && !r) continue
    a.fromArray(anchor, x)
    b.fromArray(anchor, y).sub(a)
    c.fromArray(anchor, z).sub(a)
    const area = b.cross(c).length() * 500000
    // About 60 follicles per square centimetre at full coverage.
    const count = Math.floor(0.6 * area + rand())
    for (let j = 0; j < count; j++) {
      const s = Math.sqrt(rand()),
        u = 1 - s,
        v = s * rand(),
        w = s - v
      const weights = stubbleZones.map((_, k) => u * (p?.[k] ?? 0) + v * (q?.[k] ?? 0) + w * (r?.[k] ?? 0))
      const threshold = rand()
      const lean = rand() * 1.6 - 0.8,
        length = 0.00055 + 0.00155 * rand(),
        lift = 0.2 + 0.6 * rand()
      if (threshold >= Math.max(...weights)) continue
      const place = (k: number) => u * anchor[x + k] + v * anchor[y + k] + w * anchor[z + k]
      const patch = soulPatch(anchor, Math.abs(place(0) * 1000), place(1) * 1000 - 1600, place(2) * 1000)
      roots.push({x, y, z, v, w, weights, patch, threshold, lean, length, lift})
    }
  }
  return roots
}

export function facialHair(data: Surface, group: Group) {
  let roots: ReturnType<typeof follicles> | undefined
  const mat = new MeshBasicMaterial({side: DoubleSide, transparent: true, opacity: 0.67, depthWrite: false})
  let active: ReturnType<typeof follicles> = []
  let last = ''
  let geometry = new BufferGeometry()
  const mesh = new Mesh(geometry, mat)
  mesh.name = 'Facial stubble'
  mesh.visible = false
  group.add(mesh)
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3(),
    tip = new Vector3(),
    across = new Vector3()
  return (skin: Float32Array, options: StubbleOptions) => {
    const amount = level(options, 'stubble', 0)
    const color = colorOf(options)
    mesh.visible = false
    if (!amount || !color) return
    roots ??= follicles(data)
    mat.color.setRGB(color.r, color.g, color.b)
    const zones = stubbleZones.map(k => amount * level(options, 'stubble' + k, stubbleDefaults[k] / 100))
    const own = soulLevel(options)
    const soul = own === undefined ? undefined : amount * own
    const key = zones.concat(soul ?? -1).join('/')
    if (key !== last) {
      last = key
      active = roots.filter(f =>
        zones.some((weight, k) => (k === 1 ? chinLevel(weight, soul, f.patch) : weight) * f.weights[k] > f.threshold),
      )
      // Keep exported buffers compact too. A draw range alone leaves stale triangles.
      geometry.dispose()
      geometry = mesh.geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(active.length * 9), 3))
    }
    const pos = geometry.getAttribute('position')
    let count = 0
    for (const f of active) {
      a.fromArray(skin, f.x)
      b.fromArray(skin, f.y).sub(a)
      c.fromArray(skin, f.z).sub(a)
      n.crossVectors(b, c).normalize()
      a.addScaledVector(b, f.v).addScaledVector(c, f.w).addScaledVector(n, 0.00004)
      // Fan out below the nostrils and down over the jaw. A tapered ribbon
      // lies along the tangent with a small outward lift at the tip.
      tip.set(f.lean + Math.sign(a.x) * 0.38, -1, -0.18)
      tip.addScaledVector(n, -tip.dot(n)).normalize()
      across.crossVectors(n, tip).multiplyScalar(0.00012)
      tip.addScaledVector(n, f.lift).multiplyScalar(f.length).add(a)
      pos.setXYZ(count++, a.x - across.x, a.y - across.y, a.z - across.z)
      pos.setXYZ(count++, a.x + across.x, a.y + across.y, a.z + across.z)
      pos.setXYZ(count++, tip.x, tip.y, tip.z)
    }
    geometry.computeBoundingSphere()
    pos.needsUpdate = true
    mesh.visible = count > 0
  }
}
