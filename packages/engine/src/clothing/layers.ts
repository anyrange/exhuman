import {surfaceFamily} from './definitions.ts'
import {createCouture} from './couture.ts'
import {createTailored} from './tailored.ts'
import {createFitted} from './fitted.ts'
import {createJewelry} from './jewelry.ts'
import {createLoose} from './loose.ts'
export {underLayer} from './definitions.ts'
import type {LooseBody, LooseFrame} from '../types/B23.ts'
import type {MeasureBody} from '../types/B09.ts'
import type {JewelryFrame} from '../types/B24.ts'
import type {GarmentItem} from '../types/state.ts'

// Live editing and the Dynamic worker use the same layer constructors.
export function createLayer(
  body: LooseBody & MeasureBody,
  item: GarmentItem,
  frame: LooseFrame,
  layer: number,
  identity?: () => LooseFrame & JewelryFrame,
  refresh?: unknown,
  prepared?: unknown,
) {
  switch (surfaceFamily(item)) {
    case 'jewelry':
      return createJewelry(body, identity)
    case 'couture':
      return createCouture(body, item, identity, refresh)
    case 'loose':
      return createLoose(body, item, frame, {refresh, layer, identity})
    case 'tailored':
      return createTailored(body, item, {refresh, identity, prepared})
    case 'fitted':
      return createFitted(body, item, {refresh})
    default:
      throw Error('Unknown garment surface.')
  }
}
