// A fitted foot can relax on top of an existing pose. Work in the current
// joint frames so that a lifted, rolled or retargeted foot keeps its axes.
import {Matrix4, Quaternion, Vector3} from 'three'
import {clamp, normals, smooth} from '../math/mesh.ts'
import {toes} from './controls.ts'
import {restProfile} from './rest-profile.ts'
import type {DigitRestProfile} from '../types/state.ts'
import type {RelaxBody, RelaxModel, RelaxOut, RelaxRay, RelaxSource, RelaxVertex} from '../types/feet.ts'

const rad = Math.PI / 180
const defaults = restProfile()
const limits = [60, 43, 43, 42, 37]
const number = (v: unknown, fallback: number) => (Number.isFinite(v) ? (v as number) : fallback)
const rotation = (a: ArrayLike<number>, i: number) => new Quaternion().fromArray(a, 4 * i).normalize()
const point = (a: ArrayLike<number>, i: number) => new Vector3().fromArray(a, 3 * i)
const lateral = (q: Quaternion) => new Vector3(0, 0, 1).applyQuaternion(q)
const local = (a: ArrayLike<number>, i: number, parent: number) => rotation(a, parent).invert().multiply(rotation(a, i))

function bind(body: RelaxBody, model: RelaxModel, side: 'left' | 'right') {
  const {skin, restPositions, restJoints, restRotations} = model
  const sign = side === 'left' ? 1 : -1
  const index = (name: string) => body.jointNames.indexOf(name + (sign > 0 ? '_l' : '_r'))
  const ball = index('ball')
  const owner: RelaxRay[] = []
  const rays = toes.map((name, d) => {
    const base = index(name + '_01'),
      tip = index(name + '_02')
    const ray: RelaxRay = {
      name,
      d,
      base,
      tip,
      ball,
      sign,
      vertices: [],
      baseBind: local(restRotations, base, ball).invert(),
      tipBind: local(restRotations, tip, base).invert(),
    }
    owner[base] = owner[tip] = ray
    return ray
  })
  // A vertex can blend two toes and the ball. Keep the total weight for
  // the floor test, so neither toe spends the same clearance twice.
  for (let i = 0; i < restPositions.length / 3; i++) {
    let sum = 0
    for (let j = skin.offsets[i]; j < skin.offsets[i + 1]; j++) {
      if (owner[skin.jointIds[j]]) sum += skin.weights[j]
    }
    if (!sum) continue
    for (let j = skin.offsets[i]; j < skin.offsets[i + 1]; j++) {
      const id = skin.jointIds[j],
        ray = owner[id]
      if (!ray || !skin.weights[j]) continue
      let v = ray.vertices.at(-1)
      if (v?.k !== 3 * i) {
        v = {k: 3 * i, sum, weight: 0, ip: 0, dip: 0} as RelaxVertex
        ray.vertices.push(v)
      }
      v.weight += skin.weights[j]
      if (id === ray.tip) v.ip += skin.weights[j]
    }
  }
  for (const ray of rays) {
    const origin = point(restJoints, ray.tip)
    const inv = rotation(restRotations, ray.tip).invert()
    const p = new Vector3()
    let length = 0.001
    for (const v of ray.vertices) {
      v.ip /= v.weight
      p.fromArray(restPositions, v.k).sub(origin).applyQuaternion(inv).multiplyScalar(sign)
      v.dip = p.x
      v.pad = smooth(-0.001, -0.006, p.y)
      if (v.weight > 0.8) length = Math.max(length, v.dip)
    }
    // Transition behind the cuticle. The entire nail bed follows the tip.
    for (const v of ray.vertices) {
      // The stock weights turn abruptly on the underside. Blend across
      // more of the pad there so flexion doesn't invert the plantar rim.
      const fraction = v.dip / length
      // Keep the little toe's tight fold against the metatarsal still.
      const bend = ray.d === 4 ? smooth(0.001, 0.015, v.dip) : smooth(-0.008, 0.012, v.dip)
      v.ip += v.pad * (bend - v.ip)
      v.dip = smooth(0.19, 0.55 + 0.23 * v.pad, fraction)
    }
    ray.pivot = new Vector3(0.395 * length * sign, -0.0024 * sign, 0)
  }
  return rays
}

// Signed flexion already consumed by the incoming local rotation.
function flex(delta: Quaternion) {
  if (delta.w < 0) return (2 * Math.atan2(delta.z, -delta.w)) / rad
  return (-2 * Math.atan2(delta.z, delta.w)) / rad
}
function budget(value: number, used: number, low: number, high: number) {
  return clamp(value, Math.min(0, low - used), Math.max(0, high - used))
}
function turn(rotation: Quaternion, origin: Vector3) {
  const offset = origin.clone().applyQuaternion(rotation).negate().add(origin)
  return new Matrix4().makeRotationFromQuaternion(rotation).setPosition(offset)
}

