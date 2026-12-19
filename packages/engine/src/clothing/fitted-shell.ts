import {Box3, Vector3, Triangle, BufferGeometry, BufferAttribute, DynamicDrawUsage, StaticDrawUsage} from 'three'
import {ConvexHull} from 'three/examples/jsm/math/ConvexHull.js'
import {MeshBVH} from 'three-mesh-bvh'
import type {HitPointInfo} from 'three-mesh-bvh'
import {smooth, normals} from '../math/mesh.ts'
import {bandCoordinate, bandEdge} from './contact.ts'
import {toeEnvelope} from './toe-envelope.ts'
import type {IndexArray, NumericArray} from '../types/geometry.ts'
import type {RefinementPatch} from '../types/frame.ts'
import type {GarmentItem} from '../types/state.ts'
import type {
  CutSurfaceSweep,
  FittedBody,
  FittedFrame,
  FittedPosePreview,
  FittedShell,
  FittedShellAttrs,
  FittedShellSettings,
  ToeCapCache,
  ToeCapSample,
  ToeEnvelopeFn,
} from '../types/B21.ts'

const tau = 2 * Math.PI
const point = (a: NumericArray, i: number) => new Vector3().fromArray(a, i * 3)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const heel = (y: number, z: number) => Math.hypot((y - 0.021) / 0.052, (z + 0.032) / 0.055) - 1
const toeCache = new WeakMap<FittedBody, Record<number, ToeCapCache>>()
const toePlane = 0.12

// Keep one continuous sock across the toes. In the neutral body, find support
// triangles on the forefoot hull and sample them in rings, with decreasing
// stitch count toward the toe. Each stitch follows the actual support points
// after posing. The same cap can be reused as the cuff slides or remeshes.
function cap(body: FittedBody, sign: number): ToeCapCache | null {
  let cache = toeCache.get(body)
  if (!cache) toeCache.set(body, (cache = {}))
  if (cache[sign]) return cache[sign]
  const p = body.anchor,
    ids = new Map<Vector3, number>(),
    box = new Box3()
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] * sign <= 0 || p[i + 1] > 0.098 || p[i + 2] < toePlane - 0.013) continue
    const v = point(p, i / 3)
    ids.set(v, i / 3)
    if (Math.abs(v.z - toePlane) < 0.005) box.expandByPoint(v)
  }
  if (ids.size < 20 || box.isEmpty()) return null
  const center = box.getCenter(new Vector3()),
    size = box.getSize(new Vector3()).multiplyScalar(0.5)
  center.z = toePlane
  const hull = new ConvexHull().setFromPoints([...ids.keys()])
  const faces = hull.faces.map(f => ({
    a: f.edge.head().point,
    b: f.edge.next.head().point,
    c: f.edge.prev.head().point,
    n: f.normal,
    h: f.constant - f.normal.dot(center),
  }))
  if (!faces.length || faces.some(f => f.h < 0)) return null
  // The knit bridges the spaces between the toes. Measure their depth on
  // the reference foot once, so both the drape and shading follow the pose.
  const skin = new BufferGeometry(),
    triangles: number[] = []
  skin.setAttribute('position', new BufferAttribute(p, 3))
  for (let j = 0; j < body.triangles.length; j += 3) {
    const a = body.triangles[j],
      b = body.triangles[j + 1],
      c = body.triangles[j + 2]
    if (sign * p[3 * a] > 0 && p[3 * a + 1] < 0.12 && p[3 * a + 2] > toePlane - 0.025) triangles.push(a, b, c)
  }
  skin.setIndex(triangles)
  const bvh = new MeshBVH(skin),
    closest = {} as HitPointInfo
  const dir = new Vector3(),
    v = new Vector3(),
    w = new Vector3()
  function sample(angle: number, arc: number): ToeCapSample {
    const r = Math.cos(arc)
    dir.set(size.x * Math.cos(angle) * r, size.y * Math.sin(angle) * r, 0.095 * Math.sin(arc))
    let dist = Infinity,
      hit: (typeof faces)[number] | undefined
    for (const face of faces) {
      const dot = dir.dot(face.n)
      if (dot > 0 && face.h < dist * dot) {
        hit = face
        dist = face.h / dot
      }
    }
    v.copy(center).addScaledVector(dir, dist)
    Triangle.getBarycoord(v, hit!.a, hit!.b, hit!.c, w)
    const distance = bvh.closestPointToPoint(v, closest)!.distance
    return [ids.get(hit!.a)!, ids.get(hit!.b)!, ids.get(hit!.c)!, w.y, w.z, false, distance]
  }
  const rings: ToeCapSample[][] = []
  for (let i = 1; i < 34; i++) {
    const arc = (0.5 * Math.PI * i) / 34,
      count = Math.max(10, Math.round(92 * Math.cos(arc)))
    rings.push(Array.from({length: count}, (_, j) => sample((j * tau) / count, arc)))
  }
  const pole = sample(0, Math.PI / 2)
  skin.dispose()
  return (cache[sign] = {center, size, rings, pole})
}

