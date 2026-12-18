// @ts-nocheck -- phase-1 untyped; remove when typed (batch B09)
export {digitControls, digitPresets} from './controls.ts'
import {createFolds} from './folds.ts'
import {createWristRelief} from './wrist-relief.ts'
import {digitAngles} from './angles.ts'
import {createDigitSculpt} from './sculpt.ts'
import {createNailMask} from './nails.ts'

export function createExtremities(data) {
  let nails
  const folds = createFolds(data),
    relieve = createWristRelief(data)
  return {
    angles: digitAngles,
    sculpt: createDigitSculpt(data),
    finish(out, values, options) {
      return relieve(folds(out, values, options), values, options?.rest)
    },
    get nailMask() {
      return (nails ??= createNailMask(data))
    },
  }
}
