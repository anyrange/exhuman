// Solve the two load-bearing chains against a common horizontal plane. The
// fitted model determines segment lengths, foot clearance and pelvic height.
import {Vector3, Quaternion, Matrix4, Euler} from 'three'
import type {RestShape} from '../types/frame.ts'
import type {PoseBody, PosedArrays, SeatedFeet} from '../types/posing.ts'

const rad = Math.PI / 180
const axisY = new Vector3(0, 1, 0),
  axisX = new Vector3(1, 0, 0)
function rot(axis: Vector3, degrees: number): Quaternion {
  return new Quaternion().setFromAxisAngle(axis, degrees * rad)
}
function frame(x: Vector3, y: Vector3): Quaternion {
  const z = new Vector3().crossVectors(x, y).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z))
}

export function prepareLegs(
  data: Pick<PoseBody, 'jointNames' | 'anchor'>,
): (rest: RestShape, d: Float64Array, id: string, feet?: SeatedFeet) => void {
  const joint = Object.fromEntries(data.jointNames.map((name, i) => [name, i]))
  const soles: number[][] = [[], []]
  for (let k = 0; k < data.anchor.length; k += 3) {
    const x = data.anchor[k],
      y = data.anchor[k + 1]
    if (y < 0.143 && Math.abs(x) > 0.035) soles[+(x < 0)].push(k)
  }
  const at = (array: ArrayLike<number>, i: number) => new Vector3().fromArray(array, i * 3)
  const bind = (array: ArrayLike<number>, i: number) => new Quaternion().fromArray(array, i * 4).normalize()
  const euler = new Euler(0, 0, 0, 'ZYX')
  return function support(rest: RestShape, d: Float64Array, id: string, feet?: SeatedFeet): void {
    const seated = id === 'sitting'
    if (!seated && id !== 'contrapposto' && id !== 'stride' && id !== 'squat') return
    const j = rest.joints,
      r = rest.rotations
    const rotation = (i: number) =>
      new Quaternion().setFromEuler(euler.fromArray([d[9 * i + 3], d[9 * i + 4], d[9 * i + 5], 'ZYX']))
    const pelvis = at(j, joint.pelvis)
    const pelvic = bind(r, joint.pelvis).multiply(rotation(joint.pelvis)).multiply(bind(r, joint.pelvis).conjugate())
    const store = (i: number, parent: Quaternion, motion: Quaternion) => {
      const q = bind(r, i).conjugate().multiply(parent.clone().conjugate()).multiply(motion).multiply(bind(r, i))
      euler.setFromQuaternion(q, 'ZYX')
      d[9 * i + 3] = euler.x
      d[9 * i + 4] = euler.y
      d[9 * i + 5] = euler.z
    }
    const chain = (s: number) => {
      const suffix = s > 0 ? '_l' : '_r'
      const thigh = joint['thigh' + suffix],
        calf = joint['calf' + suffix]
      const foot = joint['foot' + suffix],
        ball = joint['ball' + suffix]
      const a = at(j, thigh),
        b = at(j, calf),
        c = at(j, foot),
        toe = at(j, ball)
      const hip = a.clone().sub(pelvis).applyQuaternion(pelvic).add(pelvis)
      const l = a.distanceTo(b),
        m = b.distanceTo(c),
        length = l + m
      // Signed foot placement in leg lengths, pitch and additional toe-out.
      const target = feet?.[s > 0 ? 'left' : 'right']
      const scale = length / 0.835
      const [side, ahead, angle, out, knee] = seated
        ? [0, 0, target?.[3] ?? (s > 0 ? 34 : 29), (target?.[2] ?? s * 6) * s, 0]
        : id === 'contrapposto'
          ? s > 0
            ? [-0.074, -0.026, 0, -5, 5]
            : [0.1, 0.156, 0, 10, 7]
          : id === 'squat'
            ? [0.142, 0.116, 0, 6, 92]
            : s > 0
              ? [0.018, 0.313, -4, -7, 13]
              : [0.027, -0.376, 26, -5, 16]
      // Seated targets are expressed in millimetres on the reference
      // figure. Slide the ankle back as the heel rises, sharing the bend
      // with the knee and keeping the ankle inside its useful range.
      const dx = seated ? ((target?.[0] ?? s * 91) * 0.001 + 0.038 + 0.0009 * angle) * scale - hip.x : s * side * length
      const dz = seated ? l + scale * ((target?.[1] ?? s * 14) * 0.001 - 0.04 - 0.00194 * angle) : ahead * length
      const yaw = rot(axisY, s * out)
      const ankleMotion = yaw.clone().multiply(rot(axisX, angle))
      if (seated) ankleMotion.multiply(rot(new Vector3(0, 0, 1), target?.[4] ?? 0)).multiply(rot(axisY, -12 * s))
      const toeMotion = angle > 0 && !seated ? yaw : ankleMotion
      const hinge = toe.clone().sub(c).applyQuaternion(ankleMotion)
      const v = new Vector3()
      let low = Infinity
      for (const k of soles[+(s < 0)]) {
        v.fromArray(rest.positions, k)
        if (!seated && angle > 0 && v.z > toe.z) v.sub(toe).applyQuaternion(toeMotion).add(hinge)
        else v.sub(c).applyQuaternion(ankleMotion)
        low = Math.min(low, v.y)
      }
      // The skinned forefoot softens a plantar-flexed ankle break.
      if (angle > 0) low -= length * 0.0034
      const targetRise = Math.sqrt(Math.max(0, l * l + m * m + 2 * l * m * Math.cos(knee * rad) - dx * dx - dz * dz))
      const pole = new Vector3().subVectors(toe, c).applyQuaternion(yaw)
      pole.y = 0
      pole.normalize()
      if (seated) {
        pole.set(-0.255 - s * 0.035, 0, 1).normalize()
        low -= scale * ((target?.[24] ?? 0) * 0.001 + 0.001)
        low -= target?.correction ?? 0
      }
      const solve = (shift: number) => {
        const span = new Vector3(dx, -low - shift - hip.y, dz)
        const distance = span.length()
        const along = (l * l + distance * distance - m * m) / (2 * distance)
        const h = Math.sqrt(Math.max(0, l * l - along * along))
        const normal = new Vector3().crossVectors(span, pole).normalize()
        const forward = new Vector3().crossVectors(normal, span).normalize()
        const upper = span
          .clone()
          .multiplyScalar(along / distance)
          .addScaledVector(forward, h)
        const lower = span.clone().sub(upper)
        function motion(i: number, from: Vector3, to: Vector3, direction: Vector3): Quaternion {
          const flex = new Vector3(0, -s, 0).applyQuaternion(bind(r, i))
          const source = frame(to.clone().sub(from).normalize(), flex)
          const target = frame(direction.normalize(), new Vector3().crossVectors(normal, direction))
          return target.multiply(source.conjugate())
        }
        const thighMotion = motion(thigh, a, b, upper),
          calfMotion = motion(calf, b, c, lower)
        store(thigh, pelvic, thighMotion)
        store(calf, thighMotion, calfMotion)
        store(foot, calfMotion, ankleMotion)
        if (!seated) store(ball, ankleMotion, toeMotion)
      }
      return {solve, shift: seated ? m + 0.136 * scale - hip.y : targetRise - low - hip.y}
    }
    const left = chain(1),
      right = chain(-1)
    const shift = Math.min(left.shift, right.shift)
    if (seated) d[1] = shift
    left.solve(shift)
    right.solve(shift)
  }
}

