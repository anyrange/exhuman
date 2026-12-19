import {Quaternion, Vector3} from 'three'
import {smooth} from '../math/mesh.ts'
import type {DigitValues, WristPose, WristSite} from '../types/B09.ts'

// The direction back to the elbow in the hand frame measures actual wrist
// bend, including a base pose or animation. Ignore rigid motion of the arm.
function frame({joints, rotations}: Omit<WristPose, 'positions'>, {hand, forearm, cmc, mcp, sign}: WristSite) {
  if (!joints || !rotations) return
  const rotation = new Quaternion().fromArray(rotations, 4 * hand)
  const norm = rotation.lengthSq()
  if (!Number.isFinite(norm) || norm < 1e-10) return
  rotation.normalize()
  const origin = new Vector3().fromArray(joints, 3 * hand)
  const axis = new Vector3().fromArray(joints, 3 * forearm).sub(origin)
  const length = axis.length()
  if (!Number.isFinite(length) || length < 1e-6) return
  const inverse = rotation.clone().conjugate()
  axis.applyQuaternion(inverse).multiplyScalar(sign / length)
  let thumb: number | undefined
  if (cmc >= 0 && mcp >= 0) {
    const ray = new Vector3().fromArray(joints, 3 * mcp).sub(new Vector3().fromArray(joints, 3 * cmc))
    const span = ray.length()
    if (Number.isFinite(span) && span > 1e-6) thumb = (sign * ray.applyQuaternion(inverse).z) / span
  }
  return {origin, rotation, inverse, axis, length, thumb}
}

const bell = (x: number, y: number, a: number, b: number, w: number, h: number) =>
  Math.exp(-0.5 * (((x - a) / w) ** 2 + ((y - b) / h) ** 2))

// Cache material points in a mirrored wrist frame. X runs toward the
// fingers, Y toward the palm and Z toward the little finger. Scale the
// support patch and its displacement together with the fitted forearm.
function patch(
  positions: ArrayLike<number>,
  {origin, inverse, length}: {origin: Vector3; inverse: Quaternion; length: number},
  sign: number,
) {
  const scale = 0.105 * length,
    span = 4 * scale
  const v = new Vector3(),
    outer: number[] = [],
    thenar: number[] = []
  for (let k = 0; k < positions.length; k += 3) {
    v.fromArray(positions, k).sub(origin)
    if (Math.abs(v.x) > span || Math.abs(v.y) > span || Math.abs(v.z) > span) continue
    const {x, y, z} = v.applyQuaternion(inverse).multiplyScalar(sign / scale)
    if (z < -0.2) {
      // Follow the oblique first metacarpal. Tuck its proximal pad toward
      // the palm, fading before the thumb hinge and across the palm.
      const band = Math.exp(-0.5 * ((y - 0.54 * x + 0.22) / 0.46) ** 2)
      const mask =
        smooth(-0.3, 1.02, x) *
        smooth(2.67, 1.9, x) *
        smooth(-0.49, 1.63, -z - 0.78 * x) *
        band *
        smooth(-0.2, -0.65, z)
      const weight = mask * scale * sign
      if (weight) thenar.push(k, 0.08 * weight, 0.13 * weight, 0.135 * weight)
      continue
    }
    const mask =
      smooth(0.31, 0.9, z) *
      smooth(1.95, 1.55, z) *
      smooth(1.08, 0.63, Math.abs(y)) *
      smooth(2.16, 1.78, x) *
      smooth(-2.9, -2.15, x)
    if (!mask) continue
    // Retain the ulnar head and let soft tissue spread into the shaft,
    // the palmar pad and the heel of the hand instead of raising a ridge.
    const head = bell(x, y, -0.02, -0.37, 0.35, 0.36)
    const shaft = bell(x, y, -0.56, -0.57, 0.53, 0.46)
    const pad = bell(x, y, -0.23, 0.28, 0.46, 0.38)
    const heel = bell(x, y, 0.72, -0.13, 0.55, 0.4)
    const weight = mask * scale * sign
    outer.push(
      k,
      weight * (0.1 * head - 0.06 * shaft - 0.1 * pad + 0.08 * heel),
      weight * (0.1 * shaft + 0.035 * pad - 0.07 * heel),
      weight * (0.135 * head - 0.05 * shaft + 0.045 * pad - 0.055 * heel),
    )
  }
  return {outer, thenar}
}

export function createWristRelief({jointNames}: {jointNames: string[]}) {
  const sides = (['left', 'right'] as const)
    .map((side, i): WristSite => {
      const tag = i ? '_r' : '_l'
      return {
        side,
        sign: i ? -1 : 1,
        hand: jointNames.indexOf('hand' + tag),
        cmc: jointNames.indexOf('thumb_01' + tag),
        mcp: jointNames.indexOf('thumb_02' + tag),
        forearm: jointNames.indexOf('lowerarm' + tag),
        cache: new WeakMap<WristPose, {outer: number[]; thenar: number[]}>(),
      }
    })
    .filter(({hand, forearm}) => hand >= 0 && forearm >= 0)
  const delta = new Vector3()
  function apply(p: Float32Array, points: number[], rotation: Quaternion, gain: number) {
    if (!gain) return
    for (let i = 0; i < points.length; i += 4) {
      const k = points[i]
      delta
        .fromArray(points, i + 1)
        .applyQuaternion(rotation)
        .multiplyScalar(gain)
      p[k] += delta.x
      p[k + 1] += delta.y
      p[k + 2] += delta.z
    }
  }
  return function relieve<F extends WristPose>(
    out: F,
    values: DigitValues | null | undefined,
    rest?: WristPose | null,
  ): F {
    const p = out?.positions
    if (!values || !p?.length || p.length !== rest?.positions?.length || p === rest!.positions) return out
    if (p.buffer && p.buffer === rest!.positions.buffer) return out
    for (const site of sides) {
      const amount = (values[site.side]?.wristSupport ?? values.wristSupport) as number
      if (!Number.isFinite(amount) || amount <= 0) continue
      const base = frame(rest!, site),
        posed = frame(out, site)
      if (!base || !posed) continue
      // Extension compresses the outer wrist with ulnar deviation. The
      // opposing pad only needs support when the thumb draws inward.
      const bend = smooth(0.21, 0.425, base.axis.y - posed.axis.y)
      const tilt = smooth(0.225, 0.43, posed.axis.z - base.axis.z)
      const tuck = base.thumb == null || posed.thumb == null ? 0 : smooth(0.135, 0.235, posed.thumb - base.thumb)
      const gain = bend * Math.min(100, amount) * 0.01
      if (!gain || (!tilt && !tuck)) continue
      let points = site.cache.get(rest!)
      if (!points) {
        points = patch(rest!.positions, base, site.sign)
        site.cache.set(rest!, points)
      }
      apply(p, points.outer, posed.rotation, gain * tilt)
      apply(p, points.thenar, posed.rotation, gain * tuck)
    }
    return out
  }
}
