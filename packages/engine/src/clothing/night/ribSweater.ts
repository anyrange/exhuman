// A crew-neck sweater in a broad rib, with ribbed bands at the neck, the cuffs and the hem.
import type {MeshStandardMaterial} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, shellClearance, shellPose} from '../shell.ts'
import {ribbed} from './rib-finish.ts'
import {topBlock, topFolds, topSettings, topStart} from './top-shell.ts'

const wool = {
  fabric: 'woven',
  color: '#cbbda5',
  material: {roughness: 0.96, weaveContrast: 0, weaveNormalStrength: 0},
}
const start = topStart({
  chestEase: 130,
  waistEase: 175,
  hipEase: 80,
  sleeveEase: 62,
  wrist: 176,
  sleeve: 104,
  neckWidth: 142,
  neckDrop: 0,
})
export const regions = {
  whole: {...wool, name: 'Whole', fit: start},
  bands: {...wool, name: 'Neck, cuffs and hem'},
}
export {topRanges as ranges} from './top-shell.ts'
export const recut = true
export const clearance = shellClearance

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = topSettings(item.regions.whole.fit, start)
  const block = topBlock(body, frame, b.waist, fit, {
    drop: 172,
    hang: 0.1,
    shoulder: 16,
    gather: 0.2,
    gap: 5,
    over: 9,
    bands: {neck: 23, hem: 52, cuff: 58, lift: 1.6},
  })
  const {sheet, bands, back, sleeve, left} = block
  sheet.fold(topFolds(block, {sleeve: 1.5, body: 1.2, cuff: 1.4}))
  const charts = [block.chart(false), block.chart(true)]
  sheet.sew(b, face => {
    const side = sheet.sides[face],
      behind = side & back ? 1 : 0
    if (!(side & bands.neck))
      return {region: 'bands', key: 'n' + (side & left && behind ? 'l' : 'r'), chart: block.neckChart}
    const edge = !(side & bands.hem) || !(side & bands.cuff)
    return {
      region: edge ? 'bands' : 'whole',
      key: (side & left ? 'l' : 'r') + (behind ? 'b' : 'f') + (side & sleeve ? 's' : 't'),
      chart: charts[behind],
    }
  })
  for (const loop of sheet.loops()) sheet.trim.turn(b, 'bands', loop, 3, 8)
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut, 0.004)

export function finish(material: MeshStandardMaterial, region: string): void {
  if (region === 'bands') ribbed(material, 0.0048, 0.2)
  else ribbed(material, 0.0043, 0.13, 0.0036)
}
