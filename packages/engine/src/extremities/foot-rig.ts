// Surface hinges for DNA meshes whose lesser toes have only two native
// phalanges. All bands follow vertex identity, including in a rolled pose.
import {Quaternion, Vector3} from 'three'
import {smooth, clamp} from '../math/mesh.ts'
import {toes, controlsFor} from './controls.ts'
import {createNailMask} from './nails.ts'
import {createToeSurfaceContact, webLimit} from './toe-contact.ts'
import {createFootContact} from './foot-contact.ts'
import type {Topology} from '../types/geometry.ts'
import type {DigitValues} from '../types/hands.ts'
import type {
  FoldBody,
  FoldOptions,
  FootLeg,
  FootPoseOut,
  FootRay,
  RayFold,
  RayWall,
  SoleSample,
  XYZ,
} from '../types/feet.ts'

const rad = Math.PI / 180
const bell = (x: number) => Math.exp(-x * x)
const point = (p: ArrayLike<number>, k: number) => new Vector3().fromArray(p, k)
const quat = (p: ArrayLike<number>, i: number) => new Quaternion().fromArray(p, 4 * i).normalize()
const axis = (q: Quaternion, index: number, sign = 1) => new Vector3().setComponent(index, sign).applyQuaternion(q)
const move = (p: Float32Array, k: number, v: XYZ, a: number) => {
  p[k] += a * v.x
  p[k + 1] += a * v.y
  p[k + 2] += a * v.z
}

function prepare(data: FoldBody, side: 'left' | 'right', sign: number): FootLeg {
  const {anchor, jointNames, jointBase, jointRotation, offsets, jointIds, weights} = data
  const bone = (name: string) => jointNames.indexOf(name + (sign > 0 ? '_l' : '_r'))
  const foot = bone('foot'),
    ball = bone('ball')
  const rays = toes.map((id, d): FootRay => {
    const tip = bone(id + '_02'),
      base = bone(id + '_01')
    const inv = quat(jointRotation, tip).invert()
    return {
      id,
      d,
      tip,
      base,
      inv,
      fold: [],
      origin: point(jointBase, 3 * tip).multiplyScalar(0.01),
      length: [0.03, 0.03, 0.028, 0.024, 0.019][d],
      surface: [],
      walls: [[], []],
      edges: [[], []],
      shaft: [[], []],
    }
  })
  const sole: SoleSample[] = []
  for (let i = 0, k = 0; k < anchor.length; i++, k += 3) {
    const x = anchor[k] * sign,
      y = anchor[k + 1],
      z = anchor[k + 2]
    if (x <= 0 || y > 0.111) continue
    const fore = z + 0.22 * (x - 0.15)
    const arch = bell((fore - 0.057) / 0.041) * smooth(0.102, 0.051, y) * smooth(0.194, 0.128, x)
    const fan = clamp((x - 0.155) / 0.051, -1, 1) * smooth(0.028, 0.155, fore) * smooth(0.101, 0.053, y)
    const plantar = smooth(0.027, 0.008, y)
    const crease = z + 0.43 * (x - 0.155)
    const ballFold = (bell((crease - 0.145) / 0.0035) - 0.36 * bell((crease - 0.138) / 0.005)) * plantar
    const instep = bell((fore - 0.042) / 0.006) * smooth(0.045, 0.071, y) * smooth(0.102, 0.083, y)
    sole.push({k, arch, fan, ballFold, instep})
    if (z < 0.086) continue
    for (const ray of rays) {
      let influence = 0
      for (let m = offsets[i]; m < offsets[i + 1]; m++) {
        const id = jointIds[m]
        if (id === ray.base || id === ray.tip) influence += weights[m]
      }
      if (influence < 0.005) continue
      const v = point(anchor, k).sub(ray.origin).applyQuaternion(ray.inv).multiplyScalar(sign)
      const t = v.x / ray.length
      // Keep the end rigid and bend the transition band behind the nail.
      const dip = smooth(0.19, 0.6, t) * influence
      const pad = smooth(0.002, -0.007, v.y)
      const flexor = pad * influence * smooth(-0.18, 0.05, t) * smooth(0.5, 0.3, t)
      if (flexor) ray.fold.push({k, flexor})
      const crease = pad * influence * (bell(v.x / 0.0026) - 0.45 * bell((v.x - 0.004) / 0.003))
      const rayWeight = smooth(-0.6, 0.35, t) * influence
      // A turned pad can contact its neighbour behind the distal hinge.
      // Spread the reaction over the shaft so the pad keeps its width.
      const shaftWeight = smooth(-0.89, -0.05, t) * influence
      ray.surface.push({k, dip, crease, rayWeight, shaftWeight})
      if (influence > 0.55 && t > -0.88) {
        const side = v.z > 0 ? 0 : 1
        const weight =
          smooth(0.55, 0.96, influence) *
          smooth(0.0004, 0.005, Math.abs(v.z)) *
          smooth(-0.88, -0.15, t) *
          smooth(0.5, -0.12, t) *
          (ray.d === 4 ? 0 : ray.d === 0 ? 0.35 : 0.83)
        const mobility = smooth(0.65, 0.98, influence) * smooth(-0.6, -0.13, t)
        ray.walls[side].push({k, weight, mobility, space: 0})
      }
      if (influence > 0.86 && Math.abs(v.z) > 0.001) {
        const side = v.z > 0 ? 0 : 1
        if (t > -0.35) ray.shaft[side].push(k)
        if (t > 0.04) ray.edges[side].push(k)
      }
    }
  }
  return {side, sign, foot, ball, rays, sole, baseline: quat(jointRotation, foot).invert()}
}

