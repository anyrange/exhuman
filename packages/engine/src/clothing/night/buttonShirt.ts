import {shellClearance, shellPose} from '../shell.ts'
import {shirtCut} from './shirt-cut.ts'
import {topStart} from './top-shell.ts'
export {topRanges as ranges} from './top-shell.ts'

// A buttoned shirt of fine cotton. It is tucked in until `tucked` is turned off.
const cotton = {
  fabric: 'woven',
  color: '#eceded',
  material: {roughness: 0.82, weaveContrast: 0.03, weaveNormalStrength: 0.1},
}
const start = topStart({
  chestEase: 66,
  waistEase: 104,
  hipEase: 14,
  sleeveEase: 40,
  wrist: 218,
  neckWidth: 134,
  neckDrop: 34,
})
export const regions = {
  whole: {...cotton, name: 'Whole', fit: {...start, tucked: true}},
  sleeves: {...cotton, name: 'Sleeves'},
  collar: {...cotton, name: 'Collar'},
  placket: {...cotton, name: 'Front band'},
  cuffs: {...cotton, name: 'Cuffs'},
  stitches: {...cotton, color: '#d9dadb', name: 'Stitching'},
  buttons: {
    fabric: 'woven',
    color: '#f3f1ec',
    name: 'Buttons',
    material: {roughness: 0.25, weaveContrast: 0, weaveNormalStrength: 0},
  },
}
export const keeps = ['buttons']
export const recut = true
export const clearance = shellClearance
export const cut = shirtCut({
  start,
  gap: null,
  folds: 1.15,
  pocket: false,
  collar: {points: 62, fall: 42, stand: 30},
  draft: {
    drop: 190,
    hang: 0.12,
    shoulder: 2,
    gather: 0.5,
    gap: 3,
    hemRise: a => 34 * Math.exp(-(((a - 1.57) / 0.55) ** 2)),
    bands: {cuff: 62, lift: 0.8},
  },
})
export const pose = shellPose(cut, 0.003)
