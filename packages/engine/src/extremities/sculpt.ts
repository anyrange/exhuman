// Map anatomical controls to the fitted DNA skeleton and the welded surface.
// Prefixes include half-angle, joint-pad and tendon helper bones.
import {Quaternion, Vector3} from 'three'
import {clamp, smooth, topology, normals} from '../math/mesh.ts'
import {fingerProportions, fingerSections, thumbWeb} from './finger-shape.ts'
import {toeSections} from './toe-sections.ts'
import {controlsFor, digitControls, fingers, toes} from './controls.ts'
import type {Topology} from '../types/geometry.ts'
import type {DigitBody, DigitControlValues, DigitLine, DigitValues} from '../types/hands.ts'
import type {
  DigitDomain,
  DigitWarp,
  DomainPoint,
  DomainVertex,
  DomainWeb,
  FoldBody,
  SculptRest,
  XYZ,
} from '../types/feet.ts'

const bell = (v: number, c: number, r: number) => Math.exp(-((v - c) ** 2) / (r * r))
const band = (v: number, a: number, b: number, c: number, d: number) => smooth(a, b, v) * smooth(d, c, v)
const point = (a: ArrayLike<number>, k: number) => new Vector3().fromArray(a, k)
const unit = (q: Quaternion, i: number, s: number) => new Vector3().setComponent(i, s).applyQuaternion(q)
const dot = (p: XYZ, v: XYZ, o: XYZ) => (p.x - o.x) * v.x + (p.y - o.y) * v.y + (p.z - o.z) * v.z

function domain(data: DigitBody, hand: boolean, sign: number): DigitDomain {
  const {anchor, jointNames, offsets, jointIds, weights} = data
  const tag = sign > 0 ? '_l' : '_r'
  const names = hand ? fingers : toes
  const bone = (key: string) => jointNames.indexOf(key + tag)
  const root = bone(hand ? 'hand' : 'foot')
  const digitOf = jointNames.map(name => names.indexOf(name.split('_')[0]))
  const joints: DomainPoint[] = [],
    vertices: DomainVertex[] = [],
    pieces: number[][] = names.map(() => [])
  // Each surface sample carries the summed influence of each whole digit.
  // In the web spaces this retains the continuous blend across both sides.
  const influence = new Float32Array(5)
  for (let i = 0, k = 0; k < anchor.length; i++, k += 3) {
    if (sign * anchor[k] <= 0) continue
    if (hand ? Math.abs(anchor[k]) < 0.309 : anchor[k + 1] > 0.247) continue
    influence.fill(0)
    for (let j = offsets[i]; j < offsets[i + 1]; j++) {
      const d = digitOf[jointIds[j]]
      if (d !== -1) influence[d] += weights[j]
    }
    const parts: DomainPoint['parts'] = []
    for (let d = 0; d < 5; d++)
      if (influence[d] > 0.0001) {
        parts.push([d, influence[d]])
        if (influence[d] > 0.55) pieces[d].push(k)
      }
    const x = Math.abs(anchor[k]),
      z = anchor[k + 2]
    const crease = hand
      ? 0
      : band(z + 0.66 * (x - 0.152), 0.103, 0.131, 0.168, 0.187) * smooth(0.038, 0.019, anchor[k + 1])
    vertices.push({k, parts, crease})
  }
  for (let i = 1; i < jointNames.length; i++) {
    const name = jointNames[i]
    if (!name.endsWith(tag)) continue
    const d = digitOf[i]
    if (d < 0 && !(hand ? /^(hand|wrist|lowerarm)/ : /^(foot|ball|ankle|calf)/).test(name)) continue
    joints.push({k: i * 3, parts: d < 0 ? [] : [[d, 1]]})
  }
  // Opposing surfaces at the base of the little toe are very close in
  // space but separated by several edge rings along the plantar fold.
  const web: DomainWeb[] = []
  if (!hand) {
    const near = vertices.filter(({k}) => anchor[k + 1] < 0.035 && Math.abs(anchor[k]) > 0.171 && anchor[k + 2] > 0.092)
    for (const {k: i} of near) {
      const weight =
        band(Math.abs(anchor[i]), 0.181, 0.194, 0.207, 0.223) *
        band(anchor[i + 2], 0.113, 0.127, 0.142, 0.157) *
        smooth(0.028, 0.016, anchor[i + 1])
      if (!weight) continue
      const ids: number[] = [],
        weights: number[] = []
      let sum = 0
      for (const {k: j} of near) {
        const d =
          ((anchor[i] - anchor[j]) ** 2 + (anchor[i + 1] - anchor[j + 1]) ** 2 + (anchor[i + 2] - anchor[j + 2]) ** 2) /
          0.011 ** 2
        if (d >= 1) continue
        ids.push(j)
        weights.push((1 - d) ** 3)
        sum += weights.at(-1)!
      }
      const ridge =
        bell(Math.abs(anchor[i]), 0.197, 0.005) * bell(anchor[i + 2], 0.133, 0.006) * bell(anchor[i + 1], 0.012, 0.007)
      web.push({i, weight, ridge, ids: Uint32Array.from(ids), weights: Float32Array.from(weights, v => v / sum)})
    }
  }
  const controls = digitControls.filter(c => c.kind === 'shape' && c.area === (hand ? 'Hands' : 'Feet')).map(c => c.id)
  return {hand, sign, names, bone, root, vertices, joints, pieces, web, controls}
}