// Independent clamps can discard a solved gap by pinning one ray while
// its neighbour still has room. A chain fits if every consecutive sum
// of signed gaps fits inside the travel interval. Permit the smallest
// symmetric extension needed, up to one extra 5 mm gather per side.
function projectTurn(offsets: number[], gaps: number[], cap: number) {
  const min = -0.003
  let required = 0,
    run = 0
  for (const gap of gaps) {
    run = Math.max(0, run + gap)
    required = Math.max(required, run)
  }
  const extra = clamp((required - (cap - min)) * 0.5, 0, 0.005)
  const budget = cap - min + 2 * extra
  // Extreme editor values can exceed all available travel. Share the
  // shortfall instead of letting one digit escape the permitted range.
  if (required > budget) for (let i = 0; i < gaps.length; i++) gaps[i] *= budget / required
  const high = Array(offsets.length).fill(cap + extra)
  for (let i = gaps.length - 1; i >= 0; i--) high[i] = Math.min(high[i], high[i + 1] - gaps[i])
  let low = min - extra
  for (let i = 0; i < offsets.length; i++) {
    if (i) low = Math.max(min - extra, offsets[i - 1] + gaps[i - 1])
    offsets[i] = clamp(offsets[i], low, high[i])
  }
}

// Signed gap along the posed transverse axis. Opposite skin samples only
// constrain one another when their height and longitudinal positions agree.
function separation(p: Float32Array, leg: FootLeg, across: XYZ, gather: number, turned: boolean) {
  const {rays, compliance} = leg
  const edges = turned ? 'shaft' : 'edges'
  // Increase the safety margin towards the web clearance only when
  // turning two adjacent tips towards each other loads the chain.
  const shell = turned ? 0.00046 + 0.00039 * leg.convergence! : 0.00046
  const gaps: number[] = [],
    offsets = [0, 0, 0, 0, 0]
  const {x, y, z} = across
  for (let d = 0; d < 4; d++) {
    const a = rays[d],
      b = rays[d + 1]
    let gap = -0.01,
      nearest = -0.014
    for (const i of a[edges][1])
      for (const j of b[edges][0]) {
        const dx = p[j] - p[i],
          dy = p[j + 1] - p[i + 1],
          dz = p[j + 2] - p[i + 2]
        const along = x * dx + y * dy + z * dz
        if (along >= (gather ? 0.01446 : 0.01045)) continue
        const offset = dx * dx + dy * dy + dz * dz - along * along
        const clearance = 0.00046 - along - 110 * offset
        if (offset < 0.005 ** 2) gap = Math.max(gap, shell - along - 110 * offset)
        // Avoid a sudden tug as a curling tip passes the contact radius.
        if (gather) nearest = Math.max(nearest, clearance)
      }
    gaps.push(gap)
    if (gather) {
      // Spend free space between facing pads. Fade the pull for widely
      // splayed toes or when the opposing pad moves out of reach.
      const free = clamp(-nearest, 0, 0.005) * smooth(0.014, 0.009, -nearest)
      offsets[d + 1] = offsets[d] - free
    }
  }
  if (gather) {
    // The short fifth ray curls under the ball before its tip reaches
    // the fourth. Limit that whole edge while letting the hallux travel.
    const center = 0.8 * offsets[2] + 0.2 * offsets[3]
    const limit = clamp(-0.55 * gaps[3], 0, 0.0018)
    for (let d = 0; d < 5; d++) offsets[d] = clamp(offsets[d] - center, -limit, 0.005) * gather
  }
  // Project the chain together so separating one pair does not push
  // its neighbour through the next toe. Allow clearance already present.
  for (let pass = 0; pass < 7; pass++)
    for (let j = 0; j < 4; j++) {
      const d = pass % 2 ? 3 - j : j
      const overlap = gaps[d] + offsets[d] - offsets[d + 1]
      if (overlap <= 0) continue
      offsets[d] -= 0.5 * overlap
      offsets[d + 1] += 0.5 * overlap
    }
  if (compliance && offsets[4] < 0) {
    const guard = turned ? leg.shaftGuard : leg.guard
    offsets[4] += compliance * (guard!(p, across, offsets[4]) - offsets[4])
  }
  const cap = 0.003 + 0.002 * gather
  if (turned) projectTurn(offsets, gaps, cap)
  else for (let d = 0; d < 5; d++) offsets[d] = clamp(offsets[d], -0.003, cap)
  return offsets
}

