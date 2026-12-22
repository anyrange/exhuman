export {digitControls, digitPresets} from './controls.ts'
import {createFolds} from './folds.ts'
import {createWristRelief} from './wrist-relief.ts'
import {digitAngles} from './angles.ts'
import {createDigitSculpt} from './sculpt.ts'
import {createNailMask} from './nails.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {EpicPoseOut} from '../types/epic.ts'
import type {DigitValues, WristPose} from '../types/hands.ts'

export function createExtremities(data: EpicArchive) {
  let nails: Float32Array | undefined
  const folds = createFolds(data),
    relieve = createWristRelief(data)
  return {
    angles: digitAngles,
    sculpt: createDigitSculpt(data),
    finish(out: EpicPoseOut, values: DigitValues | null | undefined, options?: {rest?: WristPose; ground?: boolean}) {
      return relieve(folds(out, values, options), values, options?.rest)
    },
    get nailMask() {
      return (nails ??= createNailMask(data))
    },
  }
}
