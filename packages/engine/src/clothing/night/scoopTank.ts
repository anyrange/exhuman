import {shellClearance, shellPose} from '../shell.ts'
import {jerseyCut, jerseyRegions} from './plain-tops.ts'
import {topStart} from './top-shell.ts'
export {finish} from './plain-tops.ts'
export {topRanges as ranges} from './top-shell.ts'

// A fitted tank with a deep round neck.
const start = topStart({
  sleeve: 0,
  chestEase: 4,
  waistEase: 18,
  hipEase: 8,
  sleeveEase: 0,
  neckWidth: 190,
  neckDrop: 62,
})
export const regions = jerseyRegions('#6c6e73', start)
export const recut = true
export const clearance = shellClearance
export const cut = jerseyCut({
  start,
  folds: 0.5,
  hem: 18,
  draft: {drop: 130, hang: 0.42, shoulder: -34, gap: 1.8, bands: {neck: 9, lift: 0.5}},
})
export const pose = shellPose(cut, 0.0018)