// Euler interpolation between two valid stances can momentarily lift one
// foot. Shorten the opposite leg to level the soles without translating an
// individual bone or changing the planted ankle's orientation.
export function prepareFootLock(
  data: Pick<PoseBody, 'jointNames' | 'anchor'>,
): (rest: RestShape, result: PosedArrays, d: Float64Array) => boolean {
  const joint = Object.fromEntries(data.jointNames.map((name, i) => [name, i]))
  const soles: number[][] = [[], []]
  for (let k = 0; k < data.anchor.length; k += 3) {
    if (data.anchor[k + 1] < 0.13) soles[+(data.anchor[k] < 0)].push(k + 1)
  }
  const vec = (j: ArrayLike<number>, i: number) => new Vector3().fromArray(j, 3 * i)
  const quat = (r: ArrayLike<number>, i: number) => new Quaternion().fromArray(r, 4 * i).normalize()
  const euler = new Euler(0, 0, 0, 'ZYX')
  function low(ids: number[], p: ArrayLike<number>): number {
    let y = Infinity
    for (const i of ids) y = Math.min(y, p[i])
    return y
  }
  return function lock(rest: RestShape, result: PosedArrays, d: Float64Array): boolean {
    const {positions: p, joints: j, rotations: r} = result
    const gap = low(soles[0], p) - low(soles[1], p)
    if (Math.abs(gap) < 0.0002) return false
    const side = gap > 0 ? '_r' : '_l'
    const hip = joint['thigh' + side],
      knee = joint['calf' + side],
      ankle = joint['foot' + side]
    const a = vec(j, hip),
      b = vec(j, knee),
      c = vec(j, ankle)
    const upper = b.sub(a),
      span = c.sub(a),
      lower = span.clone().sub(upper)
    const next = span.clone()
    next.y += Math.abs(gap)
    const norm = next.clone().normalize()
    const x = (upper.lengthSq() - lower.lengthSq() + next.lengthSq()) / (2 * next.length())
    const h = Math.sqrt(Math.max(0, upper.lengthSq() - x * x))
    const pole = upper.clone().addScaledVector(norm, -norm.dot(upper)).normalize()
    const upper2 = norm.multiplyScalar(x).addScaledVector(pole, h)
    const lower2 = next.sub(upper2)
    const align = (v: Vector3, w: Vector3, i: number) =>
      new Quaternion().setFromUnitVectors(v.normalize(), w.normalize()).multiply(quat(r, i))
    const worldA = align(upper, upper2, hip),
      worldB = align(lower, lower2, knee)
    const local = (i: number, parent: number, u: Quaternion, v: Quaternion) => {
      const q = quat(rest.rotations, i).conjugate().multiply(quat(rest.rotations, parent))
      q.multiply(u.clone().conjugate()).multiply(v)
      euler.setFromQuaternion(q, 'ZYX')
      d[9 * i + 3] = euler.x
      d[9 * i + 4] = euler.y
      d[9 * i + 5] = euler.z
    }
    local(hip, joint.pelvis, quat(r, joint.pelvis), worldA)
    local(knee, hip, worldA, worldB)
    local(ankle, knee, worldB, quat(r, ankle))
    return true
  }
}