function digitFrame(
  rest: SculptRest,
  domain: DigitDomain,
  d: number,
  controls: DigitControlValues,
  adjacency: Topology,
  acrossAxis: Vector3,
) {
  const {hand, sign, bone, names, pieces} = domain,
    id = names[d]
  const finger = hand && d > 0
  const ids = finger ? [1, 2, 3] : hand ? [2, 3] : [1, 2]
  const chain = ids.map(i => bone(id + '_0' + i))
  const points = chain.map(i => point(rest.joints, i * 3))
  const last = points.at(-1)!
  const q = new Quaternion().fromArray(rest.rotations, 4 * chain.at(-1)!).normalize()
  const lateral = unit(q, 2, sign)
  const tangent = unit(q, 0, sign)
  const normal = unit(q, 1, hand ? sign : -sign)
  const lines: DigitLine[] = []
  let start = 0
  for (let k = 0; k < points.length; k++) {
    const origin = points[k],
      v = points[k + 1]?.clone().sub(origin) ?? tangent
    const length = points[k + 1] ? v.length() : Infinity
    v.normalize()
    // The cross product of two signed local axes loses the mirror sign.
    // Restore it so the right side uses the same normal as the pad center.
    const n = new Vector3()
      .crossVectors(lateral, v)
      .normalize()
      .multiplyScalar(hand ? sign : -sign)
    lines.push({origin, v, n, length, start})
    start += length
  }
  const sample = new Vector3()
  let maxT = 0.005,
    low = Infinity,
    high = -Infinity,
    left = Infinity,
    right = -Infinity
  for (const k of pieces[d]) {
    sample.fromArray(rest.positions, k)
    const t = dot(sample, tangent, last)
    maxT = Math.max(t, maxT)
    if (t <= 0.006) continue
    const y = dot(sample, normal, last),
      x = dot(sample, lateral, last)
    low = Math.min(low, y)
    high = Math.max(high, y)
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  const c = (key: string) => controls[id + key]
  const width = c('Width') * 0.01,
    depth = c('Depth') * 0.01,
    taper = c('Taper') * 0.01
  const pad = c('Pad') * 0.001,
    nailLength = c('NailLength') * 0.01,
    nailWidth = c('NailWidth') * 0.01
  const offset = c('Offset') * 0.001,
    len = c('Length') * 0.01
  const cy = (low + high) * 0.5,
    cx = (left + right) * 0.5
  const ry = Math.max(0.003, (high - low) * 0.5),
    rx = Math.max(0.003, (right - left) * 0.5)
  const total = lines.at(-1)!.start + maxT
  const near = points[0]
  const proportions =
    hand && fingerProportions(lines, maxT, len, c(finger ? 'PipPosition' : 'IpPosition'), c('DipPosition'))
  const sections = hand
    ? fingerSections(
        rest.positions,
        pieces[d],
        adjacency,
        lines,
        lateral,
        maxT,
        c('ShaftWidth'),
        c('JointWidth'),
        c('DistalJointWidth'),
        c('JointBias'),
        c('PipDefinition'),
      )
    : toeSections(
        rest.positions,
        pieces[d],
        adjacency,
        near,
        last,
        tangent,
        acrossAxis,
        sign,
        c('ShaftWidth'),
        c('JointWidth'),
        c('PulpWidth'),
        c('PulpBias'),
        {height: c('JointHeight'), shift: c('JointShift'), tilt: c('JointTilt')},
      )
  const knob = hand ? controls.knuckleHeight * 0.001 : 0
  const center = new Vector3()
  function apply(p: Vector3, delta: Vector3, alpha: number, across: Vector3, space: number, mesh: boolean) {
    // A continuous medial axis, extending past the final joint, drives
    // longitudinal growth. Accessory joint centers use the same deformation.
    let closest = Infinity,
      seg = lines[0],
      u = 0
    for (const line of lines) {
      const v = clamp(dot(p, line.v, line.origin), 0, line.length)
      const x = p.x - line.origin.x - v * line.v.x,
        y = p.y - line.origin.y - v * line.v.y,
        z = p.z - line.origin.z - v * line.v.z
      const dist = x * x + y * y + z * z
      if (dist < closest) {
        closest = dist
        seg = line
        u = v
      }
    }
    const axial = seg.start + u
    const t = axial / total
    const progress = dot(p, lines[0].v, near)
    const root = smooth(hand ? -0.021 : -0.012, hand ? 0.013 : 0.012, progress)
    const growth = id === 'littletoe' ? smooth(0.009, 0.028, progress) : smooth(-0.003, hand ? 0.014 : 0.021, progress)
    const x = dot(p, lateral, last) - cx
    const y = dot(p, seg.n, seg.origin) - cy
    const tip = smooth(0.48, 0.98, t)
    const shapeWeight = alpha * root
    if (len) {
      center.copy(seg.origin).addScaledVector(seg.v, u).sub(near)
      if (!hand) center.y = 0
      delta.addScaledVector(center, len * growth * alpha)
    }
    if (space || offset)
      delta.addScaledVector(across, (space + offset) * alpha * smooth(hand ? -0.045 : -0.018, 0.021, progress))
    if (width || taper) delta.addScaledVector(lateral, x * (width - taper * tip) * shapeWeight)
    if (depth) delta.addScaledVector(seg.n, y * depth * shapeWeight)
    if (proportions) proportions(p, delta, alpha)
    if (mesh && sections) sections(p, delta, alpha)
    if (!hand && mesh && controls.toeJointFullness) {
      // Center each small mound over its own joint, well behind the plate.
      // Preserve the sole, side walls, rest pivots and distal nail frame.
      const span = lines[1].start
      const knuckle = bell(progress, span, d ? 0.008 : 0.011) * smooth(0.24, 0.82, -y / ry)
      const crown = bell(x, 0, rx * 1.05) * smooth(0.36, 0.08, (progress - span) / maxT)
      delta.addScaledVector(normal, -controls.toeJointFullness * 0.001 * alpha * knuckle * crown)
    }
    if (knob) {
      const b =
        bell(axial, lines[1].start, 0.009) +
        0.67 * bell(axial, lines.at(-1)!.start, 0.007) +
        0.8 * bell(progress, 0, 0.012)
      delta.addScaledVector(seg.n, -knob * b * smooth(0.05, 0.75, -y / ry) * alpha)
    }
    if (t < 0.4) return
    const z = dot(p, tangent, last) / maxT
    const dorsal = -dot(p, normal, last) + cy
    if (pad) {
      const padMask = bell(z, 0.67, 0.36) * smooth(0.0, 0.78, -dorsal / ry) * bell(x, 0, rx * 0.94)
      delta.addScaledVector(normal, pad * padMask * shapeWeight)
    }
    // The nail beds are continuous with the original mesh. Only warp their
    // dorsal, distal footprint and leave the free margin nearly stationary.
    if (nailLength || nailWidth) {
      const bed = band(z, 0.14, 0.52, 0.9, 1.02) * smooth(0.11, 0.6, dorsal / ry) * smooth(1.02, 0.58, Math.abs(x / rx))
      delta.addScaledVector(tangent, (z - 0.92) * maxT * nailLength * shapeWeight * bed)
      delta.addScaledVector(lateral, x * nailWidth * shapeWeight * bed)
    }
  }
  return {apply, rx, width, offset}
}

function handWarp(rest: SculptRest, domain: DigitDomain, c: DigitControlValues): DigitWarp {
  const wrist = point(rest.joints, 3 * domain.root)
  const q = new Quaternion().fromArray(rest.rotations, 4 * domain.root).normalize()
  const axis = unit(q, 0, domain.sign),
    across = unit(q, 2, -domain.sign),
    pad = unit(q, 1, domain.sign)
  const length = dot(point(rest.joints, 3 * domain.bone('middle_01')), axis, wrist)
  // Scale the outer pad to the little finger's metacarpal and limit
  // compression on small hands. The wrist and finger roots stay fixed.
  const span = c.hypothenarWidth && -dot(point(rest.joints, 3 * domain.bone('pinky_01')), across, wrist)
  const width = span > 1e-5 ? clamp(c.hypothenarWidth * 0.001, -0.08 * span, 0.1 * span) : 0
  const web =
    c.thumbWebDepth &&
    thumbWeb(
      point(rest.joints, 3 * domain.bone('index_01')),
      point(rest.joints, 3 * domain.bone('thumb_02')),
      point(rest.joints, 3 * domain.bone('thumb_03')),
      axis,
      across,
      pad,
      c.thumbWebDepth,
    )
  return {
    across,
    apply(p: Vector3, delta: Vector3, mesh: boolean) {
      const t = dot(p, axis, wrist) / length,
        u = dot(p, across, wrist),
        v = dot(p, pad, wrist)
      if (t < -1.12) return
      const wristMask = bell(t, -0.04, 0.41) * smooth(-1.12, -0.5, t)
      const palm = smooth(-0.27, 0.69, t)
      const depth = band(t, -0.19, 0.42, 0.79, 1.3)
      const thenar = bell(t, 0.48, 0.39) * bell(u, 0.022, 0.022) * smooth(-0.006, 0.012, v)
      const outer = bell(t, 0.56, 0.42) * bell(u, -0.025, 0.023) * smooth(-0.006, 0.012, v)
      delta.addScaledVector(across, u * 0.01 * (c.wristWidth * wristMask + c.palmWidth * palm))
      delta.addScaledVector(
        pad,
        v * 0.01 * (c.wristDepth * wristMask + c.palmDepth * depth) +
          (c.thenar * thenar + c.hypothenar * outer) * 0.001,
      )
      delta.addScaledVector(axis, c.palmLength * 0.01 * length * smooth(0.02, 1.0, t))
      if (mesh && width) {
        const rim = width * band(t, 0.12, 0.54, 0.54, 0.73) * smooth(0.58, 1, -u / span)
        delta.addScaledVector(across, -rim)
        // Round the palm-facing edge without lifting the back of the hand.
        delta.addScaledVector(pad, 0.7 * rim * smooth(-0.3, 0.15, v / span))
      }
      if (mesh && web) web(p, delta)
    },
    axis,
  }
}

function footWarp(rest: SculptRest, domain: DigitDomain, c: DigitControlValues): DigitWarp {
  const ankle = point(rest.joints, 3 * domain.root)
  const axis = point(rest.joints, 3 * domain.bone('ball')).sub(ankle)
  axis.y = 0
  const length = axis.length()
  axis.normalize()
  const across = new Vector3(axis.z, 0, -axis.x).multiplyScalar(domain.sign)
  // These are soft tissue contours. Leave the skeleton and independent
  // toe settings in place, even when only one side of the ball fills out.
  const contours = c.innerBall || c.outerBall || c.instepFullness
  return {
    across,
    apply(p: Vector3, delta: Vector3, mesh: boolean) {
      const h = p.y / ankle.y,
        t = dot(p, axis, ankle) / length,
        u = dot(p, across, ankle)
      if (h > 2.6) return
      const ankleMask = bell(h, 1.12, 0.55) * smooth(2.45, 1.72, h)
      const bone = bell(h, 1.02, 0.22) * bell(t, -0.013, 0.23) * smooth(0.011, 0.026, Math.abs(u))
      const foot = smooth(1.11, 0.39, h)
      const heel = smooth(0.38, -0.04, t) * foot
      const mid = bell(t, 0.48, 0.3) * foot
      const ball = smooth(0.44, 0.92, t) * foot
      const tip = smooth(0.89, 1.56, t)
      const front = c.forefootWidth * ball - c.forefootTaper * tip
      const width = c.ankleWidth * ankleMask + c.heelWidth * heel + c.archWidth * mid + front
      delta.addScaledVector(across, u * 0.01 * width + c.ankleBone * 0.001 * bone * Math.sign(u))
      delta.addScaledVector(
        axis,
        t * length * c.ankleDepth * 0.01 * ankleMask - 0.001 * c.heelDepth * smooth(-0.13, -0.41, t) * foot,
      )
      // Medial/lateral shifts of the soft tissue envelope. Keep the heel
      // contact, ankle pivot and digital rays fixed, even when combined.
      if (mesh && (c.ankleOffset || c.archBend)) {
        const joint =
          bell(h, 1.18, 0.48) * bell(t, 0.055, 0.36) * band(h, 0.12, 0.62, 1.62, 2.25) * smooth(0.78, 0.46, t)
        const medial = smooth(0.035, -0.035, u)
        const arch = bell(t, 0.24 + 0.19 * medial, 0.25) * smooth(1.1, 0.56, h) * band(t, -0.19, 0.03, 0.61, 0.92)
        delta.addScaledVector(across, 0.001 * (c.ankleOffset * joint + c.archBend * arch))
      }
      if (mesh && c.toeWebDepth) {
        // Move the skin across both walls of each interdigital web as a
        // unit. Shorter outer rays start to taper earlier. No bone motion.
        const depth = (t - 1) * length + 0.34 * Math.max(0, u - 0.012)
        const arc = band(depth, -0.021, 0.007, 0.012, 0.034) * band(u, -0.036, -0.018, 0.035, 0.049)
        delta.addScaledVector(axis, c.toeWebDepth * 0.001 * arc * smooth(0.58, 0.31, h))
      }
      if (mesh && contours) {
        // The fifth metatarsal head lies behind the first. Fade before
        // the toe webs, and preserve the flat contact patch under the ball.
        const side = band(h, 0.025, 0.21, 0.34, 0.69)
        const inner = band(t, 0.35, 0.85, 0.91, 1.15) * smooth(-0.01, -0.039, u)
        const outer = band(t, 0.29, 0.72, 0.81, 1.01) * smooth(0.016, 0.049, u)
        delta.addScaledVector(across, 0.001 * side * (c.outerBall * outer - c.innerBall * inner))
        // Follow the sloping roof of the midfoot. The underside has its
        // own arch height channel and should never rise with this one.
        const top = band(t, 0.13, 0.48, 0.56, 0.99) * smooth(0.32, 0.68, h + 0.45 * t - 0.16)
        delta.y += 0.001 * c.instepFullness * top * bell(u, 0, 0.036)
      }
      const arch = bell(t, 0.48, 0.31) * smooth(0.021, -0.021, u) * smooth(0.88, 0.1, h)
      delta.y += c.archHeight * 0.001 * arch + p.y * 0.01 * c.ballDepth * bell(t, 0.946, 0.295) * foot
    },
  }
}

// Apply resting alignment in the fitted foot, after length and spacing. Use
// one continuous displacement field across the toe webs so facing surfaces
// move together instead of passing through each other on converging angles.
function alignFoot(
  site: DigitDomain,
  c: DigitControlValues,
  positions: Float32Array,
  joints: Float32Array,
  rotations: Float32Array,
  across: Vector3,
) {
  const {sign, bone} = site
  const forward = new Vector3(-across.z, 0, across.x).multiplyScalar(sign)
  const up = new Vector3(0, 1, 0),
    rad = Math.PI / 180
  const p = new Vector3(),
    delta = new Vector3(),
    v = new Vector3()
  const bent = new Vector3()
  const rays = toes.map((id, i) => {
    const a = bone(id + '_01'),
      b = bone(id + '_02')
    const origin = point(joints, 3 * a),
      span = point(joints, 3 * b).sub(origin)
    const length = span.dot(forward)
    let reach = length
    for (const k of site.pieces[i]) reach = Math.max(reach, dot(p.fromArray(positions, k), forward, origin))
    const yaw = c[id + 'Heading'] * rad
    const roll = i ? 0 : c.bigtoeRestRoll * rad
    // A converging hallux also has room to move at the metatarsal head.
    // An opening hallux can turn about its own base without this shift.
    const pivot = i ? 0.4 : yaw > 0 ? 0.68 : 0
    const shift = -Math.sin(yaw) * reach * pivot
    const turn = new Quaternion().setFromAxisAngle(up, sign * yaw)
    if (roll) turn.multiply(new Quaternion().setFromAxisAngle(span.clone().normalize(), sign * roll))
    // Distal angle is relative to the proximal shaft. Rotate the tip
    // frame at the IP joint without translating either joint centre.
    const tipYaw = c[id + 'TipHeading'] * rad
    const distal = tipYaw ? new Quaternion().setFromAxisAngle(up, sign * tipYaw) : null
    if (distal)
      new Quaternion()
        .fromArray(rotations, 4 * b)
        .premultiply(distal)
        .normalize()
        .toArray(rotations, 4 * b)
    if (yaw || roll) {
      const bind = new Quaternion()
      for (const j of [a, b])
        bind
          .fromArray(rotations, 4 * j)
          .premultiply(turn)
          .normalize()
          .toArray(rotations, 4 * j)
      origin
        .clone()
        .addScaledVector(across, shift)
        .toArray(joints, 3 * a)
      v.copy(span)
        .applyQuaternion(turn)
        .add(origin)
        .addScaledVector(across, shift)
        .toArray(joints, 3 * b)
    }
    return {origin, length, reach, turn, shift, span, distal, splay: span.dot(across), active: yaw || roll}
  })
  const hallux = rays[0].origin
  // Signed lateral distance from this ray's axis at the sample depth.
  const lateral = ({origin, length, splay}: {origin: Vector3; length: number; splay: number}) =>
    dot(p, across, origin) - splay * smooth(0, length, dot(p, forward, origin))
  for (const {k, parts} of site.vertices) {
    p.fromArray(positions, k)
    const z = dot(p, forward, hallux)
    if (z < -0.095) continue
    delta.set(0, 0, 0)
    // Interpolate across the nearest pair of axes. Both the dorsal and
    // plantar samples follow the same blend through each web.
    let remaining = 1,
      x = lateral(rays[0])
    for (let i = 0; i < rays.length && remaining > 0; i++) {
      const {origin, reach, turn, shift, active} = rays[i]
      const t = dot(p, forward, origin)
      let w = remaining
      if (i + 1 < rays.length && x > 0) {
        const next = lateral(rays[i + 1])
        w *= 1 - smooth(0.06, 0.94, x / Math.max(0.004, x - next))
        x = next
      }
      remaining -= w
      if (!active || !w || t < -0.065) continue
      // Continue the move into the ball, then fade through the midfoot.
      // Limit leverage beyond the tip of a much shorter neighboring toe.
      v.copy(p)
        .sub(origin)
        .addScaledVector(forward, clamp(t, 0, reach) - t)
      const influence = w * smooth(-0.065, 0, t)
      delta.addScaledVector(v, -influence)
      delta.addScaledVector(v.applyQuaternion(turn).addScaledVector(across, shift), influence)
    }
    // Only the connected skin follows a distal hinge. Sharing this rotation
    // by lateral distance would stretch a neighbouring pad across empty air.
    for (const [i, share] of parts) {
      const {origin, length, reach, span, turn, distal} = rays[i]
      if (!distal) continue
      const band = Math.min(0.007, 0.32 * length, 0.34 * (reach - length))
      const t = dot(p, forward, origin)
      if (band <= 0 || t <= length - band) continue
      v.copy(p).sub(origin).sub(span)
      bent.copy(v).applyQuaternion(distal).sub(v).applyQuaternion(turn)
      delta.addScaledVector(bent, share * smooth(length - band, length + band, t))
    }
    if (c.bigtoeProminence) {
      const inner = smooth(0.001, -0.011, dot(p, across, hallux))
      const mask = inner * bell(z, 0, 0.017) * bell(p.y, hallux.y, 0.013)
      delta.addScaledVector(across, -0.001 * c.bigtoeProminence * mask)
    }
    if (delta.y < 0) delta.y *= smooth(0, 0.007, p.y)
    p.add(delta).toArray(positions, k)
  }
}

export function createDigitSculpt(data: FoldBody) {
  const sites = [1, -1].map(sign => [domain(data, true, sign), domain(data, false, sign)])
  const adjacency = data.topology ?? topology(data.anchor.length / 3, data.triangles)
  const {neighbors, offsets} = adjacency
  const temp = new Float32Array(data.anchor.length)
  return function sculpt<R extends SculptRest>(rest: R, settings: DigitValues = {}) {
    const controls = ['left', 'right'].map(side => controlsFor(settings, side, 'shape'))
    if (!controls.some(Boolean)) return rest
    const positions = rest.positions.slice(),
      joints = rest.joints.slice()
    let rotations: Float32Array = rest.rotations
    const p = new Vector3(),
      delta = new Vector3()
    for (let h = 0; h < 2; h++) {
      const c = controls[h]
      if (!c) continue
      for (const site of sites[h]) {
        if (!site.controls.some(id => c[id])) continue
        const {hand} = site
        const frame = hand ? handWarp(rest, site, c) : footWarp(rest, site, c)
        const columns = site.names.map((_, i) => digitFrame(rest, site, i, c, adjacency, frame.across))
        const spacing = (hand ? c.fingerSpacing : c.toeSpacing - 0.004 * c.toePacking) * 0.001
        const spread = hand ? [0.95, 1.5, 0.5, -0.5, -1.5] : [-2, -1, 0, 1, 2]
        const spaces = spread.map(v => v * spacing)
        if (!hand) {
          // Thickening an individual toe displaces both neighbours. Preserve
          // the requested offset and let the remaining rays yield outward.
          const pad = columns.map(({rx, width, offset}, d) => {
            const id = site.names[d]
            const change = Math.max(0, width - 0.006 * c[id + 'Taper'])
            const pressure = Math.min(
              1,
              Math.abs(width) * 12 +
                Math.abs(offset) * 1e3 +
                0.1 *
                  (Math.abs(c[id + 'Taper']) +
                    Math.abs(c[id + 'Length']) +
                    Math.abs(c[id + 'Depth']) +
                    Math.abs(c[id + 'NailWidth'])) +
                Math.abs(c[id + 'Pad']) +
                Math.abs(c.forefootWidth) * 0.08 +
                Math.abs(c.forefootTaper) * 0.08 +
                Math.abs(c.toeSpacing),
            )
            // Preserve a margin for substantial thickening, even on
            // close-set feet. The first 1.2 mm can use open web space.
            const reserve = rx * change + 0.00038 * pressure + 0.000049 * Math.abs(c[id + 'Length'])
            return reserve - 0.01 * c.toePacking * Math.min(reserve + 0.0002, 0.00155)
          })
          const per = columns.map(({offset}, i) => spaces[i] + offset)
          const raw = per.slice()
          for (let i = 1; i < 5; i++) {
            const gap = pad[i - 1] + pad[i]
            const needed = gap - Math.max(0, per[i] - per[i - 1])
            if (needed > 0) {
              for (let j = 0; j < 5; j++) per[j] += (j < i ? -0.5 : 0.5) * needed
            }
          }
          for (let i = 1; i < 5; i++) {
            const deficit = pad[i - 1] + pad[i] - (per[i] - per[i - 1])
            if (deficit <= 0) continue
            const a = columns[i - 1].offset,
              b = columns[i].offset
            const fraction = a > 0 ? 0.1 : b < 0 ? 0.9 : 0.5
            for (let j = 0; j < 5; j++) per[j] += (j < i ? -fraction : 1 - fraction) * deficit
          }
          for (let i = 0; i < 5; i++) spaces[i] += per[i] - raw[i]
        }
        function move(src: Float32Array, dest: Float32Array, {k, parts}: DomainPoint, mesh: boolean) {
          p.fromArray(src, k)
          delta.set(0, 0, 0)
          frame.apply(p, delta, mesh)
          for (const [d, w] of parts) {
            columns[d].apply(p, delta, w, frame.across, spaces[d], mesh)
            if (hand && d === 0) {
              delta.addScaledVector(frame.across, w * c!.thumbPlacement * 0.001)
              delta.addScaledVector(frame.axis!, w * c!.thumbReach * 0.001)
            }
          }
          if (!hand && mesh && delta.y < 0) delta.y *= smooth(0, 0.007, p.y)
          dest[k] = p.x + delta.x
          dest[k + 1] = p.y + delta.y
          dest[k + 2] = p.z + delta.z
        }
        for (const v of site.vertices) move(rest.positions, positions, v, true)
        for (const b of site.joints) move(rest.joints, joints, b, false)
        // Smooth only the displacement, never the high-frequency source.
        const src = rest.positions
        for (const {k} of site.vertices) {
          const i = k / 3,
            end = offsets[i + 1]
          let x = 0,
            y = 0,
            z = 0
          for (let q = offsets[i]; q < end; q++) {
            const j = neighbors[q] * 3
            x += positions[j] - src[j]
            y += positions[j + 1] - src[j + 1]
            z += positions[j + 2] - src[j + 2]
          }
          const f = 0.36 / (end - offsets[i])
          temp[k] = positions[k] + 0.36 * (src[k] - positions[k]) + f * x
          temp[k + 1] = positions[k + 1] + 0.36 * (src[k + 1] - positions[k + 1]) + f * y
          temp[k + 2] = positions[k + 2] + 0.36 * (src[k + 2] - positions[k + 2]) + f * z
        }
        for (const {k} of site.vertices) {
          positions[k] = temp[k]
          positions[k + 1] = temp[k + 1]
          positions[k + 2] = temp[k + 2]
        }
        if (hand) continue
        // The ball-to-toe web is a folded, tightly sampled surface. Transport
        // changes over the fold instead of abruptly switching bones there.
        for (let pass = 0; pass < 9; pass++)
          for (const {k, crease} of site.vertices) {
            if (!crease) continue
            const i = k / 3,
              end = offsets[i + 1]
            let x = 0,
              y = 0,
              z = 0
            for (let q = offsets[i]; q < end; q++) {
              const j = neighbors[q] * 3
              x += positions[j] - src[j]
              y += positions[j + 1] - src[j + 1]
              z += positions[j + 2] - src[j + 2]
            }
            const w = crease * 0.96,
              f = w / (end - offsets[i])
            positions[k] = temp[k] + w * (src[k] - temp[k]) + f * x
            positions[k + 1] = temp[k + 1] + w * (src[k + 1] - temp[k + 1]) + f * y
            positions[k + 2] = temp[k + 2] + w * (src[k + 2] - temp[k + 2]) + f * z
          }
        for (const {i, ids, weights, weight, ridge} of site.web) {
          let x = 0,
            y = 0,
            z = 0,
            bx = 0,
            by = 0,
            bz = 0
          const anchor = data.anchor
          for (let a = 0; a < ids.length; a++) {
            const j = ids[a],
              r = weights[a]
            x += (positions[j] - src[j]) * r
            y += (positions[j + 1] - src[j + 1]) * r
            z += (positions[j + 2] - src[j + 2]) * r
            bx += (src[j] - anchor[j]) * r
            by += (src[j + 1] - anchor[j + 1]) * r
            bz += (src[j + 2] - anchor[j + 2]) * r
          }
          const pressure = 0.46 * ridge * smooth(0, 0.00016, Math.abs(x) + Math.abs(y) + Math.abs(z))
          x += pressure * (anchor[i] + bx - src[i])
          y += pressure * (anchor[i + 1] + by - src[i + 1])
          z += pressure * (anchor[i + 2] + bz - src[i + 2])
          temp[i] = positions[i] + weight * (src[i] + x - positions[i])
          temp[i + 1] = positions[i + 1] + weight * (src[i + 1] + y - positions[i + 1])
          temp[i + 2] = positions[i + 2] + weight * (src[i + 2] + z - positions[i + 2])
        }
        for (const {i} of site.web) {
          positions[i] = temp[i]
          positions[i + 1] = temp[i + 1]
          positions[i + 2] = temp[i + 2]
        }
        if (c.bigtoeProminence || c.bigtoeRestRoll || toes.some(id => c[id + 'Heading'] || c[id + 'TipHeading'])) {
          if (rotations === rest.rotations) rotations = rotations.slice()
          alignFoot(site, c, positions, joints, rotations, frame.across)
        }
      }
    }
    return {...rest, positions, joints, rotations, normals: normals(positions, data.triangles)}
  }
}
