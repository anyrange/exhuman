// Fine jersey tops cut on the shared block: a crew-neck T-shirt and a scoop-neck tank.
import type {MeshStandardMaterial} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, trace} from '../shell.ts'
import {ribbed} from './rib-finish.ts'
import {topBlock, topFolds, topSettings, type TopDraft, type TopFit} from './top-shell.ts'

export interface JerseyTop {
  start: TopFit
  draft: TopDraft
  folds: number
  /** A sewn hem at the sleeves and below, with its row of thread this far in; 0 for a narrow binding. */
  hem: number
}
const jersey = {fabric: 'jersey', material: {roughness: 0.9, weaveContrast: 0.04, weaveNormalStrength: 0.16}}
export const jerseyRegions = (color: string, start: TopFit) => ({
  whole: {...jersey, color, name: 'Whole', fit: start},
  bands: {...jersey, color, name: 'Neckband and edges'},
  stitches: {fabric: 'woven', color, name: 'Stitching', material: {roughness: 0.8, weaveContrast: 0}},
})

export const jerseyCut =
  ({start, draft, folds, hem}: JerseyTop) =>
  (b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void => {
    const block = topBlock(body, frame, b.waist, topSettings(item.regions.whole.fit, start), draft)
    const {sheet, bands, back, sleeve, left} = block,
      {trim} = sheet
    sheet.fold(topFolds(block, {sleeve: folds, body: folds, cuff: 0}))
    const charts = [block.chart(false), block.chart(true)]
    sheet.sew(b, face => {
      const side = sheet.sides[face],
        behind = side & back ? 1 : 0
      if (bands.neck && !(side & bands.neck))
        return {region: 'bands', key: 'n' + (side & left && behind ? 'l' : 'r'), chart: block.neckChart}
      return {
        region: 'whole',
        key: (side & left ? 'l' : 'r') + (behind ? 'b' : 'f') + (side & sleeve ? 's' : 't'),
        chart: charts[behind],
      }
    })
    for (const loop of sheet.loops()) {
      trim.turn(b, 'bands', loop, 1.3, 5)
    }
    // Two rows of thread hold the hems.
    const thread = {length: 2.6, gap: 0.9, width: 0.7, lift: 0.45}
    for (const d of hem ? [hem, hem - 4] : []) {
      trim.stitch(
        b,
        'stitches',
        trace(200, t =>
          block.torso(t < 0.5 ? -1 : 1, Math.abs(2 * t - 1) * Math.PI, block.hem(Math.abs(2 * t - 1) * Math.PI) + d),
        ),
        thread,
      )
      if (sleeve)
        for (const side of [1, -1])
          trim.stitch(
            b,
            'stitches',
            trace(90, t => block.arm(side, t, block.sleeveEnd - d)),
            thread,
          )
    }
    finishShell(sheet, frame, item)
  }

export function finish(material: MeshStandardMaterial, region: string): void {
  if (region === 'bands') ribbed(material, 0.0022, 0.12)
}
