import {digitIdentities} from './digit-presets.ts'
import {checkedHandDetail, handFields, sourceHandDetail} from './hand-detail.ts'

export const {
  capture: captureHands,
  validate: validateHands,
  apply: applyHands,
  same: sameHands,
} = digitIdentities('hand', handFields, sourceHandDetail, checkedHandDetail)
