// @ts-nocheck -- phase-1 untyped; remove when typed (batch B10)
import {digitIdentities} from './digit-presets.ts'
import {checkedFootDetail, footFields, sourceFootDetail} from './foot-detail.ts'

export const {
  capture: captureFeet,
  validate: validateFeet,
  apply: applyFeet,
  same: sameFeet,
} = digitIdentities('foot', footFields, sourceFootDetail, checkedFootDetail)
