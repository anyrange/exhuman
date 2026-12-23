// Brown leather lace-ups with a stitched cap at the toe and a stout sole.
import {mix, smooth} from '../sand-finish.ts'
import {laceUp, quarters, shoeCut, shoePose, shoeRegions, type ShoeStyle} from './leather-shoes.ts'

const {PI, abs} = Math
export const regions = {
  ...shoeRegions('#5b3220', '#2b1f19', {gloss: 0.4, laces: '#3b2418'}),
  stitches: {...shoeRegions('#5b3220', '#2b1f19').stitches, color: '#8a5a3c'},
}
const style: ShoeStyle = {
  rim: a => 58 + 31 * (1 - smooth(a / 1.25)) + 12 * smooth((a - 2) / 0.9),
  sole: {ball: 13, heel: 27, lip: 5},
  give: 0.3,
  details(shoe) {
    const {seat, pipe, thread, heightAt, welt} = shoe
    quarters(shoe, 0.2, 1.12)
    laceUp(shoe, [59, 66, 73, 81], 0.3)
    const cap = (u: number, z: number, lift: number) => {
      const t = mix(-1.02, 1.02, u)
      return seat(t, heightAt(t, z - 9 * (abs(t) / 1.02) ** 2), lift)
    }
    pipe('details', u => cap(u, 134, 0.1), 0.8, 60)
    for (const z of [137, 140]) thread(u => cap(u, z, 0.45), 40)
    // The welt is sewn all around.
    thread(u => {
      const t = (2 * u - 1) * PI,
        p = seat(t, 14, 3.4)
      p.y = welt(p.z) + 0.6
      return p
    }, 96)
  },
}
export const cut = shoeCut(style)
export const pose = shoePose(style)
export {shoeClearance as clearance} from './leather-shoes.ts'
