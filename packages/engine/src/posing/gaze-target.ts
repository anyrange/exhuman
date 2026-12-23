// Where the eyes have to turn to look at a point, whatever the head and body do.
// After Humanoit's posing/gaze-target.js (MIT, see NOTICE).
import {Box3, Matrix4, Vector3} from 'three'
import {headFrame} from '../head/projection.ts'
import type {BodyFrame, HeadFrame} from '../types/frame.ts'

/** Full travel of the look controls, in degrees. */
const travel = {side: 40, down: 40, up: 30}
// Adding 0 turns -0 into 0.
const clamp = (n: number) => Math.max(-1, Math.min(1, n)) + 0

function faceFrame(points: ArrayLike<number>): Matrix4 {
  const middle = new Vector3().fromArray(points, 3 * 9958).lerp(new Vector3().fromArray(points, 3 * 15954), 0.5)
  return headFrame(points).setPosition(middle)
}

/** The point between the posed eyes, with the axes of the head. */
export function eyeFrame({
  head,
  positions,
}: Pick<BodyFrame, 'positions'> & {
  head?: Pick<HeadFrame, 'anchor' | 'eyeLeft' | 'eyeRight'> | null | undefined
}): Matrix4 | null {
  if (!head?.eyeLeft?.length || !head.eyeRight?.length) return null
  const world = faceFrame(positions).multiply(faceFrame(head.anchor).invert())
  const centre = (eye: ArrayLike<number>) => new Box3().setFromArray(eye).getCenter(new Vector3()).applyMatrix4(world)
  return world.setPosition(centre(head.eyeLeft).lerp(centre(head.eyeRight), 0.5))
}

/** The gaze that aims at a point, x to the right of the character and y up. `null` for a point behind the face. */
export function gazeAt(eyes: Matrix4, point: Vector3): {x: number; y: number; limited: boolean} | null {
  const {x, y, z} = point.clone().applyMatrix4(eyes.clone().invert())
  if (!Number.isFinite(x + y + z) || z <= 1e-6) return null
  const yaw = (Math.atan2(-x, z) * 180) / Math.PI,
    pitch = (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI
  const u = yaw / travel.side,
    v = pitch / (pitch < 0 ? travel.down : travel.up)
  return {x: clamp(u), y: clamp(v), limited: Math.abs(u) > 1 || Math.abs(v) > 1}
}
