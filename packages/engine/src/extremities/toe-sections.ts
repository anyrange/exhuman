import {Vector3} from 'three'
import {clamp, smooth} from '../math/mesh.ts'
import type {Topology} from '../types/geometry.ts'
import type {DigitField} from '../types/hands.ts'
import type {ToeSlice} from '../types/feet.ts'

// Material coordinates on the fitted, unposed mesh. Adjust cross-sections
// around their own centers while leaving the joint pivots in place.
export function toeSections(
  positions: ArrayLike<number>,
  piece: number[],
  adjacency: Topology,
  base: Vector3,
  joint: Vector3,
  tangent: Vector3,
  across: Vector3,
  sign: number,
  shaft: number,
  knuckle: number,
  pulp: number,
  bias: number,
  {height = 0, shift = 0, tilt = 0}: {height?: number; shift?: number; tilt?: number} = {},
): DigitField | null {
  const raised = height || shift || tilt
  if (!(shaft || knuckle || pulp || bias || raised) || !piece.length) return null
  const v = new Vector3()
  let reach = 0
  for (const k of piece) reach = Math.max(reach, v.fromArray(positions, k).sub(joint).dot(tangent))
  if (reach < 0.001) return null
  const axis = joint.clone().sub(base).addScaledVector(tangent, reach)
  const end = axis.length()
  axis.normalize()
  const hinge = v.subVectors(joint, base).dot(axis)
  if (hinge < 0.001 || end - hinge < 0.001) return null
  const side = across.clone().addScaledVector(axis, -axis.dot(across)).normalize()
  const up = new Vector3().crossVectors(axis, side).multiplyScalar(sign)
  const tip = end - hinge
  const stations = [0, 0.6 * hinge, hinge, hinge + 0.32 * tip, hinge + 0.69 * tip, end]
  const scales = [0, shaft, knuckle, 0.42 * knuckle + 0.58 * pulp, pulp, pulp]
  const {neighbors, offsets} = adjacency
  // Intersect edges, not a band of vertices: the latter depends on
  // tessellation density and drifts toward the larger neighboring section.
  const a = new Vector3(),
    b = new Vector3()
  const slices = stations.map((t): ToeSlice | null => {
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity
    for (const k of piece) {
      a.fromArray(positions, k).sub(base)
      const z = a.dot(axis)
      for (let j = offsets[k / 3]; j < offsets[k / 3 + 1]; j++) {
        b.fromArray(positions, 3 * neighbors[j]).sub(base)
        const w = b.dot(axis)
        if (z === w || t < Math.min(z, w) || t > Math.max(z, w)) continue
        v.lerpVectors(a, b, (t - z) / (w - z))
        const x = v.dot(side),
          y = v.dot(up)
        left = Math.min(left, x)
        right = Math.max(right, x)
        bottom = Math.min(bottom, y)
        top = Math.max(top, y)
      }
    }
    if (!(right > left)) return null
    return {x: (left + right) * 0.5, y: (top + bottom) * 0.5, rx: (right - left) * 0.5, ry: (top - bottom) * 0.5}
  })
  // The web and terminal vertex may not have complete sections. Continue
  // the closest measured diameter there, fading its influence at both ends.
  if (!slices.some(Boolean)) return null
  for (let j = 1; j < slices.length; j++) slices[j] ??= slices[j - 1]
  for (let j = slices.length - 2; j >= 0; j--) slices[j] ??= slices[j + 1]
  return (point, delta, weight) => {
    v.subVectors(point, base)
    const t = v.dot(axis)
    if (t <= 0 || t >= end) return
    let i = 0
    while (stations[i + 1] < t) i++
    const q = smooth(stations[i], stations[i + 1], t)
    const lo = slices[i]!,
      hi = slices[i + 1]!
    const x = v.dot(side) - (lo.x + q * (hi.x - lo.x))
    const y = v.dot(up) - (lo.y + q * (hi.y - lo.y))
    const rx = Math.max(0.002, lo.rx + q * (hi.rx - lo.rx))
    const ry = Math.max(0.002, lo.ry + q * (hi.ry - lo.ry))
    const u = x / rx,
      h = y / ry
    // Shift the dorsal crest separately from the toe's axis. Tilt is the
    // extra rise in mm at the medial shoulder, falling away laterally.
    // Taper out on the distal phalanx before the main nail-bearing area.
    if (raised && h > -0.12) {
      const d = (t - hinge) / tip
      const band = smooth(-0.25, 0.1, d) * smooth(0.64, 0.25, d)
      const cap = band * smooth(-0.12, 0.75, h) * weight * 0.001
      // Narrow toes have less tissue available. Bound the combined
      // downward shear so even opposing edits cannot invert the cap.
      const widthMM = 1000 * rx,
        depthMM = 1000 * ry
      const drop = Math.abs(tilt) * (1 + Math.abs(shift) / widthMM) - height
      const gain = Math.min(
        1,
        (0.33 * widthMM) / Math.max(0.01, Math.abs(shift)),
        (0.43 * depthMM) / Math.max(0.01, drop),
        (0.6 * depthMM) / Math.max(0.01, height + Math.abs(tilt)),
      )
      delta.addScaledVector(side, cap * gain * shift)
      delta.addScaledVector(up, cap * gain * (height - tilt * clamp(u, -1, 1)))
    }
    // A broader pulp extends around the sides and underneath the nail.
    // Bias changes the two half-widths in opposite directions, with zero
    // shear on the axis. Preserve the dorsal bed through the transition.
    const distal = smooth(hinge, hinge + 0.58 * tip, t)
    const bed = 1 - smooth(hinge - 0.08 * tip, hinge + 0.24 * tip, t) * smooth(0.02, 0.56, h)
    const scale = scales[i] + q * (scales[i + 1] - scales[i]) + bias * distal * clamp(u, -1, 1)
    const fade = smooth(0.03 * hinge, 0.46 * hinge, t) * smooth(end, end - 0.15 * tip, t)
    delta.addScaledVector(side, x * 0.01 * scale * weight * fade * bed)
  }
}
