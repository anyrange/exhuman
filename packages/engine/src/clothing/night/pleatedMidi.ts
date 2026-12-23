// A skirt of broad knife pleats to the knee, on a plain waistband.
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, shell, shellClearance, shellPose, trace} from '../shell.ts'
import {hangSkirt, skirtSettings, type SkirtFit} from './skirt-shell.ts'
import {topBand} from './waist-band.ts'
export {skirtRanges as ranges} from './skirt-shell.ts'

const {PI, abs} = Math
const suiting = {
  fabric: 'woven',
  color: '#56585e',
  material: {roughness: 0.9, weaveContrast: 0.07, weaveNormalStrength: 0.2},
}
const start: SkirtFit = {length: 100, waistHeight: 0, hipEase: 24, flare: 22, pleats: 26}
export const regions = {
  whole: {...suiting, name: 'Whole', fit: start},
  folds: {...suiting, name: 'Inside of the pleats'},
  waistband: {...suiting, name: 'Waistband'},
}
export const recut = true
export const clearance = shellClearance
const band = 40

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = skirtSettings(item.regions.whole.fit, start)
  const top = b.waist * 1000 + 14 + fit.waistHeight
  const sheet = shell(
    body,
    frame,
    p => Math.min(top - p.y * 1000, p.y * 1000 - top + band, 260 - abs(p.x * 1000)) * 0.001,
  )
  const cast = topBand(sheet, 9)
  const skirt = hangSkirt(sheet, body, frame, {
    top: top - band + 9,
    knee: 12,
    length: fit.length,
    ease: fit.hipEase,
    flare: fit.flare,
    pleats: Math.round(fit.pleats),
    gap: 5.5,
    joined: [...sheet.nodes],
  })
  sheet.sew(b, face =>
    skirt.has(face)
      ? skirt.panel(face, 'whole', 'folds')
      : {region: 'waistband', key: 'w', chart: ({p}) => [Math.atan2(p.x, p.z) * 0.13, p.y]},
  )
  const {trim} = sheet
  const loops = sheet.loops().filter(loop => !skirt.edge.includes(loop[0]))
  for (const loop of loops) trim.turn(b, 'waistband', loop, 2, 8)
  // The band closes at the side with a lap.
  trim.ribbon(
    b,
    'waistband',
    trace(10, t => cast(PI / 2, top - 2 - t * (band - 4))),
    [
      [-0.8, 0, 0.6],
      [0, 0.8, 0.1],
      [4, 0.5, 0],
      [6, -0.2, 0],
    ],
  )
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut, 0.003)
