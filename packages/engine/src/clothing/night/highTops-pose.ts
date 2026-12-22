import {Quaternion, Vector3} from 'three'
import type {NightBody, NightCut, NightFrame} from '../../types/night-outerwear.ts'
import {smooth} from '../sand-finish.ts'

// Paired footwear is authored with the left shoe first, then its mirrored right.
// A rigid outsole follows the ankle. Blend the quarters toward the shin
// around that same pivot so a flexed ankle cannot pull apart the eyelets
// or stretch the bow across contact triangles on opposite sides of a fold.
export const pose = (
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
): void => posePair(cut, ref, frame, body, positions, 1)

/** `give` is how much of the ankle's bend the collar takes: all of a shaft, little of a low cut. */
export function posePair(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
  give: number,
): void {
  const p = new Vector3(),
    rotation = new Quaternion()
  const half = positions.length / 2
  for (const side of [0, 1]) {
    const joint = (name: string) => body.jointNames.indexOf(name + (side ? '_r' : '_l'))
    const foot = joint('foot'),
      shin = joint('calf_twist_01')
    const delta = (i: number) =>
      new Quaternion()
        .fromArray(frame.rotations, i * 4)
        .multiply(new Quaternion().fromArray(ref.rotations, i * 4).invert())
    const sole = delta(foot),
      collar = delta(shin < 0 ? joint('calf') : shin)
    const pivot = new Vector3().fromArray(ref.joints, foot * 3)
    const ankle = new Vector3().fromArray(frame.joints, foot * 3)
    const size = (ref.stature || 169) / 169
    for (let i = side * half; i < (side + 1) * half; i += 3) {
      p.fromArray(cut.positions, i).sub(pivot)
      const bend = give * smooth((p.y / size + 0.062) / 0.148) * (1 - smooth((p.z / size - 0.052) / 0.094))
      rotation.copy(sole).slerp(collar, bend)
      p.applyQuaternion(rotation).add(ankle).toArray(positions, i)
    }
  }
}
