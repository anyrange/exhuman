import type {EpicArchive} from '../types/engine.ts'
import type {RestShape} from '../types/frame.ts'
import type {ProfileOffset, ProfileOffsetRow} from '../types/survey.ts'
import {smooth} from '../math/mesh.ts'

export const profileOffsets: Record<string, ProfileOffsetRow> = {
  waistDepth: ['Waist forward', -22, 22],
  lumbarCurve: ['Lumbar arch', -14, 14],
  thighDepth: ['Upper thigh forward', -20, 20],
  seatBlend: ['Seat to thigh', -12, 12],
  shoulderDepth: ['Shoulder forward', -16, 16],
  shoulderRoot: ['Shoulder attachment', -10, 12],
  neckBlend: ['Nape transition', -10, 10],
}

const bell = (x: number, r: number): number => Math.exp(-((x / r) ** 2))
// Work in the unposed body. Use the same centerline field for skin and
// joints, but keep the local rear surface corrections off the skeleton.
export function profileField(
  data: Pick<EpicArchive, 'jointNames'>,
  rest: Pick<RestShape, 'joints'>,
  config: Readonly<Record<string, number>>,
): ProfileOffset | undefined {
  if (!Object.keys(profileOffsets).some(id => config[id])) return
  function value(id: string): number {
    const [, min, max] = profileOffsets[id]
    return Number.isFinite(config[id]) ? Math.max(min, Math.min(max, config[id])) : 0
  }
  const waist = value('waistDepth'),
    arch = value('lumbarCurve')
  const thigh = value('thighDepth'),
    seat = value('seatBlend')
  const shoulder = value('shoulderDepth'),
    root = value('shoulderRoot'),
    nape = value('neckBlend')
  const height = (id: string): number => rest.joints[3 * data.jointNames.indexOf(id) + 1] * 1000
  const hip = height('thigh_l'),
    leg = hip - height('calf_l'),
    trunk = height('neck_01') - hip
  if (!(leg > 100 && trunk > 150)) return
  return (y: number, z: number, arm: number, ax: number, ay: number, joint: boolean): number => {
    const core = 1 - arm
    const up = (y - hip) / trunk,
      down = (hip - y) / leg
    let dz = shoulder * arm
    if (waist) dz += waist * core * bell(up - 0.18, 0.15)
    if (thigh) dz += thigh * core * bell(down - 0.44, 0.22)
    if (!joint) {
      const rear = smooth(4, -67, z)
      if (arch) dz += arch * rear * core * bell(up - 0.29, 0.21)
      if (seat) dz -= seat * rear * core * bell(down - 0.3, 0.115) * smooth(0.008, 0.07, ax)
      if (nape) dz -= nape * rear * bell(ay - 1.416, 0.052) * smooth(0.16, 0.055, ax)
      if (root) dz += root * bell(ax - 0.16, 0.066) * bell(ay - 1.355, 0.075) * Math.tanh((z + 15) / 40)
    }
    return dz
  }
}
