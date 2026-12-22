import {smooth} from '../math/mesh.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {RestShape} from '../types/frame.ts'
import type {SculptAmounts} from '../types/epic.ts'
import type {NumericArray} from '../types/geometry.ts'

// A circumference alone cannot describe the profile of an arm. In each
// segment's local section, scale the width and depth independently so the
// profile can be tuned while preserving the elbow and wrist trajectories.
function section(
  start: number,
  end: number,
  p: NumericArray,
  upper: boolean,
  profile: ((t: number) => number) | null,
): (pos: Float32Array, i: number, x: number, y: number, z: number, strength: number, gain: number) => void {
  const dx = p[end] - p[start],
    dy = p[end + 1] - p[start + 1],
    dz = p[end + 2] - p[start + 2]
  const len = Math.hypot(dx, dy, dz),
    ux = dx / len,
    uy = dy / len,
    uz = dz / len
  const q = Math.hypot(ux, uy)
  const ax = -uy / q,
    ay = ux / q
  const bx = -uz * ay,
    by = uz * ax,
    bz = ux * ay - uy * ax
  return function warp(
    pos: Float32Array,
    i: number,
    x: number,
    y: number,
    z: number,
    strength: number,
    gain: number,
  ): void {
    const vx = x - p[start],
      vy = y - p[start + 1],
      vz = z - p[start + 2]
    const t = (vx * ux + vy * uy + vz * uz) / len
    const mask = upper ? smooth(-0.19, 0.27, t) * smooth(1.06, 0.78, t) : smooth(-0.2, 0.21, t) * smooth(0.98, 0.43, t)
    // Independent local gains retain the fitted elbow and wrist centers.
    const local = profile ? profile(t) : 0
    if (!mask && !local) return
    const a = (vx * ax + vy * ay) * (0.18 * strength * mask + local * gain)
    const b = (vx * bx + vy * by + vz * bz) * (-0.072 * strength * mask)
    pos[i] += a * ax + b * bx
    pos[i + 1] += a * ay + b * by
    pos[i + 2] += b * bz
  }
}
export function armSections(
  data: EpicArchive,
  rest: Pick<RestShape, 'joints'>,
  detail: SculptAmounts,
  p: Float32Array,
  joints: Float32Array,
): void {
  const fore = (detail.forearmProfile || 0) * 0.01,
    upper = (detail.armProfile || 0) * 0.01
  const {armCap = 0, wristTaper = 0, forearmTaper = 0} = detail
  if (!fore && !upper && !armCap && !wristTaper && !forearmTaper) return
  const cap = armCap ? (t: number) => armCap * 0.01 * smooth(-0.1, 0.19, t) * smooth(0.53, 0.32, t) : null
  const taper =
    wristTaper || forearmTaper
      ? (t: number) =>
          0.01 *
          (wristTaper * smooth(0.71, 0.99, t) * smooth(1.26, 1.02, t) +
            forearmTaper * smooth(0.19, 0.47, t) * smooth(0.71, 0.49, t))
      : null
  const name = (k: string): number => 3 * data.jointNames.indexOf(k)
  const base = rest.joints
  for (const s of [1, -1]) {
    const sign = s === 1 ? '_l' : '_r'
    const e = name('lowerarm' + sign),
      w = name('hand' + sign),
      u = name('upperarm' + sign)
    const forearm = section(e, w, base, false, taper),
      arm = section(u, e, base, true, cap)
    const transform = (pos: Float32Array, i: number, f: number): void => {
      const x = pos[i],
        y = pos[i + 1],
        z = pos[i + 2]
      arm(pos, i, x, y, z, upper * f, f)
      forearm(pos, i, x, y, z, fore * f, f)
    }
    for (let v = 0; v < data.vertexCount; v++) {
      const i = v * 3
      if (data.anchor[i] * s < 0.138 || data.anchor[i + 1] < 0.901) continue
      const r = data.regions
      const gain = Math.min(1, r.bicep[v] + r.elbow[v] + r.forearm[v] + r.wrist[v])
      if (gain > 0) transform(p, i, gain)
    }
    for (let j = 0; j < data.jointNames.length; j++) {
      const key = data.jointNames[j]
      if (key.endsWith(sign) && /^(lowerarm|upperarm|wrist)_/.test(key) && 3 * j !== e && 3 * j !== u)
        transform(joints, j * 3, 1)
    }
  }
}
