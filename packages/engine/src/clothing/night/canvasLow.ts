// Low canvas sneakers with a white sole: the high top's last with a short throat and an open ankle.
import type {NightBody, NightBuilder, NightCut, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {cutPair, lowStyle, regions as highTop} from './highTops.ts'
import {posePair} from './highTops-pose.ts'
export {finish} from './highTops.ts'

const white = '#efede7'
export const regions = {
  ...highTop,
  whole: {...highTop.whole, color: '#1d1e21', fit: {ease: 0, height: 50, slim: 100}},
  canvas: {...highTop.canvas, color: '#1b1b1d'},
  tongue: {...highTop.tongue, color: '#1b1b1d'},
  piping: {...highTop.piping, color: '#1f1f20'},
  sole: {...highTop.sole, color: white},
  cap: {...highTop.cap, color: white},
  bumper: {...highTop.bumper, color: white},
  stripe: {...highTop.stripe, color: '#e2dfd6'},
  laces: {...highTop.laces, color: white},
}

/** The canvas takes the dye; the rubber stays white. */
export const keeps = ['sole', 'cap', 'bumper', 'stripe', 'laces']
export const cut = (b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void =>
  cutPair(b, body, frame, item, lowStyle)
export const pose = (cut: NightCut, ref: NightFrame, frame: NightFrame, body: NightBody, out: Float32Array): void =>
  posePair(cut, ref, frame, body, out, 0.3)
