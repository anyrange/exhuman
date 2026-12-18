// @ts-nocheck -- phase-1 untyped; remove when typed (batch B09)
import {digitIdentities} from './digit-presets.ts'
import {checkedHandDetail, handFields, sourceHandDetail} from './hand-detail.ts'

export const {
  capture: captureHands,
  validate: validateHands,
  apply: applyHands,
  same: sameHands,
} = digitIdentities('hand', handFields, sourceHandDetail, checkedHandDetail)
