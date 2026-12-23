// Smooth ankle boots on a block heel, with a zip at the inner side.
import {bell, mix} from '../sand-finish.ts'
import {shoeCut, shoePose, shoeRegions, type ShoeStyle} from './leather-shoes.ts'

const {PI, abs} = Math
export const regions = {
  ...shoeRegions('#161618', '#121213', {gloss: 0.47}),
  zip: {
    name: 'Zip',
    fabric: 'woven',
    color: '#6f6f73',
    material: {roughness: 0.35, metalness: 0.7, weaveContrast: 0, weaveNormalStrength: 0},
  },
}
export const keeps = ['zip']
const top = 152
const style: ShoeStyle = {
  rim: a => top - 9 * bell((a - 1.57) / 0.5) + 3 * bell((a - PI) / 0.5),
  sole: {ball: 7, heel: 42, lip: 1.8},
  give: 1,
  details({seat, sheet, pipe, thread}) {
    const ridge = [
      [-1.3, 0, 0.2],
      [-0.4, 0.8, 0],
      [0.4, 0.8, 0],
      [1.1, -0.1, 0.6],
    ] as const
    const seam = (t: (u: number) => number, low: number, high: number) =>
      sheet(
        'details',
        3,
        60,
        (_, v, i) => seat(t(v) + ridge[i][0] / 38, mix(low, high, v), ridge[i][1]),
        false,
        (_, _v, i) => ridge[i][2],
      )
    seam(() => PI, 45, top + 1)
    // Front and back meet along the outer side; the zip closes the inner one.
    seam(u => 1.62 - 0.1 * u, 32, top - 9)
    seam(u => -1.95 + 0.12 * u, 40, top - 9)
    thread(u => seat(1.72 - 0.1 * u, mix(34, top - 10, u), 0.4), 40)
    pipe('zip', u => seat(-1.62 + 0.02 * u, mix(44, top - 9, u), 0.4), 1.15, 40)
    sheet('zip', 3, 4, (u, v) => seat(-1.62 + (u - 0.5) * 0.09, top - 14 - 13 * v, 2.2))
    for (const d of [-0.11, 0.11]) thread(u => seat(-1.62 + d, mix(44, top - 9, u), 0.4), 40)
    // A stiff counter around the heel.
    thread(u => seat(PI + mix(-1.05, 1.05, u), 50 + 34 * (1 - abs(2 * u - 1) ** 2.2), 0.4), 60)
  },
}
export const cut = shoeCut(style)
export const pose = shoePose(style)
export {shoeClearance as clearance} from './leather-shoes.ts'
