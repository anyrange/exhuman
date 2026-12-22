// A short-range, displacement-driven plantar contact model. Positions are
// welded, in world metres. Floor height is independent of the camera. There
// is no implicit re-registration or inferred weight on a lifted foot.
import {smooth, clamp} from '../math/mesh.ts'
import {toes} from './controls.ts'
import type {FootLoad} from '../types/feet.ts'
import type {EpicArchive} from '../types/engine.ts'

export function createFootContact(data: Pick<EpicArchive, 'anchor' | 'jointIds' | 'jointNames' | 'offsets'>) {
  const {anchor, jointIds, jointNames, offsets} = data
  const pressure = new Float32Array(anchor.length / 3)
  const feet = ['left', 'right'].map((side, h) => {
    const sign = h ? -1 : 1,
      groups = Array.from({length: 8}, (): number[] => [])
    for (let i = 0, k = 0; k < anchor.length; i++, k += 3) {
      if (anchor[k] * sign <= 0 || anchor[k + 1] > 0.117) continue
      const d = toes.indexOf(jointNames[jointIds[offsets[i]]].split('_')[0])
      const g = d < 0 ? (anchor[k + 2] < 0.019 ? 5 : anchor[k + 2] < 0.074 ? 6 : 7) : d
      groups[g].push(k)
    }
    // Protect the interdigital seams. On a tightly fitted foot there may
    // be less than a tenth of a millimetre of clearance at the inner edge.
    const freedom = new Float32Array(pressure.length)
    for (let d = 0; d < 5; d++)
      for (const k of groups[d]) {
        let nearest = 0.006 ** 2
        for (const j of [d - 1, d + 1]) {
          if (j < 0 || j >= 5) continue
          for (const m of groups[j]) {
            const x = anchor[k] - anchor[m],
              y = anchor[k + 1] - anchor[m + 1],
              z = anchor[k + 2] - anchor[m + 2]
            nearest = Math.min(nearest, x * x + y * y + z * z)
          }
        }
        freedom[k / 3] = smooth(0.003, 0.006, Math.sqrt(nearest))
      }
    return {side, groups, freedom}
  })
  function apply(positions: Float32Array, {floor = 0, load = 1, left = load, right = load}: FootLoad = {}) {
    const p = positions
    pressure.fill(0)
    for (const {side, groups, freedom} of feet) {
      const amount = clamp(side === 'left' ? left : right, 0, 1)
      if (!amount) continue
      for (const [id, group] of groups.entries()) {
        const pad = id === 5 ? 0.019 : id >= 6 ? 0.013 : id === 0 ? 0.01 : 0.0075
        let sx = 0,
          sz = 0,
          n = 0
        for (const k of group) {
          const w = smooth(pad, 0, p[k + 1] - floor)
          sx += w * p[k]
          sz += w * p[k + 2]
          n += w
        }
        if (n < 1e-6) continue
        sx /= n
        sz /= n
        for (const k of group) {
          const y = p[k + 1] - floor
          if (y >= pad * 1.3) continue
          const weight = amount * smooth(pad, 0, y)
          pressure[k / 3] = weight
          // Compress the soft bottom band and distribute the lost height
          // laterally around the local centre of the loaded patch.
          const expansion = amount * smooth(0, pad * 0.42, y) * smooth(pad * 1.3, pad * 0.45, y)
          const dx = p[k] - sx,
            dz = p[k + 2] - sz
          const bulge =
            expansion *
            (id < 5 ? freedom[k / 3] : 1) *
            Math.min(0.069, (pad * 0.052) / Math.max(0.001, Math.hypot(dx, dz)))
          p[k] += dx * bulge
          p[k + 2] += dz * bulge
          p[k + 1] = floor + Math.max(0, y) * (1 - 0.55 * weight)
        }
      }
    }
    return p
  }
  return {apply, pressure}
}
