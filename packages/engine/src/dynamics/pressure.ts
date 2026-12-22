import {Vector3} from 'three'
import {at, clamp, smooth, segments, segmentFrame, zone} from './contact.ts'
import {createPatch, reconstruct, finishPatch, refreshContactNormals} from './refine.ts'
import {createLoadFields, createPressurePreview} from './loads.ts'
import type {Topology} from '../types/geometry.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {
  BandResult,
  BandTool,
  ContactField,
  ContactFrame,
  DynamicsBody,
  DynamicsIds,
  DynamicsRegions,
  DynamicsTools,
  PressureReport,
  PressureSolver,
  ProbeResult,
  ProbeTool,
  ZoneSoftness,
} from '../types/posing.ts'

const vec = () => new Vector3()
const tau = 2 * Math.PI
export const ringSteps = 144
const nextSegment: Record<string, string> = {thigh: 'calf', calf: 'thigh', upperarm: 'forearm', forearm: 'upperarm'}
const fade = (d: number, inner: number, outer: number) => 1 - smooth((d - inner) / (outer - inner))

// All coordinates in the contact fields are metres. Interpolate the frame
// through knees and elbows so crossing the joint doesn't flip the plane.
function band(
  frame: ContactFrame,
  ids: DynamicsIds,
  regions: DynamicsRegions,
  tool: BandTool,
  compliance: number,
): ContactField & {result: BandResult} {
  const {key, t, width, depth, tilt = 0} = tool
  const {start, axis, length} = segmentFrame(key, ids, frame.joints)
  const center = start.addScaledVector(axis, t * length)
  const [part, side] = key.split('_'),
    kind = zone(segments[key][0])
  let support = 1
  if (nextSegment[part]) {
    const adjacent = segmentFrame(nextSegment[part] + '_' + side, ids, frame.joints)
    const d = (part === 'thigh' || part === 'upperarm' ? 1 - t : t) * length
    axis.lerp(adjacent.axis, 0.5 * fade(d, 0, 0.075)).normalize()
    support -= 0.32 * fade(d, 0.012, 0.065)
  }
  const u = vec().set(0, 0, 1).cross(axis)
  if (u.lengthSq() < 0.02) u.set(1, 0, 0).cross(axis)
  u.normalize()
  axis.applyAxisAngle(u, (tilt * Math.PI) / 180)
  const v = axis.clone().cross(u),
    digit = kind === 'hands' && part !== 'palm'
  const radius = {
    torso: key === 'neck' ? 0.104 : 0.245,
    arms: 0.113,
    legs: 0.17,
    feet: 0.136,
    hands: digit ? 0.028 : 0.103,
  }[kind]
  // Width is the full band in millimetres, including for the 6 mm ring.
  const half = Math.min(Math.max(0.003, width * 0.0005), radius * 0.55)
  const limit = depth * 0.001 * compliance * support
  const delta = vec(),
    loop = new Float32Array(3 * ringSteps),
    result = {center, loop, peak: 0}
  const radii = new Float32Array(ringSteps),
    weights = new Float32Array(ringSteps)
  const points: number[] = []
  for (const i of regions[kind]) {
    if ((side && ids.side[i] !== side) || (digit && ids.digit[i] !== part)) continue
    delta.fromArray(frame.positions, 3 * i).sub(center)
    const h = delta.dot(axis)
    if (Math.abs(h) > half * 3.5 + 0.022) continue
    if (delta.addScaledVector(axis, -h).lengthSq() < radius * radius) points.push(i)
  }
  function falloff(p: Float32Array, k: number): number {
    const d = Math.abs(delta.fromArray(p, k).sub(center).dot(axis))
    return fade(d, half * 1.7, half * 3.5 + 0.018)
  }
  function apply(p: Float32Array, k: number): number {
    delta.fromArray(p, k).sub(center)
    const h = delta.dot(axis),
      x = Math.abs(h) / half
    const r = delta.addScaledVector(axis, -h).length()
    if (r < 0.001) return 0
    // A finite-width contact bed, eased shoulders, then a small return
    // bulge. Both the value and slope reach zero at the outer boundary.
    const bed = fade(x, 0.22, 1.67)
    const shoulder = smooth((x - 0.78) / 1.14) * fade(x, 1.92, 3.45)
    const amount = Math.min(limit, r * 0.105, half * 0.62) * (bed - 0.14 * shoulder)
    const s = amount / r
    p[k] -= delta.x * s
    p[k + 1] -= delta.y * s
    p[k + 2] -= delta.z * s
    result.peak = Math.max(result.peak, amount)
    // Continuous axial and angular weights avoid jumping between rows
    // when the ring passes an edge. Follow the displaced radius.
    const f = fade(Math.abs(h), 0, Math.max(0.008, half * 0.68))
    if (f > 0) {
      const bin = (Math.atan2(delta.dot(v), delta.dot(u)) / tau + 1) * ringSteps
      const a = Math.floor(bin)
      for (let j = a - 1; j <= a + 2; j++) {
        const id = j % ringSteps,
          w = f * fade(Math.abs(j - bin), 0, 2)
        radii[id] += w * (r - amount)
        weights[id] += w
      }
    }
    return clamp(amount / 0.003)
  }
  function finish(): void {
    const populated: number[] = []
    for (let i = 0; i < ringSteps; i++)
      if (weights[i] > 1e-5) {
        radii[i] /= weights[i]
        populated.push(i)
      }
    for (let q = 0; q < populated.length; q++) {
      const a = populated[q],
        b = populated[q + 1] ?? populated[0] + ringSteps
      for (let j = a + 1; j < b; j++)
        radii[j % ringSteps] = radii[a] + ((radii[b % ringSteps] - radii[a]) * (j - a)) / (b - a)
    }
    for (let j = 0; j < ringSteps; j++) {
      const a = (j * tau) / ringSteps
      const r =
        (populated.length
          ? (radii[(j + ringSteps - 1) % ringSteps] + 2 * radii[j] + radii[(j + 1) % ringSteps]) * 0.25
          : radius * 0.5) + 0.00065
      delta
        .copy(center)
        .addScaledVector(u, r * Math.cos(a))
        .addScaledVector(v, r * Math.sin(a))
        .toArray(loop, 3 * j)
    }
  }
  return {points, apply, falloff, finish, result, limit}
}