export function anchorSurface(body: FittedBody, patch?: RefinementPatch | null): Float32Array {
  if (!patch) return body.anchor
  const p = new Float32Array(3 * patch.count)
  p.set(body.anchor)
  for (let i = 0, j = 3 * patch.base; i < patch.parents.length; i += 2, j += 3) {
    const a = 3 * patch.parents[i],
      b = 3 * patch.parents[i + 1]
    for (let k = 0; k < 3; k++) p[j + k] = 0.5 * (p[a + k] + p[b + k])
  }
  return p
}

export function shellSettings(item: GarmentItem): FittedShellSettings {
  const band = item.regions.band,
    fit = band.fit,
    c = band.contact
  if (item.type === 'stocking' && fit.highTop && item.side === 'both')
    return {tilt: 0, edge: 0.87, width: 0, ribbon: false, side: 'both'}
  return {
    tilt: (fit.tilt as number | undefined) ?? 0,
    edge: bandEdge((fit.height as number | undefined) ?? 54),
    width: (c.width ?? 25) * 0.001,
    ribbon: item.type === 'ribbon',
    side: item.side ?? 'both',
  }
}

// The neutral surface and the possible sweep of a ribbon are fixed until
// the refinement topology, width or tilt changes. Retain one sweep per mesh.
const sweeps = new WeakMap<FittedBody | RefinementPatch, CutSurfaceSweep>()
function cutSurface(
  body: FittedBody,
  patch: RefinementPatch | null | undefined,
  {ribbon, width, tilt}: FittedShellSettings,
): CutSurfaceSweep {
  const owner = patch ?? body
  const prev = ribbon && sweeps.get(owner)
  if (prev && prev.width === width && prev.tilt === tilt && prev.source === body.anchor) return prev
  const anchor = anchorSurface(body, patch),
    indices = patch?.triangles ?? body.triangles
  const coord = new Float32Array(anchor.length / 3)
  for (let i = 0; i < coord.length; i++)
    coord[i] = bandCoordinate(anchor[3 * i], anchor[3 * i + 1], anchor[3 * i + 2], tilt)
  if (!ribbon) return {anchor, indices, coord}
  const low = bandEdge(0) - width,
    high = bandEdge(100),
    faces: number[] = []
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k],
      b = indices[k + 1],
      c = indices[k + 2]
    if (Math.max(coord[a], coord[b], coord[c]) > low && Math.min(coord[a], coord[b], coord[c]) < high)
      faces.push(a, b, c)
  }
  const sweep: CutSurfaceSweep = {width, tilt, source: body.anchor, anchor, indices: Uint32Array.from(faces), coord}
  sweeps.set(owner, sweep)
  return sweep
}

