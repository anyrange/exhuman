import {Vector3} from 'three'
import type {BufferAttribute} from 'three'
import type {BedFace, BedHeight, BedHit, BedSupport, FoldAnchor, RimPoint} from '../types/hands.ts'

// Store only triangles incident to the nail mask. A curled neighboring
// digit must never become a supporting surface for this plate.
export function bedTriangles(body: {triangles?: ArrayLike<number> | null}, maps: BedSupport[]): void {
  if (!body.triangles) return
  const index = new Map<number, BedSupport>(),
    pad = new Map<number, BedSupport>()
  for (const map of maps) {
    map.faces = []
    for (const i of map.mask) index.set(i, map)
    // A translated plate may reach the skin outside the nail mask.
    // The supporting triangles must still belong to this distal joint.
    map.padFaces = []
    for (const i of map.pad ?? []) pad.set(i, map)
  }
  const tri = body.triangles
  for (let k = 0; k < tri.length; k += 3) {
    const a = tri[k],
      b = tri[k + 1],
      c = tri[k + 2]
    const map = index.get(a) ?? index.get(b) ?? index.get(c)
    if (map) map.faces!.push(a, b, c)
    const owner = map ?? pad.get(a) ?? pad.get(b) ?? pad.get(c)
    if (owner) owner.padFaces!.push(a, b, c)
  }
}

// The quadratic fit gives a smooth crown but can miss the shoulder of
// the nail by several tenths of a millimetre. Project onto the fitted
// triangles along the bed normal, once per rebuild in the neutral pose.
export function bedHeight(
  faces: ArrayLike<number> | null | undefined,
  positions: ArrayLike<number>,
  origin: Vector3,
  x: Vector3,
  y: Vector3,
  z: Vector3,
  samples?: Vector3[],
): BedHeight | null {
  if (!faces?.length) return null
  const local = new Map<number, Vector3>()
  // The same surface is sampled at every shoulder, fold and crown
  // point. Bin in the bed's XY frame, retaining exact ray intersections.
  const stride = 16,
    bins = Array.from({length: stride * stride}, (): BedFace[] => [])
  const cell = (x: number) => Math.min(stride - 1, Math.max(0, Math.floor(x / 0.0015) + stride / 2))
  function point(i: number) {
    let p = local.get(i)
    if (!p) {
      const v = new Vector3().fromArray(positions, i * 3).sub(origin)
      p = new Vector3(v.dot(x), v.dot(y), v.dot(z))
      local.set(i, p)
      samples?.push(p)
    }
    return p
  }
  for (let i = 0; i < faces.length; i += 3) {
    const a = point(faces[i]),
      b = point(faces[i + 1]),
      c = point(faces[i + 2])
    const u = b.clone().sub(a),
      v = c.clone().sub(a)
    const det = u.x * v.y - v.x * u.y
    if (Math.abs(det) <= 1e-12) continue
    const x0 = cell(Math.min(a.x, b.x, c.x)),
      x1 = cell(Math.max(a.x, b.x, c.x))
    const y0 = cell(Math.min(a.y, b.y, c.y)),
      y1 = cell(Math.max(a.y, b.y, c.y))
    const face = {a, u, v, det, offset: i}
    for (let j = y0; j <= y1; j++) for (let k = x0; k <= x1; k++) bins[j * stride + k].push(face)
  }
  return (s: number, t: number, hit?: BedHit) => {
    let h = -Infinity
    for (const {a, u, v, det, offset} of bins[cell(t) * stride + cell(s)]) {
      const dx = s - a.x,
        dy = t - a.y
      const l = (dx * v.y - dy * v.x) / det,
        m = (dy * u.x - dx * u.y) / det
      if (l < -1e-7 || m < -1e-7 || l + m > 1.0000001) continue
      const z = a.z + l * u.z + m * v.z
      if (z <= h) continue
      h = z
      if (hit) {
        hit.i = 3 * faces[offset]
        hit.j = 3 * faces[offset + 1]
        hit.k = 3 * faces[offset + 2]
      }
    }
    return h
  }
}