function probeField(
  frame: Pick<EpicFrame, 'positions' | 'normals'>,
  topology: Topology,
  tool: ProbeTool,
  compliance: number,
): ContactField & {result: ProbeResult} {
  const base = at(frame.positions, tool.vertex),
    n = at(frame.normals, tool.vertex).normalize()
  const radius = tool.radius * 0.001,
    depth = Math.min(radius * 0.48, tool.depth * 0.001 * compliance)
  const center = base.clone().addScaledVector(n, radius - depth)
  const seen = new Set([tool.vertex]),
    todo = [tool.vertex],
    delta = vec(),
    points: number[] = []
  // Traverse the material surface. A nearby folded limb stays separate.
  while (todo.length) {
    const i = todo.pop()!
    if (delta.fromArray(frame.positions, 3 * i).distanceTo(base) > radius * 2.4 + 0.018) continue
    points.push(i)
    for (let k = topology.offsets[i]; k < topology.offsets[i + 1]; k++) {
      const j = topology.neighbors[k]
      if (!seen.has(j)) {
        seen.add(j)
        todo.push(j)
      }
    }
  }
  function falloff(p: Float32Array, k: number): number {
    return fade(delta.fromArray(p, k).distanceTo(base), radius * 1.2, radius * 2.4 + 0.018)
  }
  function apply(p: Float32Array, k: number): number {
    delta.fromArray(p, k).sub(base)
    const dist = delta.length(),
      height = delta.dot(n)
    const sq = Math.max(0, dist * dist - height * height)
    const overlap = sq < radius * radius ? height + Math.sqrt(radius * radius - sq) - radius + depth : 0
    const profile = Math.exp(-2.8 * (dist / radius) ** 2) - 0.23 * Math.exp(-0.7 * (dist / radius) ** 2)
    const d =
      Math.min(depth * 1.3, Math.max((depth * profile) / 0.77, overlap > 0 ? overlap : -Infinity)) *
      smooth((height / radius + 1.2) * 1.3) *
      fade(dist, radius * 1.8, radius * 2.4)
    p[k] -= d * n.x
    p[k + 1] -= d * n.y
    p[k + 2] -= d * n.z
    return clamp(d / 0.008)
  }
  return {points, apply, falloff, limit: depth, result: {center, radius, peak: depth}}
}

function cuffField(
  body: Pick<DynamicsBody, 'anchor'>,
  frame: ContactFrame,
  ids: DynamicsIds,
  regions: DynamicsRegions,
  side: string,
  level: number,
  compliance: number,
): ContactField & {coordinate(i: number): number} {
  const origin = at(frame.joints, ids['thigh_' + side] as number),
    axis = at(frame.joints, ids['calf_' + side] as number)
      .sub(origin)
      .normalize()
  const limit = 0.0026 * compliance,
    delta = vec()
  // Preserve the material coordinate of the studio's 25 mm stocking welt.
  const coordinate = (i: number) => body.anchor[i * 3 + 1] + 0.042 * (Math.abs(body.anchor[i * 3]) - 0.106) - level
  const points = regions.legs.filter(i => ids.side[i] === side && Math.abs(coordinate(i)) < 0.08)
  function apply(p: Float32Array, k: number, y: number): number {
    const d =
      limit *
      (Math.exp(-0.5 * (y / 0.011) ** 2) - 0.4 * Math.exp(-0.5 * (y / 0.0275) ** 2)) *
      fade(Math.abs(y), 0.05, 0.074)
    delta.fromArray(p, k).sub(origin)
    delta.addScaledVector(axis, -delta.dot(axis)).normalize()
    p[k] -= d * delta.x
    p[k + 1] -= d * delta.y
    p[k + 2] -= d * delta.z
    return clamp(d / 0.004)
  }
  return {
    points,
    coordinate,
    limit,
    apply,
    falloff: (p: Float32Array, k: number) => fade(Math.abs(coordinate(k / 3)), 0.025, 0.075),
  }
}