export function buildShell(
  body: FittedBody,
  patch: RefinementPatch | null | undefined,
  settings: FittedShellSettings,
): FittedShell {
  const {anchor, indices, coord} = cutSurface(body, patch, settings)
  const {tilt, edge, width, ribbon, side} = settings,
    low = edge - width
  const ids: number[] = [],
    next: number[] = [],
    last: number[] = [],
    b: number[] = [],
    c: number[] = [],
    h: number[] = [],
    p: number[] = [],
    toeGap: number[] = [],
    source: number[] = [],
    location = new Map<number, number>()
  const groups: Record<string, number[]> = {band: [], leg: [], heel: [], toe: []}
  const map = new Int32Array(anchor.length / 3).fill(-1)
  const left = side !== 'right',
    right = side !== 'left'
  const caps: Record<number, ToeCapCache | false | null> =
    !ribbon && body.engine === 'epic' ? {1: left && cap(body, 1), '-1': right && cap(body, -1)} : {}
  const rim: Record<number, Set<number>> = {1: new Set(), '-1': new Set()}
  // A weighted point attaches to either the refined body, a pair of earlier
  // shell points, or three supports from the original surface at the toe cap.
  function vertex(a: number, d = a, e = a, v = 0, w = 0, generated = false, distance = 0) {
    const q = generated ? p : anchor,
      i = ids.length
    ids.push(a)
    next.push(d)
    last.push(e)
    b.push(v)
    c.push(w)
    source.push(generated ? 1 : 0)
    toeGap.push(generated ? mix(toeGap[a], toeGap[d], v) : distance)
    for (let j = 0; j < 3; j++) p.push(q[3 * a + j] * (1 - v - w) + q[3 * d + j] * v + q[3 * e + j] * w)
    h.push(bandCoordinate(p[3 * i], p[3 * i + 1], p[3 * i + 2], tilt))
    return i
  }
  function add(i: number) {
    return map[i] === -1 ? (map[i] = vertex(i)) : map[i]
  }
  function split(a: number, d: number, t: number, tag: number) {
    if (t <= 1e-7) return a
    if (t >= 1 - 1e-7) return d
    const key = (Math.min(a, d) * 1e6 + Math.max(a, d)) * 8 + tag
    let i = location.get(key)
    if (i === undefined) {
      i = vertex(a, d, a, t, 0, true)
      location.set(key, i)
    }
    return i
  }
  function cut(poly: number[], level: number, sign: number, tag: number, tipSide = 0) {
    const out: number[] = []
    const scalar = (i: number) => (tag === 4 ? heel(p[3 * i + 1], p[3 * i + 2]) : tipSide ? p[3 * i + 2] : h[i])
    for (let j = 0; j < poly.length; j++) {
      const a = poly[j],
        d = poly[(j + 1) % poly.length]
      const x = sign * (scalar(a) - level),
        y = sign * (scalar(d) - level)
      if (x >= 0) out.push(a)
      if (x >= 0 !== y >= 0) {
        const i = split(a, d, x / (x - y), tag)
        if (i !== a && i !== d) out.push(i)
        if (tipSide) rim[tipSide].add(i)
      }
    }
    return out
  }
  function emit(poly: number[], target: number[]) {
    for (let k = 2; k < poly.length; k++) target.push(poly[0], poly[k - 1], poly[k])
  }
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k],
      d = indices[k + 1],
      e = indices[k + 2]
    const s = anchor[3 * a] > 0 ? 1 : -1
    if (s === 1 ? !left : !right) continue
    const bottom = Math.min(coord[a], coord[d], coord[e]),
      top = Math.max(coord[a], coord[d], coord[e])
    if (bottom >= edge || (ribbon && top <= low)) continue
    // The relaxed hands of the reference rig reach below the high waist.
    if (!width && Math.abs(anchor[3 * a]) > 0.3) continue
    if (caps[s] && anchor[3 * a + 1] < 0.097 && anchor[3 * d + 1] < 0.097 && anchor[3 * e + 1] < 0.097) {
      const lo = Math.min(anchor[3 * a + 2], anchor[3 * d + 2], anchor[3 * e + 2])
      if (lo >= toePlane) continue
      if (Math.max(anchor[3 * a + 2], anchor[3 * d + 2], anchor[3 * e + 2]) > toePlane) {
        emit(cut([add(a), add(d), add(e)], toePlane, -1, 2, s), groups.leg)
        continue
      }
    }
    let poly = [add(a), add(d), add(e)]
    if (top > edge) poly = cut(poly, edge, -1, 0)
    if (width && top > low) emit(bottom < low ? cut(poly, low, 1, 1) : poly, groups.band)
    if (bottom >= low || ribbon) continue
    const y = (anchor[3 * a + 1] + anchor[3 * d + 1] + anchor[3 * e + 1]) / 3
    const z = (anchor[3 * a + 2] + anchor[3 * d + 2] + anchor[3 * e + 2]) / 3
    if (y < 0.095 && z < 0.04) {
      const heelA = heel(anchor[3 * a + 1], anchor[3 * a + 2])
      const heelB = heel(anchor[3 * d + 1], anchor[3 * d + 2])
      const heelC = heel(anchor[3 * e + 1], anchor[3 * e + 2])
      if (Math.max(heelA, heelB, heelC) <= 0) {
        emit(poly, groups.heel)
        continue
      }
      if (Math.min(heelA, heelB, heelC) < 0) {
        emit(cut(poly, 0, -1, 4), groups.heel)
        emit(cut(poly, 0, 1, 4), groups.leg)
        continue
      }
    }
    emit(width && top > low ? cut(poly, low, -1, 1) : poly, groups[y < 0.08 && z > toePlane ? 'toe' : 'leg'])
  }
  for (const s of [1, -1]) {
    const tip = caps[s]
    if (!tip || rim[s].size < 3) continue
    const {center, size} = tip
    let ring = [...rim[s]]
      .map(i => ({
        i,
        t: (1 + Math.atan2((p[3 * i + 1] - center.y) / size.y, (p[3 * i] - center.x) / size.x) / tau) % 1,
      }))
      .sort((a, b) => a.t - b.t)
    // Preserve the actual boundary order, including the occasional backwards
    // angular step on a crease. A sorted list alone can leave tiny cracks.
    const forward = new Map<number, number>()
    for (let i = 0; i < groups.leg.length; i += 3)
      for (let j = 0; j < 3; j++) {
        const a = groups.leg[i + j],
          b = groups.leg[i + ((j + 1) % 3)]
        if (rim[s].has(a) && rim[s].has(b)) forward.set(b, a)
      }
    const byId = new Map(ring.map(v => [v.i, v])),
      ordered: typeof ring = []
    for (let id = ring[0].i; byId.has(id); id = forward.get(id)!) {
      ordered.push(byId.get(id)!)
      byId.delete(id)
    }
    if (ordered.length === ring.length) ring = ordered
    for (const row of tip.rings) {
      const r = row.map((entry, j) => ({i: vertex(...entry), t: j / row.length}))
      let i = 0,
        j = 0
      while (i < ring.length || j < r.length) {
        const a = ring[i % ring.length].i,
          d = r[j % r.length].i
        const t = i === ring.length - 1 ? 1 : (ring[i + 1]?.t ?? Infinity)
        const u = j === r.length - 1 ? 1 : (r[j + 1]?.t ?? Infinity)
        if (t <= u) groups.toe.push(a, ring[++i % ring.length].i, d)
        else groups.toe.push(a, r[++j % r.length].i, d)
      }
      ring = r
    }
    const pole = vertex(...tip.pole)
    for (let i = 0; i < ring.length; i++) groups.toe.push(ring[i].i, ring[(i + 1) % ring.length].i, pole)
  }
  // Add stitch samples to coarse calf/thigh triangles. A shared split decision
  // keeps the boundary between the two materials watertight.
  function refine(faces: number[]) {
    const out: number[] = []
    for (let k = 0; k < faces.length; k += 3) {
      let a = faces[k],
        d = faces[k + 1],
        e = faces[k + 2]
      function mid(x: number, y: number) {
        if (
          (p[x * 3] - p[y * 3]) ** 2 + (p[x * 3 + 1] - p[y * 3 + 1]) ** 2 + (p[x * 3 + 2] - p[y * 3 + 2]) ** 2 <
          0.0095 ** 2
        )
          return -1
        return split(x, y, 0.5, 3)
      }
      let x = mid(a, d),
        y = mid(d, e),
        z = mid(e, a)
      if (x === -1 && y === -1 && z === -1) {
        out.push(a, d, e)
        continue
      }
      if (x !== -1 && y !== -1 && z !== -1) {
        out.push(a, x, z, x, d, y, z, y, e, x, y, z)
        continue
      }
      while (x === -1 || z !== -1) {
        ;[a, d, e] = [d, e, a]
        ;[x, y, z] = [y, z, x]
      }
      if (y === -1) out.push(a, x, e, x, d, e)
      else out.push(a, x, e, x, d, y, x, y, e)
    }
    return out
  }
  if (!ribbon) for (const k of Object.keys(groups)) groups[k] = refine(groups[k])
  const count = ids.length
  const keys = Object.keys(groups).filter(k => groups[k].length)
  const faces: number[] = [],
    part = new Uint8Array(count),
    wrap = new Map<number, number>(),
    u: number[] = [],
    v: number[] = []
  const geometry = new BufferGeometry()
  // Continuous material coordinates on the leg, bending around the instep.
  // A single duplicated row of UVs at the back seam avoids a mirrored stripe.
  for (let i = 0; i < count; i++) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2]
    const foot = 1 - smooth(0.033, 0.148, y)
    const xc = 0.13 - 0.03 * smooth(0.24, 0.48, y) + foot * 0.026
    const zc = -0.004 + 0.038 * smooth(0.31, 0.52, y)
    const a = Math.atan2(x - Math.sign(x) * xc, mix(z - zc, (y - 0.022) * 1.9, foot))
    // Ease into a flat grain across the toe instead of radially pinching
    // yarns into a single point. Keep the UV closure under the sole.
    const capWeight = foot * smooth(0.066, 0.149, z)
    const dx = x - Math.sign(x) * xc
    const grain = (Math.abs(dx) * 1.12) / 0.36
    const sole = 1 - smooth(-0.001, 0.004, y)
    u[i] = mix(a / tau, Math.sign(dx) * mix(grain, 0.5 - grain, sole), capWeight)
    v[i] = y - foot * (z + 0.042)
  }
  for (const [k, name] of keys.entries()) {
    const f = groups[name]
    geometry.addGroup(faces.length, f.length, k)
    for (let j = 0; j < f.length; j += 3) {
      const a = f[j],
        b = f[j + 1],
        c = f[j + 2]
      const seam = Math.max(u[a], u[b], u[c]) - Math.min(u[a], u[b], u[c]) > 0.5
      for (let n = j; n < j + 3; n++) {
        const q = f[n]
        part[q] = k
        if (seam && u[q] < 0) {
          if (!wrap.has(q)) wrap.set(q, count + wrap.size)
          faces.push(wrap.get(q)!)
        } else faces.push(q)
      }
    }
  }
  const total = count + wrap.size,
    baseVertex = Uint32Array.from({length: total}, (_, i) => i)
  for (const [q, i] of wrap) {
    baseVertex[i] = q
    u[i] = u[q] + 1
    v[i] = v[q]
  }
  const attrs = {} as FittedShellAttrs
  for (const [name, size] of Object.entries({
    position: 3,
    normal: 3,
    strain: 1,
    damage: 1,
    contact: 1,
    lift: 1,
    occlusion: 1,
    uv: 2,
  })) {
    const arr = ((attrs as unknown as Record<string, Float32Array>)[name] = new Float32Array(total * size))
    geometry.setAttribute(
      name,
      new BufferAttribute(arr, size).setUsage(name === 'uv' ? StaticDrawUsage : DynamicDrawUsage),
    )
  }
  for (let i = 0; i < total; i++) {
    attrs.uv[2 * i] = u[i] * 0.36
    attrs.uv[2 * i + 1] = v[i]
  }
  if (!ribbon) {
    attrs.waleStrain = new Float32Array(total)
    geometry.setAttribute('waleStrain', new BufferAttribute(attrs.waleStrain, 1).setUsage(DynamicDrawUsage))
  }
  const ankleRest = new Float32Array(total * 3)
  const ankle = new Float32Array(total),
    footBlend = new Float32Array(total),
    edgeDistance = new Float32Array(total)
  const toeClearance = new Float32Array(total),
    tip = new Float32Array(count)
  for (let i = 0; i < total; i++) {
    const a = baseVertex[i],
      y = p[a * 3 + 1],
      z = p[a * 3 + 2]
    // Rest millimetres about the ankle, independent of stretched toe UVs.
    // Signed height keeps the two gathers distinct through posing and seams.
    const x = p[a * 3],
      side = Math.sign(x)
    ankleRest[3 * i] = x * 1000 - side * 130
    ankleRest[3 * i + 1] = side * y * 1000
    ankleRest[3 * i + 2] = z * 1000 + 4
    ankle[i] = 1 - smooth(0.055, 0.13, y)
    const margin = y < 0.097 && z > 0.06 ? (z - toePlane) * 0.25 : -0.053 * heel(y, z)
    footBlend[i] = 2 * smooth(-0.007, 0.007, margin) - 1
    edgeDistance[i] = Math.min(Math.abs(h[a] - edge), Math.abs(h[a] - low))
    if (!ribbon && y < 0.097 && z > toePlane) {
      const blend = smooth(toePlane, toePlane + 0.027, z)
      const sag = mix(0.96 * toeGap[a], Math.min(0.00075, 0.18 * Math.max(0, toeGap[a] - 0.001)), blend)
      tip[a] = 0.0006 * blend - sag
      toeClearance[i] = Math.max(0, toeGap[a] - sag)
    }
  }
  geometry.setAttribute('ankleRest', new BufferAttribute(ankleRest, 3))
  geometry.setAttribute('foot', new BufferAttribute(ankle, 1))
  geometry.setAttribute('footBlend', new BufferAttribute(footBlend, 1))
  geometry.setAttribute('edgeDistance', new BufferAttribute(edgeDistance, 1))
  geometry.setAttribute('toeClearance', new BufferAttribute(toeClearance, 1))
  geometry.setIndex(faces)
  const restFaces = geometry.index!.array.slice() as IndexArray
  // Both sides of the transition share the same continuous yarn. Average
  // shading normals at the junction, where the density of stitches changes
  // abruptly from the body mesh to the knitted cap. Leave positions intact.
  const edges: number[] = [],
    junction: number[] = []
  const nearToe = (i: number) => p[3 * i + 1] < 0.097 && Math.abs(p[3 * i + 2] - toePlane) < 0.021
  if (!ribbon) for (let i = 0; i < count; i++) if (nearToe(i)) junction.push(i * 3)
  if (junction.length)
    for (let j = 0; j < faces.length; j += 3)
      for (let k = 0; k < 3; k++) {
        const a = baseVertex[faces[j + k]],
          d = baseVertex[faces[j + ((k + 1) % 3)]]
        if (nearToe(a)) edges.push(3 * a, 3 * d)
      }
  const neighbors = Uint32Array.from(edges),
    junctionIds = Uint32Array.from(junction)
  const totalNormal = junction.length ? new Float32Array(count * 3) : null
  function blendJunction(n: Float32Array) {
    if (!totalNormal) return
    for (let pass = 0; pass < 3; pass++) {
      for (const a of junctionIds) {
        totalNormal[a] = n[a]
        totalNormal[a + 1] = n[a + 1]
        totalNormal[a + 2] = n[a + 2]
      }
      for (let j = 0; j < neighbors.length; j += 2) {
        const a = neighbors[j],
          b = neighbors[j + 1]
        totalNormal[a] += n[b]
        totalNormal[a + 1] += n[b + 1]
        totalNormal[a + 2] += n[b + 2]
      }
      for (const a of junctionIds) {
        const x = totalNormal[a],
          y = totalNormal[a + 1],
          z = totalNormal[a + 2]
        const w = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
        n[a] = x * w
        n[a + 1] = y * w
        n[a + 2] = z * w
      }
    }
    for (const [a, b] of wrap)
      if (nearToe(a)) {
        n[3 * b] = n[3 * a]
        n[3 * b + 1] = n[3 * a + 1]
        n[3 * b + 2] = n[3 * a + 2]
      }
  }
  const ref = Float32Array.from(p),
    primary = Uint32Array.from(ids),
    other = Uint32Array.from(next),
    third = Uint32Array.from(last)
  const wB = Float32Array.from(b),
    wC = Float32Array.from(c),
    derived = Uint8Array.from(source)
  const origin = new Float32Array(total * 3),
    normal = new Float32Array(total * 3)
  function fitRest(
    rest?: NumericArray | null,
    base: Float32Array = new Float32Array(ref.length),
    scratch?: Float32Array | null,
  ): Float32Array {
    if (!rest) return ref
    const original = patch ? (scratch ?? new Float32Array(anchor.length)) : rest
    if (patch) {
      ;(original as Float32Array).set(rest)
      for (let j = 0, k = rest.length; j < patch.parents.length; j += 2, k += 3) {
        const a = patch.parents[j] * 3,
          b = patch.parents[j + 1] * 3
        for (let c = 0; c < 3; c++) (original as Float32Array)[k + c] = (original[a + c] + original[b + c]) * 0.5
      }
    }
    for (let i = 0; i < count; i++) {
      const q = derived[i] ? base : original
      const a = primary[i] * 3,
        b = other[i] * 3,
        c = third[i] * 3
      const y = wB[i],
        z = wC[i],
        x = 1 - y - z
      for (let j = 0; j < 3; j++) base[3 * i + j] = x * q[a + j] + y * q[b + j] + z * q[c + j]
    }
    return base
  }
  // During posing the unrefined body moves under the knit. Follow its
  // existing stitch anchors without touching the fitted buffers or pins.
  function posePreview({left, right}: {left: number; right: number}): FittedPosePreview {
    const scratch = patch ? new Float32Array(anchor.length) : null
    const bridges: Record<number, ToeEnvelopeFn | null | undefined> = {}
    let knitNormals: Float32Array | undefined, welded: IndexArray | undefined
    const gap = new Float32Array(count)
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      let offset = 0
      for (let j = k; j < k + 3; j++) offset += (attrs.position[j] - origin[j]) * normal[j]
      gap[i] = Math.max(offset, (ref[k] > 0 ? left : right) + tip[i], 0.001)
    }
    return (frame: FittedFrame, out: Float32Array, shade: Float32Array) => {
      fitRest(frame.positions, out, scratch)
      fitRest(frame.normals, shade, scratch)
      for (let i = 0, k = 0; i < count; i++, k += 3) {
        const length = Math.sqrt(shade[k] ** 2 + shade[k + 1] ** 2 + shade[k + 2] ** 2) || 1
        for (let j = k; j < k + 3; j++) out[j] += gap[i] * (shade[j] /= length)
      }
      // The lift preview bypasses fitted.update. Rebuild just the moving
      // toe bridge in preview buffers and ease back onto the saved knit.
      const sign = frame.airToeSide === 'left' ? 1 : frame.airToeSide === 'right' ? -1 : 0
      const offset = sign > 0 ? left : right
      const amount = smooth(0, 0.68, frame.airToeAmount ?? 1)
      if (frame.airToes && sign && !ribbon && offset && amount) {
        const bridge = (bridges[sign] ??= toeEnvelope(body, {ref, count, attrs}, sign))
        bridge?.(frame.positions, offset, out, amount)
        knitNormals ??= new Float32Array(shade.length)
        welded ??= (geometry.index!.array as IndexArray).map(i => baseVertex[i])
        normals(out, welded, knitNormals)
        for (let k = 0; k < count * 3; k += 3) {
          if (ref[k] * sign <= 0 || ref[k + 1] > 0.097 || ref[k + 2] < toePlane - 0.031) continue
          const w = amount * smooth(toePlane - 0.031, toePlane, ref[k + 2])
          for (let j = k; j < k + 3; j++) shade[j] += w * (knitNormals[j] - shade[j])
        }
      }
      for (const [a, b] of wrap)
        for (let j = 0; j < 3; j++) {
          out[3 * b + j] = out[3 * a + j]
          shade[3 * b + j] = shade[3 * a + j]
        }
    }
  }
  // The dynamics system writes into shared buffers. Track the actual support
  // samples, so an unrelated moving accessory does not invalidate the knit.
  const needed = new Set<number>()
  for (let i = 0; i < count; i++)
    if (!derived[i]) {
      needed.add(primary[i])
      needed.add(other[i])
      needed.add(third[i])
    }
  const samples = Uint32Array.from(needed),
    snapshot = new Float32Array(samples.length * 6)
  function moved(frame: FittedFrame): boolean {
    const {positions: p, normals: n} = frame.refinement ?? frame
    let changed = false
    for (let i = 0, j = 0; i < samples.length; i++, j += 6) {
      const k = samples[i] * 3
      if (
        !changed &&
        snapshot[j] === p[k] &&
        snapshot[j + 1] === p[k + 1] &&
        snapshot[j + 2] === p[k + 2] &&
        snapshot[j + 3] === n[k] &&
        snapshot[j + 4] === n[k + 1] &&
        snapshot[j + 5] === n[k + 2]
      )
        continue
      changed = true
      snapshot[j] = p[k]
      snapshot[j + 1] = p[k + 1]
      snapshot[j + 2] = p[k + 2]
      snapshot[j + 3] = n[k]
      snapshot[j + 4] = n[k + 1]
      snapshot[j + 5] = n[k + 2]
    }
    return changed
  }
  function project(frame: FittedFrame): void {
    const surface = frame.refinement ?? frame
    const p = surface.positions,
      n = surface.normals
    for (let i = 0; i < count; i++) {
      const q = derived[i] ? origin : p,
        g = derived[i] ? normal : n
      const a = primary[i] * 3,
        b = other[i] * 3,
        c = third[i] * 3
      const y = wB[i],
        z = wC[i],
        x = 1 - y - z
      for (let j = 0; j < 3; j++) {
        origin[3 * i + j] = x * q[a + j] + y * q[b + j] + z * q[c + j]
        normal[3 * i + j] = x * g[a + j] + y * g[b + j] + z * g[c + j]
      }
      const k = 3 * i,
        l = Math.sqrt(normal[k] ** 2 + normal[k + 1] ** 2 + normal[k + 2] ** 2) || 1
      normal[k] /= l
      normal[k + 1] /= l
      normal[k + 2] /= l
    }
  }
  return {
    keys,
    part,
    ref,
    count,
    geometry,
    attrs,
    baseVertex,
    restFaces,
    normal,
    origin,
    project,
    moved,
    fitRest,
    tip,
    posePreview,
    // Only the unrefined shell addresses the original welded body directly.
    support: patch ? null : {primary, other, third, wB, wC, derived},
    h: Float32Array.from(h),
    wrap,
    settings,
    blendJunction,
  }
}
