// Penny loafers: a raised apron seam around the toe and a strap with a slot over the instep.
import {bell, mix, smooth} from '../sand-finish.ts'
import {shoeCut, shoePose, shoeRegions, type ShoeStyle} from './leather-shoes.ts'

const {PI, abs, max, sin} = Math
export const regions = shoeRegions('#17171a', '#121214', {gloss: 0.3})
const style: ShoeStyle = {
  rim: a => 49 + 27 * bell(a / 0.7) + 13 * smooth((a - 2) / 0.9),
  sole: {ball: 9, heel: 25, lip: 3.2},
  give: 0.25,
  details({seat, sheet, pipe, thread, heightAt}) {
    const apron = (u: number) => {
      const t = mix(-1.32, 1.32, u)
      return {t, h: heightAt(t, mix(158, 62, smooth((abs(t) - 0.1) / 1.3))) - 1}
    }
    pipe(
      'details',
      u => {
        const {t, h} = apron(u)
        return seat(t, h, 0.5 + 0.35 * sin(150 * u))
      },
      1.5,
      150,
    )
    // The strap reaches from sole to sole, widest over the instep.
    const middle = (t: number) => mix(60, 21, smooth(abs(t) / 1.5) ** 0.9),
      half = (t: number) => mix(8.5, 12.5, smooth(abs(t) / 0.9))
    const shape = [
      [-1, -0.2, 0.6],
      [-1, 1.7, 0.1],
      [-0.85, 2.2, 0],
      [0, 2.4, 0],
      [0.85, 2.2, 0],
      [1, 1.7, 0.1],
      [1, -0.2, 0.6],
    ] as const
    const strap = (t: number, x: number, lift: number) => seat(t, middle(t) + x * half(t), lift)
    sheet(
      'details',
      64,
      shape.length - 1,
      (u, _, _i, j) => strap(mix(-1.5, 1.5, u), shape[j][0], shape[j][1]),
      false,
      (_, _v, _i, j) => shape[j][2],
    )
    for (const x of [-0.78, 0.78]) thread(u => strap(mix(-1.45, 1.45, u), x, 2.5), 44)
    // The slot for the penny.
    sheet(
      'lining',
      12,
      2,
      (u, v) => {
        const t = mix(-0.24, 0.24, u)
        return strap(t, (v - 0.5) * 0.85 * max(0.05, 1 - (abs(t) / 0.25) ** 1.6), 2.65)
      },
      false,
      () => 0.9,
    )
    thread(
      u =>
        seat(
          mix(-PI, PI, u),
          49 + 27 * bell((PI * abs(2 * u - 1)) / 0.7) + 13 * smooth((PI * abs(2 * u - 1) - 2) / 0.9) - 3,
          0.4,
        ),
      120,
    )
  },
}
export const cut = shoeCut(style)
export const pose = shoePose(style)
export {shoeClearance as clearance} from './leather-shoes.ts'
