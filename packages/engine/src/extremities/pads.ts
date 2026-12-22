import {Quaternion, Vector3} from 'three'
import {smooth} from '../math/mesh.ts'
import type {DigitBody, PosedBuffers} from '../types/hands.ts'

// The outer toe lies lower than its neighbour in the fitted bind. During
// extension the pads can pass through one another before the rays diverge.
// Resolve this short interval along the posed transverse axis of the foot.
// Keep the keyed joint rotations unchanged.
export function createToeContact(data: DigitBody, sign: number) {
  const {anchor, jointNames, offsets, jointIds, weights} = data
  const joint = jointNames.indexOf('ball' + (sign > 0 ? '_l' : '_r'))
  const small: number[] = [],
    adjacent: number[] = [],
    target: [number, number][] = []
  for (let k = 0; k < anchor.length; k += 3) {
    const x = anchor[k] * sign,
      y = anchor[k + 1],
      z = anchor[k + 2]
    if (x < 0.177 || y > 0.038 || z < 0.128) continue
    const v = k / 3
    let w = 0
    for (let j = offsets[v]; j < offsets[v + 1]; j++) {
      if (jointNames[jointIds[j]].startsWith('littletoe_')) w += weights[j]
    }
    if (w > 0.001) target.push([k, smooth(0.128, 0.142, z) * smooth(0.001, 0.72, w)])
    if (z < 0.138 || z > 0.166 || y > 0.027) continue
    if (w > 0.66 && x < 0.207) small.push(k)
    if (x > 0.187 && jointNames[jointIds[offsets[v]]].startsWith('ringtoe_')) adjacent.push(k)
  }
  const q = new Quaternion(),
    axis = new Vector3()
  return function resolve(out: PosedBuffers, controls: Record<string, number>) {
    const pressure = Math.max(controls.littletoeMtp, -controls.littletoeIp, -0.22 * controls.toeCurl)
    if (pressure <= 0) return
    q.fromArray(out.rotations, 4 * joint)
    axis.set(0, 0, -sign).applyQuaternion(q)
    const p = out.positions
    let gap = 0
    for (const i of small)
      for (const j of adjacent) {
        const x = p[i] - p[j],
          y = p[i + 1] - p[j + 1],
          z = p[i + 2] - p[j + 2]
        const normal = x * axis.x + y * axis.y + z * axis.z
        if (normal > 0.00036) continue
        const lateral = x * x + y * y + z * z - normal * normal
        gap = Math.max(gap, 0.00036 - normal - 112 * lateral)
      }
    if (!gap) return
    const amount = Math.min(0.00195, gap) * smooth(0, 3, pressure)
    for (const [k, w] of target) {
      p[k] += w * amount * axis.x
      p[k + 1] += w * amount * axis.y
      p[k + 2] += w * amount * axis.z
    }
  }
}