// Fade between the two contact regions during the first half degree.
// A keyed zero retains the original gather and skin displacement.
function separate(p: Float32Array, leg: FootLeg, across: XYZ, strength: number, gather: number, turn: number) {
  const usual = turn < 1 && strength ? separation(p, leg, across, gather, false) : null
  const turned = turn ? separation(p, leg, across, gather, true) : null
  for (const {d, surface} of leg.rays) {
    const a = usual ? usual[d] * strength * (1 - turn) : 0
    const b = turned ? turned[d] * turn : 0
    if (a || b) for (const {k, rayWeight, shaftWeight} of surface) move(p, k, across, a * rayWeight + b * shaftWeight)
  }
}

// The short plantar crease can invert when lateral turning combines
// with flexion at both distal hinges. Only relax compressed one-rings,
// keeping the shaft sides, dorsal skin and rigid nail pad out of the solve.
function relaxFold(
  p: Float32Array,
  rest: ArrayLike<number>,
  {offsets, neighbors}: Topology,
  fold: RayFold[],
  load: number,
) {
  for (const {k, flexor} of fold) {
    const i = k / 3,
      start = offsets[i],
      end = offsets[i + 1]
    let ratio = 1,
      x = 0,
      y = 0,
      z = 0
    for (let j = start; j < end; j++) {
      const h = 3 * neighbors[j]
      const dx = p[h] - p[k],
        dy = p[h + 1] - p[k + 1],
        dz = p[h + 2] - p[k + 2]
      const a = rest[h] - rest[k],
        b = rest[h + 1] - rest[k + 1],
        c = rest[h + 2] - rest[k + 2]
      const length = a * a + b * b + c * c
      if (length > 1e-12) ratio = Math.min(ratio, (dx * dx + dy * dy + dz * dz) / length)
      x += dx
      y += dy
      z += dz
    }
    const weight = load * flexor * smooth(0.7 ** 2, 0.5 ** 2, ratio)
    if (!weight) continue
    const w = (0.78 * weight) / (end - start)
    p[k] += x * w
    p[k + 1] += y * w
    p[k + 2] += z * w
  }
}