function bend(
  source: RelaxSource,
  out: RelaxOut,
  ray: RelaxRay,
  amount: number,
  profile: DigitRestProfile | null | undefined,
  record: Record<string, number> | undefined,
) {
  const {base, tip, ball, d, name, vertices} = ray
  const curl = number(profile?.curl?.[d], defaults.curl[d])
  if (!curl) return false
  const {positions: p, rotations: r, joints: j} = source
  const a = rotation(r, base),
    b = rotation(r, tip)
  const start = point(j, base),
    middle = point(j, tip)
  const end = ray.pivot!.clone().applyQuaternion(b).add(middle)
  // Release the central toes first. Angle targets use lift progress, so
  // reversing the preview or seeking a frame never accumulates rotations.
  const t = smooth([0.18, 0.1, 0.04, 0.07, 0.15][d], 1, amount)
  if (!t) return false
  const baseUsed = flex(ray.baseBind.clone().multiply(local(r, base, ball)))
  const tipUsed = flex(ray.tipBind.clone().multiply(local(r, tip, base)))
  const mtp = budget(curl * 0.18, baseUsed, -63, d ? 23 : 32) * t
  const target = budget(curl, tipUsed, -20, limits[d])
  const ip = target * t
  const existing = source.digits?.[ray.sign > 0 ? 'left' : 'right']?.[name + 'Dip'] ?? source.digits?.[name + 'Dip']
  // On shorter outer toes the tip can reach the ball before either
  // slider reaches its own stop. Share flexion at the full target, then
  // ease toward that fixed target without overshooting on the way up.
  const combined = tipUsed + target
  const room = d === 4 ? Math.min(26, 50 - combined) : d === 3 ? Math.min(34, 58 - combined) : 34
  const ratio = clamp(number(profile?.tip, defaults.tip), 0, 100) * 0.01
  const dip = d ? budget(curl * ratio, number(existing, 0), -12, room) * t : 0
  if (!mtp && !ip && !dip) return false

  const x = new Vector3(),
    y = new Vector3(),
    z = new Vector3()
  function pose(scale: number, write: boolean) {
    const angle = -rad * scale
    const root = new Quaternion().setFromAxisAngle(lateral(a), angle * mtp)
    const hinge = new Quaternion().setFromAxisAngle(lateral(b), angle * ip)
    const final = new Quaternion().setFromAxisAngle(lateral(b), angle * dip)
    const m = turn(root, start),
      n = m.clone().multiply(turn(hinge, middle)),
      o = n.clone().multiply(turn(final, end))
    for (const {k, sum, weight, ip, dip} of vertices) {
      x.fromArray(p, k).applyMatrix4(m)
      y.fromArray(p, k).applyMatrix4(n)
      x.lerp(y, ip)
      if (dip) x.lerp(z.fromArray(p, k).applyMatrix4(o), dip)
      x.sub(y.fromArray(p, k))
      if (!write) {
        if (x.y * sum < -Math.max(0, p[k + 1])) return false
      } else {
        out.positions[k] += x.x * weight
        out.positions[k + 1] += x.y * weight
        out.positions[k + 2] += x.z * weight
      }
    }
    if (write) {
      root
        .clone()
        .multiply(a)
        .normalize()
        .toArray(out.rotations, 4 * base)
      root
        .multiply(hinge)
        .multiply(b)
        .normalize()
        .toArray(out.rotations, 4 * tip)
      middle.applyMatrix4(m).toArray(out.joints, 3 * tip)
    }
    return true
  }
  // Reduce the bend itself on contact instead of clipping the skin flat.
  let scale = 1
  if (!pose(1, false)) {
    let lo = 0,
      hi = 1
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) * 0.5
      if (pose(mid, false)) lo = mid
      else hi = mid
    }
    scale = lo
  }
  if (!scale) return false
  if (record) {
    record[name + 'Mtp'] = -mtp * scale
    record[name + 'Ip'] = ip * scale
    if (d) record[name + 'Dip'] = dip * scale
  }
  return pose(scale, true)
}

// Own scratch buffers per fitted identity. Call with the unrelaxed pose
// each frame. Results remain valid until the next call on this evaluator.
export function createToeRelax(body: RelaxBody, model: RelaxModel) {
  const feet: Partial<Record<'left' | 'right', {rays: RelaxRay[]; out: RelaxOut}>> = {}
  return <F extends RelaxSource>(
    source: F,
    side: 'left' | 'right',
    amount: number,
    profile?: DigitRestProfile | null,
    record?: Record<string, number>,
  ) => {
    if (!(amount > 0)) return source
    const {rays, out} = (feet[side] ??= {
      rays: bind(body, model, side),
      out: {
        positions: model.positions.slice(),
        rotations: model.rotations.slice(),
        joints: model.joints.slice(),
        normals: new Float32Array(model.positions.length),
        skinMatrices: null,
        localTRS: null,
      },
    })
    out.positions.set(source.positions)
    out.rotations.set(source.rotations)
    out.joints.set(source.joints)
    let changed = false
    for (const ray of rays) if (bend(source, out, ray, amount, profile, record)) changed = true
    if (!changed) return source
    normals(out.positions, body.triangles, out.normals)
    return {...source, ...out}
  }
}
