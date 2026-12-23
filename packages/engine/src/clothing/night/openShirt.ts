import {shellClearance, shellPose} from '../shell.ts'
import {shirtCut} from './shirt-cut.ts'
import {topRanges, topStart} from './top-shell.ts'
export {finish} from './plaid-finish.ts'

// A brushed plaid shirt worn open over another top. The second color of the check is the thread color.
const flannel = {
  fabric: 'woven',
  color: '#30394c',
  material: {roughness: 0.93, weaveContrast: 0.05, weaveNormalStrength: 0.2, stripeColor: '#bca38f'},
}
const start = topStart({
  chestEase: 120,
  waistEase: 215,
  hipEase: 130,
  sleeveEase: 52,
  wrist: 232,
  neckWidth: 138,
  neckDrop: 6,
})
export const regions = {
  whole: {...flannel, name: 'Whole', fit: {...start, check: 100}},
  sleeves: {...flannel, name: 'Sleeves'},
  collar: {...flannel, name: 'Collar'},
  placket: {...flannel, name: 'Front bands'},
  cuffs: {...flannel, name: 'Cuffs'},
  pocket: {...flannel, name: 'Chest pocket'},
  stitches: {fabric: 'woven', color: '#2a3047', name: 'Stitching', material: {roughness: 0.8, weaveContrast: 0}},
  buttons: {
    fabric: 'woven',
    color: '#4a3a30',
    name: 'Buttons',
    material: {roughness: 0.32, weaveContrast: 0, weaveNormalStrength: 0},
  },
}
export const keeps = ['buttons', 'stitches']
/** `check` is the size of the plaid, in percent. */
export const ranges = {...topRanges, check: [40, 250, 100] as const}
export const recut = true
export const clearance = shellClearance
export const cut = shirtCut({
  start,
  gap: 40,
  folds: 1.2,
  pocket: true,
  collar: {points: 68, fall: 45, stand: 31},
  draft: {
    drop: 236,
    hang: 0.06,
    shoulder: 10,
    gather: 0.45,
    gap: 6,
    over: 12,
    hemRise: a => 38 * Math.exp(-(((a - 1.5) / 0.5) ** 2)) - 26 * Math.max(0, Math.min(1, (a - 2) / 0.8)),
    bands: {cuff: 64, lift: 0.8},
  },
})
export const pose = shellPose(cut, 0.0055)
