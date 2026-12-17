// @ts-nocheck -- phase-1 untyped; remove when typed (batch B17)
import {regions as bootRegions} from './boots.ts'

export {cut, pose, finish} from './boots.ts'
export const regions = {
  ...bootRegions,
  cords: {...bootRegions.cords, name: 'Pull loops'},
}
