// @ts-nocheck -- phase-1 untyped; remove when typed (batch B19)
import {silver, necklace, charm} from './pendant-chain.ts'
export {finish, clearance} from './pendant-chain.ts'

export const regions = {
  whole: silver('Fine chain', {offset: 0, length: 100}),
  charm: silver('Drop', {}, '#f5ecde'),
}

export function cut(b, body, frame, item) {
  const chain = necklace(b, body, frame, item)
  const {loop, stone} = charm(b, chain('whole', 77, 158, 0.34, 1.18, 12))
  loop(1.5, 1.65, 0.45, true)
  loop(4.3, 1.8, 0.45)
  stone(8.6, 2.8, 4, 0, 0, 'charm', 0.29)
}