// A plumper shaft can fill a web without moving its nail or forcing
// neighboring toes apart. Reserve half of the distance for each wall.
// The transverse projection also accounts for unevenly sampled surfaces.
function fillWebs(p: Float32Array, rays: {walls: RayWall[][]}[], across: XYZ, amount: number) {
  const {x, y, z} = across
  for (let d = 0; d < 4; d++) {
    const a = rays[d].walls[1],
      b = rays[d + 1].walls[0]
    for (const v of a) v.space = 0.006
    for (const v of b) v.space = 0.006
    for (const v of a) {
      const i = v.k
      for (const w of b) {
        const j = w.k
        const dx = p[j] - p[i],
          dy = p[j + 1] - p[i + 1],
          dz = p[j + 2] - p[i + 2]
        const dist = dx * dx + dy * dy + dz * dz
        if (dist > 0.014 ** 2) continue
        const span = dx * x + dy * y + dz * z
        const free = Math.max(0, span + 88 * (dist - span * span) - 0.00085)
        if (free < v.space) v.space = free
        if (free < w.space) w.space = free
      }
    }
    for (const v of a) move(p, v.k, across, 0.46 * amount * v.weight * v.space)
    for (const v of b) move(p, v.k, across, -0.46 * amount * v.weight * v.space)
  }
}