// Cache one supporting triangle under each section of the living fold.
// In pose, intersect its tangent plane with the same local ray. A pad
// can pull away from the rigid nail by a fraction of a millimetre. Only
// tuck the soft rim inward on that side, never lift it above the enamel.
// Coordinates are metres. Clamp the correction on edge-on triangles.
export function fitLivingFold(
  height: BedHeight | null | undefined,
  rows: number[],
  count: number,
  position: BufferAttribute,
): ((p: ArrayLike<number>, m: ArrayLike<number>) => void) | undefined {
  if (!height || !rows.length) return
  const anchors: FoldAnchor[] = [],
    source = position.array.slice()
  for (let j = 0; j < count; j++) {
    const index = 3 * (rows[3] + j),
      x = source[index],
      y = source[index + 1]
    const a = {x, y, column: j, last: 0} as FoldAnchor
    a.z = height(x, y, a)
    if (Number.isFinite(a.z)) anchors.push(a)
  }
  const u = new Vector3(),
    v = new Vector3(),
    normal = new Vector3(),
    offset = new Vector3()
  return (p: ArrayLike<number>, m: ArrayLike<number>) => {
    let dirty = false
    for (const a of anchors) {
      const {x, y, z, i, j, k} = a
      offset.fromArray(p, i)
      u.fromArray(p, j).sub(offset)
      v.fromArray(p, k).sub(offset)
      normal.crossVectors(u, v).normalize()
      const facing = normal.x * m[8] + normal.y * m[9] + normal.z * m[10]
      offset.x -= m[12] + m[0] * x + m[4] * y + m[8] * z
      offset.y -= m[13] + m[1] * x + m[5] * y + m[9] * z
      offset.z -= m[14] + m[2] * x + m[6] * y + m[10] * z
      const motion = (normal.dot(offset) * Math.sign(facing)) / Math.max(0.27, Math.abs(facing))
      const tuck = Math.max(-0.00145, Math.min(0, motion + 0.000012))
      if (Math.abs(tuck - a.last) < 1e-7) continue
      a.last = tuck
      for (const row of rows) {
        const id = 3 * (row + a.column) + 2
        position.array[id] = source[id] + tuck
      }
      dirty = true
    }
    if (dirty) position.needsUpdate = true
  }
}

function smoothRing(values: number[], passes: number) {
  const n = values.length
  for (let j = 0; j < passes; j++) {
    const ring = values
    values = ring.map((v, i) => (2 * v + ring[(i + 1) % n] + ring[(i + n - 1) % n]) * 0.25)
  }
  return values
}

// The fitted crown can overhang a steeply curved pad, especially on
// narrow toes. Draw unsupported shoulders inward by at most 0.8 mm,
// then fit height in both directions. The authored free edge is added
// afterwards, so extending the nail never pulls it down into the toe.
export function fitBedRim(
  profile: number[][],
  point: (i: number, scale: number) => RimPoint,
  height: BedHeight | null | undefined,
): {scale: number; lift: number}[] | undefined {
  if (!height) return
  const gap = ({x, y, h, free}: RimPoint) => h - height(x, y) - (0.00017 + 0.00026 * free)
  const scale = smoothRing(
    profile.map((_, i) => {
      const p = point(i, 1)
      const inset = Math.min(0.0008, Math.max(0, gap(p) - 0.00016) * 0.68)
      return 1 - Math.min(0.2, inset / Math.max(0.0001, Math.hypot(p.x, p.y)))
    }),
    2,
  )
  // Share one length across the cut edge. Independent radial fits
  // would scallop a square tip over irregular triangles.
  const front = scale.filter((_, i) => profile[i][1] > 0.78)
  const length = front.length ? front.reduce((a, b) => a + b, 0) / front.length : 1
  for (const [i, [, sy]] of profile.entries()) {
    scale[i] += (length - scale[i]) * Math.min(1, Math.max(0, (sy - 0.29) * 2.1))
  }
  const depth = scale.map((v, i) => Math.max(-0.0014, Math.min(0.0006, -gap(point(i, v)))))
  const lift = smoothRing(depth, 2),
    frontLift = smoothRing(lift, 3)
  return scale.map((v, i) => {
    const free = Math.min(1, Math.max(0, (profile[i][1] - 0.36) * 2.3))
    const contact = Math.max(lift[i], depth[i] - 0.00006)
    return {scale: v, lift: contact + free * (frontLift[i] - contact)}
  })
}

// A peak in the original bed can fall strictly inside a new triangle.
// Test both meshes' samples and lift the plate as one piece so a corner
// of the old skin cannot show as a dark speck through the enamel.
export function clearBed(
  vertices: ArrayLike<number>,
  faces: ArrayLike<number>,
  height: BedHeight | null | undefined,
  samples: Iterable<{x: number; y: number; z: number}>,
): number {
  if (!height) return 0
  const top = bedHeight(
    faces,
    vertices,
    new Vector3(),
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
  )
  let clearance = Infinity
  for (const {x, y, z} of samples) {
    const h = top!(x, y)
    if (Number.isFinite(h)) clearance = Math.min(clearance, h - z)
  }
  for (let i = 0; i < vertices.length; i += 3) {
    clearance = Math.min(clearance, vertices[i + 2] - height(vertices[i], vertices[i + 1]))
  }
  // Allow for small changes to the live pad after contact resolution.
  // Flat arch settings may need more than one plate thickness of lift.
  return Math.max(0, Math.min(0.001, 0.0001 - clearance))
}
