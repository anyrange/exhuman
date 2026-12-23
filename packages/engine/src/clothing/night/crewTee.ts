import {shellClearance, shellPose} from '../shell.ts'
import {jerseyCut, jerseyRegions} from './plain-tops.ts'
import {topStart} from './top-shell.ts'
export {finish} from './plain-tops.ts'
export {topRanges as ranges} from './top-shell.ts'

// A close T-shirt that lies flat under a shirt or a jacket.
const start = topStart({
  sleeve: 34,
  chestEase: 34,
  waistEase: 70,
  hipEase: 38,
  sleeveEase: 44,
  neckWidth: 142,
  neckDrop: 6,
})
export const regions = jerseyRegions('#f1f1ef', start)
export const recut = true
export const clearance = shellClearance
export const cut = jerseyCut({
  start,
  folds: 0.9,
  hem: 20,
  draft: {drop: 178, hang: 0.16, shoulder: -2, gap: 2.4, over: 3, bands: {neck: 17, lift: 0.7}},
})
export const pose = shellPose(cut, 0.0024)