export function createFootRig(data: FoldBody) {
  const feet = [prepare(data, 'left', 1), prepare(data, 'right', -1)]
  const contact = createFootContact(data)
  let nailMask: Float32Array | undefined
  function deform(out: FootPoseOut, values: DigitValues | null | undefined, {rest, ground = true}: FoldOptions = {}) {
    const p = out.positions
    let changed = false
    const load = {left: 0, right: 0}
    for (const leg of feet) {
      const {side, sign, foot, ball, rays, sole, baseline} = leg
      leg.compliance = 0
      const c = controlsFor(values, side, 'pose')
      const shape = controlsFor(values, side, 'shape')
      const tips = shape && rays.map(({id}) => shape[id + 'TipHeading'])
      const turn = tips ? smooth(0, 0.5, Math.max(...tips.map(Math.abs))) : 0
      if (!c && !turn) continue
      if (turn) {
        let convergence = 0
        for (let i = 1; i < tips!.length; i++) convergence = Math.max(convergence, tips![i - 1] - tips![i])
        leg.convergence = smooth(0, 36, convergence)
      }
      if (c?.toeCompliance && data.triangles?.length) {
        nailMask ??= data.nailMask ?? createNailMask(data)
        leg.contact ??= createToeSurfaceContact(data.triangles, rays, nailMask)
        leg.guard ??= webLimit(rays[4])
        if (turn)
          leg.shaftGuard ??= webLimit({
            surface: rays[4].surface.map(({k, shaftWeight}) => ({k, rayWeight: shaftWeight})),
          })
        leg.compliance = c.toeCompliance * 0.01
      }
      const advanced =
        c &&
        (c.archFlex ||
          c.metatarsalFan ||
          c.plantarFolds ||
          c.toeSideFill ||
          c.toeGather ||
          c.padCompression ||
          rays.some(({id}) => c[id + 'Dip']))
      if (!advanced) {
        if (turn) {
          separate(p, leg, axis(quat(out.rotations, ball), 2, -sign), 0, 0, turn)
          // A rotated transverse axis can push a loaded tip below the
          // floor. Keep the rest of the character fixed for a tip edit.
          if (ground) for (const {surface} of rays) for (const {k} of surface) p[k + 1] = Math.max(0, p[k + 1])
        }
        continue
      }
      const arch = c.archFlex,
        fan = c.metatarsalFan,
        folds = c.plantarFolds * 0.01
      changed = true
      load[side] = c.padCompression * 0.01
      const frame = quat(out.rotations, foot).multiply(rest ? quat(rest.rotations!, foot).invert() : baseline)
      const up = axis(frame, 1),
        width = axis(frame, 0, sign)
      const across = axis(quat(out.rotations, ball), 2, -sign)
      const archHeight = 0.042 * Math.sin(arch * rad),
        fanWidth = 0.065 * Math.sin(fan * rad)
      const bend = folds * smooth(3, 42, Math.abs(c.ballFlex) + Math.abs(c.toeCurl) * 0.23 + c.toeLift * 0.3)
      const shin = folds * smooth(6, 35, Math.abs(c.ankleFlex) + Math.abs(arch))
      for (const {id, d, tip, surface, length} of rays) {
        const angle = c[id + 'Dip'] ?? 0
        if (!angle && !folds) continue
        const q = quat(out.rotations, tip)
        const tangent = axis(q, 0, sign),
          normal = axis(q, 1, sign)
        const turn = new Quaternion().setFromAxisAngle(axis(q, 2), -angle * rad)
        const root = point(out.joints, 3 * tip)
        let span = length
        if (angle && rest) {
          const start = point(rest.joints!, 3 * tip),
            dir = axis(quat(rest.rotations!, tip), 0, sign)
          span = 0.55 * length
          for (const {k, dip} of surface)
            if (dip > 0.8) span = Math.max(span, point(rest.positions, k).sub(start).dot(dir))
        }
        const pivot = root.addScaledVector(tangent, 0.395 * span).addScaledVector(normal, -0.0024)
        // On the two shortest toes a tightly closed fold has no room
        // for a second pushed-in crease on the opposing pad.
        const space = d >= 3 ? smooth(33, 12, c[id + 'Ip'] + c.toeCurl * 0.35) : 1
        const flex =
          folds * space * smooth(4, 36, Math.abs(c[id + 'Ip']) + Math.max(c.toeCurl, 0) * 0.33 + Math.abs(angle) * 0.5)
        const delta = new Vector3()
        for (const {k, dip, crease} of surface) {
          if (d && angle && dip) {
            delta.fromArray(p, k).sub(pivot).applyQuaternion(turn).add(pivot)
            p[k] += (delta.x - p[k]) * dip
            p[k + 1] += (delta.y - p[k + 1]) * dip
            p[k + 2] += (delta.z - p[k + 2]) * dip
          }
          if (flex && crease) move(p, k, normal, flex * 0.00078 * crease)
        }
      }
      for (const a of sole) {
        const {k} = a
        move(p, k, up, archHeight * a.arch + 0.00125 * bend * a.ballFold - 0.0011 * shin * a.instep)
        move(p, k, width, fanWidth * a.fan)
      }
      const strength = smooth(
        0,
        2,
        Math.max(
          Math.abs(arch),
          Math.abs(fan) * 4,
          folds * 20,
          load[side] * 20,
          c.toeGather,
          ...rays.map(({id}) => Math.abs(c[id + 'Dip'] || 0)),
        ),
      )
      separate(p, leg, across, strength, c.toeGather * 0.01, turn)
      if (c.toeSideFill) fillWebs(p, rays, across, c.toeSideFill * 0.01)
      if (turn && rest?.positions && data.topology)
        for (const {d, id, fold} of rays) {
          const squeeze = smooth(5, 18, Math.min(Math.abs(tips![d]), c[id + 'Ip'], c[id + 'Dip'] || 0))
          if (squeeze) relaxFold(p, rest.positions, data.topology, fold, squeeze)
        }
    }
    if (out.footPressure) delete out.footPressure
    if (changed && ground) {
      let min = Infinity
      for (let k = 1; k < p.length; k += 3) min = Math.min(min, p[k])
      if (min) {
        for (let k = 1; k < p.length; k += 3) p[k] -= min
        for (let k = 1; k < out.joints.length; k += 3) out.joints[k] -= min
      }
      if (load.left || load.right) {
        contact.apply(p, load)
        // Pressure belongs to this pose. The next call reuses the scratch map.
        out.footPressure = contact.pressure.slice()
      }
    }
    for (const leg of feet) if (leg.compliance) leg.contact!(p, leg.compliance, ground)
    return out
  }
  return deform
}
