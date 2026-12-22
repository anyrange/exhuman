import {Vector3} from 'three'
import {clamp, smooth} from './contact.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {RefinementPatch} from '../types/frame.ts'
import type {
  ContactField,
  DynamicsIds,
  DynamicsRegions,
  Footprint,
  GripSource,
  GripState,
  HeldGrip,
  LoadResult,
  LocalLoads,
  LoadTools,
  ZoneSoftness,
} from '../types/posing.ts'

const cap = 0.008,
  omega = 2 * Math.PI * 7.5
const offset = () => new Vector3()

// The grip owner supplies a displacement in posed actor coordinates. Keep
// the response here so the last source can disappear before skin settles.
function move(state: GripState, goal: Vector3, ms: number, damping = 70, elasticity = 100): boolean {
  const {value, velocity} = state
  const dt = Number.isFinite(ms) ? clamp(ms, 0, 50) * 0.001 : 1 / 60
  const steps = Math.max(1, Math.ceil(dt * 240)),
    h = dt / steps
  const frequency = omega * Math.sqrt(clamp(elasticity * 0.01, 0.25, 2))
  const drag = 2 * frequency * clamp((0.36 * damping) / 70, 0.14, 1)
  for (let i = 0; i < steps; i++) {
    velocity.addScaledVector(goal, h * frequency ** 2).addScaledVector(value, -h * frequency ** 2)
    velocity.multiplyScalar(Math.exp(-h * drag))
    value.addScaledVector(velocity, h).clampLength(0, cap)
  }
  if (value.distanceToSquared(goal) > 1e-10 || velocity.lengthSq() > 1e-7) return true
  value.copy(goal)
  velocity.setScalar(0)
  return false
}

