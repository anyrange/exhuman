// Plain low sneakers in smooth leather on a flat rubber cup sole.
import {bell, mix, smooth} from '../sand-finish.ts'
import {laceUp, quarters, shoeCut, shoePose, shoeRegions, type ShoeStyle} from './leather-shoes.ts'

const {PI, abs} = Math
const white = '#eeeeec'
export const regions = {
  ...shoeRegions(white, '#e9e9e6', {gloss: 0.5, laces: '#f2f2f0'}),
  stitches: {...shoeRegions(white, white).stitches, color: '#dcdcd8'},
}
const style: ShoeStyle = {
  rim: a => 61 + 34 * (1 - smooth(a / 1.3)) + 16 * smooth((a - 2) / 0.8),
  sole: {ball: 24, heel: 24, lip: 4.4},
  cup: true,
  give: 0.3,
  details(shoe) {
    const {seat, sheet, thread, heightAt} = shoe
    quarters(shoe, 0.2, 0.95)
    laceUp(shoe, [56, 62, 68, 74, 80, 87], 0.31)
    const toe = (u: number, lift: number) => {
      const t = mix(-1.05, 1.05, u)
      return seat(t, heightAt(t, 128 - 10 * (abs(t) / 1.05) ** 2), lift)
    }
    thread(u => toe(u, 0.4), 44)
    // A tab behind, over the heel.
    sheet(
      'details',
      20,
      6,
      (u, v, i, j) =>
        seat(
          PI + mix(-0.5, 0.5, u) * mix(0.75, 1, v),
          mix(40, 76, v),
          i === 0 || i === 20 || j === 0 || j === 6 ? 0.2 : 1.7,
        ),
      false,
      (_, _v, i, j) => (i === 0 || i === 20 || j === 0 ? 0.5 : 0),
    )
    // The cup is sewn on just above its edge, in a groove.
    thread(u => {
      const p = seat((2 * u - 1) * PI, 20, 4.5)
      p.y = 21 + 5 * bell((p.z - 200) / 30)
      return p
    }, 110)
  },
}
export const cut = shoeCut(style)
export const pose = shoePose(style)
export {shoeClearance as clearance} from './leather-shoes.ts'
