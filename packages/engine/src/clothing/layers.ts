// @ts-nocheck -- phase-1 untyped; remove when typed (batch B24)
import {surfaceFamily} from './definitions.ts'
import {createCouture} from './couture.ts'
import {createTailored} from './tailored.ts'
import {createFitted} from './fitted.ts'
import {createJewelry} from './jewelry.ts'
import {createLoose} from './loose.ts'
export {underLayer} from './definitions.ts'

// Live editing and the Dynamic worker use the same layer constructors.
export function createLayer(body, item, frame, layer, identity, refresh, prepared) {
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