// Build the union once, then evaluate contact at the new samples. The
// result is shared by the editor and the headless animation baker.
export function createPressure(
  body: DynamicsBody,
  ids: DynamicsIds,
  regions: DynamicsRegions,
  model?: Pick<EpicFrame, 'restPositions'> | null,
): PressureSolver {
  const n = body.anchor.length / 3,
    patch = createPatch(body)
  const garments = createLoadFields(body, ids, regions, model)
  const preview = createPressurePreview()
  const mask = new Uint8Array(n),
    weights = new Float32Array(n)
  let member = new Uint8Array(n),
    coord = new Float32Array(n),
    contact = new Float32Array(n)
  function solve(
    frame: EpicFrame,
    tools: DynamicsTools,
    softness: ZoneSoftness,
    pressure: Float32Array,
  ): PressureReport {
    const fields = garments.build(tools, softness),
      p = frame.positions
    const worn = fields.length
    if (fields.length) frame.garmentPressure = fields.map(f => f.result)
    if (tools.cuff != null && softness('legs') > 0)
      for (const side of ['l', 'r'])
        fields.push(cuffField(body, frame, ids, regions, side, tools.cuff, softness('legs')))
    const ring = tools.ring && band(frame, ids, regions, tools.ring, softness(zone(segments[tools.ring.key][0])))
    const probe = tools.probe && probeField(frame, body.topology, tools.probe, softness(ids.zone[tools.probe.vertex]))
    if (ring) fields.push(ring)
    if (probe) fields.push(probe)
    if (!fields.length) return {bands: []}
    weights.fill(0)
    mask.fill(0)
    let refine = false,
      broad = false
    for (const f of fields)
      if (f.limit > 0) {
        if (f.refine === false) {
          broad = true
          continue
        }
        if (f.support) for (const i of f.support) mask[i] = 1
        for (const i of f.points) {
          mask[i] = 1
          refine = true
          weights[i] = Math.max(weights[i], f.falloff(p, 3 * i) * clamp(f.limit / 0.001))
        }
      }
    const region = refine ? patch(mask) : null
    // Broad loads can still touch the floor and need updated surface
    // normals. Keep their footprint out of the subdivision cache key.
    if (broad) for (const f of fields) if (f.refine === false) for (const i of f.points) mask[i] = 1
    if (region) {
      reconstruct(region, p, frame.normals, weights)
      if (member.length < region.count) {
        member = new Uint8Array(region.count)
        coord = new Float32Array(region.count)
        contact = new Float32Array(region.count)
      }
    }
    const surface = region?.positions ?? p,
      normal = region?.normals ?? frame.normals
    const triangles = region?.triangles ?? body.triangles
    const traction = worn && tools.pressureMap ? preview.begin(surface, triangles) : null
    for (let field = 0; field < fields.length; field++) {
      const f = fields[field],
        garment = field < worn
      f.prepare?.(region)
      member.fill(0, 0, n)
      for (const i of f.points) {
        member[i] = 1
        if (f.coordinate) coord[i] = f.coordinate(i)
        if (f.response) contact[i] = f.response[i]
        const value = f.apply(surface, 3 * i, coord[i], f.response ? contact[i] : 1, normal)
        if (garment && traction) traction[i] += value
        else pressure[i] = Math.max(pressure[i], garment ? 1 - Math.exp(-12 * value) : value)
      }
      if (region) {
        const {parents} = region
        for (let i = n, j = 0; j < parents.length; i++, j += 2) {
          const a = parents[j],
            b = parents[j + 1]
          member[i] = member[a] & member[b]
          if (!member[i]) continue
          if (f.coordinate) coord[i] = (coord[a] + coord[b]) * 0.5
          if (f.response) contact[i] = (contact[a] + contact[b]) * 0.5
          const value = f.apply(surface, 3 * i, coord[i], f.response ? contact[i] : 1, normal)
          if (garment && traction) traction[i] += value
        }
      }
      f.finish?.()
    }
    if (traction) preview.display(surface, triangles, pressure)
    if (region || broad) for (const i of regions.feet) if (mask[i]) surface[3 * i + 1] = Math.max(0, surface[3 * i + 1])
    if (region) {
      for (let i = n, j = 0; i < region.count; i++, j += 2) {
        const id = region.parents[j]
        member[i] = id < n ? Number(ids.zone[id] === 'feet') : member[id]
        if (member[i]) surface[3 * i + 1] = Math.max(0, surface[3 * i + 1])
      }
      finishPatch(region, frame, body, mask)
    } else if (broad) refreshContactNormals(frame, body, mask)
    return {bands: ring ? [ring.result] : [], probe: probe?.result}
  }
  return Object.assign(solve, {reset: garments.reset, recovering: garments.recovering, retained: garments.retained})
}
