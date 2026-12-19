import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/B17.ts'
import {silver, necklace, charm} from './pendant-chain.ts'
export {finish, clearance} from './pendant-chain.ts'

export const regions = {
  whole: silver('Long chain', {offset: 0, length: 100}),
  // @ts-expect-error pendant-chain.ts (B19) is untyped: silver's fit parameter infers required
  short: silver('Short chain'),
  // @ts-expect-error pendant-chain.ts (B19) is untyped: silver's fit parameter infers required
  middle: silver('Ring'),
  charm: silver('Padlock', {}, '#eee5d6'),
  recess: silver('Keyhole', {}, '#302c29'),
}

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const chain = necklace(b, body, frame, item)
  const ring = charm(b, chain('short', 51, 108, 0.65, 1.7, 12), 'middle')
  ring.loop(1.5, 2.1, 0.58, true)
  ring.loop(8.7, 4.7, 0.89, false, 5.95)
  const {at, loop, bar, stone} = charm(b, chain('whole', 80, 114, 0.65, 1.26, 20))
  loop(1.8, 2.3, 0.65, true)
  loop(6.9, 4.1, 1.05)
  bar(0, 14.4, 12.4, 16, 4)
  // Stamped faceplate. The edges roll into the body of the lock and
  // the shallow transverse crown catches a moving, vertical reflection.
  const cols = 13,
    rows = [-1, -0.94, -0.82, 0, 0.82, 0.94, 1]
  for (const [j, v] of rows.entries())
    for (let i = 0; i < cols; i++) {
      const u = (2 * i) / (cols - 1) - 1
      const z = 1.87 + 1.04 * (1 - u * u) * (1 - v ** 12)
      const q = b.vertex('charm', at(5.55 * u, 14.4 + 7.4 * v, z), u * 0.00555, v * 0.0074)
      if (i && j) b.quad(q - cols - 1, q - 1, q, q - cols)
    }
  stone(13.2, 1.15, 1.15, 0, 2.18, 'recess')
  bar(0, 15.2, 1.1, 3.3, 0.45, 2.77, 'recess')
}
