import {digitIdentities} from './digit-presets.ts'
import {checkedFootDetail, footFields, sourceFootDetail} from './foot-detail.ts'

export const {
  capture: captureFeet,
  validate: validateFeet,
  apply: applyFeet,
  same: sameFeet,
} = digitIdentities('foot', footFields, sourceFootDetail, checkedFootDetail)