export function createLocalLoads(
  body: Pick<EpicArchive, 'anchor'>,
  ids: DynamicsIds,
  regions: DynamicsRegions,
): LocalLoads {
  const {anchor} = body,
    point = offset(),
    goal = offset(),
    states = new Map<string, HeldGrip>()
  const footprints = new WeakMap<Vector3, Footprint>()
  let previous: RefinementPatch | null | undefined,
    rise: Float32Array,
    reference: Float32Array,
    drag: Float32Array | null | undefined,
    settling = false
  function reset() {
    states.clear()
    settling = false
  }
  function footprint(source: GripSource): Footprint {
    const {center, side, width = source.radius!, length = source.radius!, region, support} = source
    const last = footprints.get(center)
    if (
      last &&
      last.width === width &&
      last.length === length &&
      last.side === side &&
      last.region === region &&
      last.support === support &&
      last.origin.equals(center)
    )
      return last
    const points: number[] = [],
      rim: number[] = []
    for (const zone of support ?? [region])
      for (const i of regions[zone]) {
        if (side && ids.side[i] !== side) continue
        const k = 3 * i,
          dy = anchor[k + 1] - center.y
        if (Math.abs(dy) > length) continue
        const radial = (anchor[k] - center.x) ** 2 + (anchor[k + 2] - center.z) ** 2
        if (radial >= width * width) continue
        points.push(i)
        const d = radial + dy * dy
        if (source.radius && d > (0.65 * width) ** 2 && d < width * width) rim.push(i)
      }
    const result = {points, rim, origin: offset().copy(center), width, length, side, region, support}
    footprints.set(center, result)
    return result
  }
  // A grip can lift completely clear in the middle. The attached fabric
  // around it still transmits some motion, until the last edge lets go.
  function attachment(source: GripSource): number {
    if (!source.attached) return 1
    const {rim} = footprint(source)
    if (!rim.length) return clamp(source.attached(point.copy(source.center)))
    let sum = 0
    for (const i of rim) sum += clamp(source.attached(point.fromArray(anchor, i * 3)))
    return sum / rim.length
  }
  // Refined samples need the same rest-space coordinates as their parents.
  // Sampling after subdivision permits relief between coarse vertices.
  function prepare(patch: RefinementPatch | null | undefined): void {
    if (!patch) {
      previous = null
      reference = anchor
      drag?.fill(0)
      return
    }
    if (previous !== patch) {
      previous = patch
      const {base, parents, count} = patch
      reference = new Float32Array(3 * count)
      reference.set(anchor)
      for (let i = base, k = 0; k < parents.length; k += 2, i++) {
        const a = 3 * parents[k],
          b = 3 * parents[k + 1]
        for (let j = 0; j < 3; j++) reference[i * 3 + j] = (reference[a + j] + reference[b + j]) * 0.5
      }
      rise = new Float32Array(count)
      drag = null
    }
    rise.fill(0)
    drag?.fill(0)
  }

  function build(fields: ContactField[], tools: LoadTools, softness: ZoneSoftness, ms: number): void {
    settling = false
    const sources = tools.patches ?? []
    if (!sources.length && !states.size) return
    let first = true
    function add(source: GripSource, limit: number, value?: Vector3): void {
      const {center, side, id, width = source.radius!, length = source.radius!} = source
      const {points} = footprint(source),
        result: LoadResult = {id, side, peak: 0}
      if (!value) result.rise = 0
      else result.travel = value.length()
      if (!points.length) return
      function falloff(p: Float32Array, k: number): number {
        const dy = Math.abs(anchor[k + 1] - center.y)
        const dxz = Math.hypot(anchor[k] - center.x, anchor[k + 2] - center.z)
        return 1 - smooth(1 + Math.max(dy - length, dxz - width) / 0.012)
      }
      function apply(p: Float32Array, k: number, y: number, w: number, normals: Float32Array): number {
        point.fromArray(reference, k)
        if (value) {
          const weight = 1 - smooth(point.distanceTo(center) / source.radius!)
          if (weight <= 0) return 0
          if (states.size === 1) {
            p[k] += value.x * weight
            p[k + 1] += value.y * weight
            p[k + 2] += value.z * weight
            return 0
          }
          // Multiple simultaneous grips share one travel budget per sample.
          drag ??= new Float32Array(reference.length)
          point.fromArray(drag, k).addScaledVector(value, weight).clampLength(0, cap)
          p[k] += point.x - drag[k]
          p[k + 1] += point.y - drag[k + 1]
          p[k + 2] += point.z - drag[k + 2]
          point.toArray(drag, k)
          return 0
        }
        const intensity = source.sample!(point)
        if (!(intensity > 0)) return 0
        const amount = Math.fround(limit * clamp(intensity))
        const delta = amount - rise[k / 3]
        if (delta <= 0) return 0
        rise[k / 3] = amount
        p[k] += normals[k] * delta
        p[k + 1] += normals[k + 1] * delta
        p[k + 2] += normals[k + 2] * delta
        result.rise = Math.max(result.rise!, amount)
        return 0
      }
      // Drag is a smooth displacement over the existing surface. Sample it
      // on any refined vertices already present without recutting that mesh.
      fields.push({points, refine: !value, prepare: first ? prepare : null, limit, apply, falloff, result})
      first = false
    }

    for (const state of states.values()) state.held = false
    for (const source of sources) {
      const compliance = clamp(softness(source.region))
      if (!compliance) continue
      if (!source.vector) {
        add(source, source.limit! * compliance)
        continue
      }
      const {key, region, vector, grip, center, side, support, radius, id} = source
      const state: GripState = states.get(key!) ?? {value: offset(), velocity: offset()}
      const gain = (region === 'feet' ? 0.2 : 1) * 0.065 * grip! * compliance * attachment(source)
      goal.fromArray(vector).multiplyScalar(gain).clampLength(0, cap)
      if (!state.source) {
        if (goal.lengthSq() < 1e-12) continue
        state.value.copy(goal)
      }
      state.source = {id, region, center, side, support, radius}
      state.held = true
      state.released = false
      states.set(key!, state as HeldGrip)
      if (move(state, goal, ms, tools.damping, tools.elasticity)) settling = true
    }
    goal.setScalar(0)
    for (const [key, state] of states) {
      const {source} = state
      if (!softness(source.region) || (tools.activeSources && !tools.activeSources.has(source.id))) {
        states.delete(key)
        continue
      }
      if (!state.held) {
        if (!state.released) {
          state.velocity.addScaledVector(state.value, -0.5 * omega)
          state.released = true
        }
        if (!move(state, goal, ms, tools.damping, tools.elasticity)) {
          states.delete(key)
          continue
        }
        settling = true
      }
      if (state.value.lengthSq() > 1e-12) add(source, state.value.length(), state.value)
    }
  }
  return {build, reset, recovering: () => settling, retained: () => states.size > 0}
}
