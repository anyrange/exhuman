import {surfaceFamily} from './definitions.ts'
import {createCouture} from './couture.ts'
import {createTailored} from './tailored.ts'
import {createFitted} from './fitted.ts'
import {createHairClip} from './hair-clip.ts'
import {createJewelry} from './jewelry.ts'
import {createLoose} from './loose.ts'
export {underLayer} from './definitions.ts'
import type {LooseBody, LooseFrame} from '../types/garments.ts'
import type {MeasureBody} from '../types/hands.ts'
import type {JewelryFrame} from '../types/wardrobe.ts'
import type {GarmentItem} from '../types/state.ts'
import type {CoutureBody, CoutureRef, TailoredBody, TailoredModel, TailoredOptions} from '../types/patterns.ts'

// Live editing and the Dynamic worker use the same layer constructors.
export function createLayer(
  body: LooseBody & MeasureBody & CoutureBody & TailoredBody,
  item: GarmentItem,
  frame: LooseFrame,
  layer: number,
  identity?: () => LooseFrame & JewelryFrame & CoutureRef & TailoredModel,
  refresh?: () => void,
  prepared?: TailoredOptions['prepared'],
) {
  switch (surfaceFamily(item)) {
    case 'jewelry':
      return item.type === 'buttonClip' ? createHairClip() : createJewelry(body, identity)
    case 'couture':
      return createCouture(body, item, identity!, refresh)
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
