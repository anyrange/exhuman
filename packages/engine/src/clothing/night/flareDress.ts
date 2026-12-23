// A knee-length jersey dress: round neck, short sleeves, princess seams into a waist seam, flared skirt.
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, shellClearance, shellPose, trace} from '../shell.ts'
import {mix, smooth} from '../sand-finish.ts'
import {hangSkirt, skirtRanges, skirtSettings} from './skirt-shell.ts'
import {topBlock, topFolds, topRanges, topSettings, topStart} from './top-shell.ts'

const {PI, abs} = Math
const crepe = {
  fabric: 'woven',
  color: '#5a1a2b',
  material: {roughness: 0.9, weaveContrast: 0.03, weaveNormalStrength: 0.12},
}
const bodice = topStart({
  sleeve: 33,
  chestEase: 22,
  waistEase: 26,
  hipEase: 26,
  sleeveEase: 46,
  neckWidth: 222,
  neckDrop: 26,
})
const skirtStart = {length: 100, waistHeight: 0, hipEase: 34, flare: 24, pleats: 26}
const {chestEase, waistEase, sleeve, sleeveEase, neckWidth, neckDrop} = bodice
export const regions = {
  whole: {
    ...crepe,
    name: 'Whole',
    fit: {length: 100, sleeve, chestEase, waistEase, sleeveEase, neckWidth, neckDrop, hipEase: 34, flare: 24},
  },
  skirt: {...crepe, name: 'Skirt'},
}
export const ranges = {...topRanges, length: skirtRanges.length, hipEase: skirtRanges.hipEase, flare: skirtRanges.flare}
export const recut = true
export const clearance = shellClearance

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const {fit} = item.regions.whole
  const top = {...topSettings(fit, bodice), length: 100, hipEase: bodice.hipEase},
    low = skirtSettings(fit, skirtStart)
  const block = topBlock(body, frame, b.waist, top, {drop: 6, hang: 0.38, shoulder: -4, gap: 2.6})
  const {sheet, s, back, sleeve: armBit, left, flat, torso, hem, shoulder, arm, sleeveEnd} = block,
    {trim} = sheet
  sheet.fold(topFolds(block, {sleeve: 0.7, body: 0.35, cuff: 0}))
  const seamAt = hem(0)
  const skirt = hangSkirt(sheet, body, frame, {
    top: seamAt + 13,
    knee: 6,
    length: low.length,
    ease: low.hipEase,
    flare: low.flare,
    waves: {count: 8, depth: 13 * s},
    gap: 1.6 + top.waistEase / (2 * PI),
    joined: sheet.nodes.filter(({p}) => p.y * 1000 < seamAt + 30),
  })
  const charts = [block.chart(false), block.chart(true)]
  sheet.sew(b, face => {
    if (skirt.has(face)) return skirt.panel(face, 'skirt')
    const side = sheet.sides[face],
      behind = side & back ? 1 : 0
    return {
      region: 'whole',
      key: (side & left ? 'l' : 'r') + (behind ? 'b' : 'f') + (side & armBit ? 's' : 't'),
      chart: charts[behind],
    }
  })
  // A pressed seam: a fine groove between two soft edges.
  const seam = [
    [-3, 0, 0],
    [-0.9, 0.8, 0],
    [-0.1, 0.45, 0.5],
    [0.7, 0.8, 0],
    [3, 0, 0],
  ] as const
  for (const side of [1, -1]) {
    // Princess seams: from the armhole over the bust to the waist, then down the skirt.
    const bust = shoulder.y - 118 * s
    const x = (y: number) =>
      side * s * mix(mix(78, 96, smooth((y - seamAt) / (bust - seamAt))), 138, smooth((y - bust) / (95 * s)) ** 1.6)
    trim.ribbon(
      b,
      'whole',
      trace(90, t => flat(false, x(mix(seamAt + 1, bust + 72 * s, t)), mix(seamAt + 1, bust + 72 * s, t))),
      seam,
    )
    trim.ribbon(
      b,
      'whole',
      trace(90, t => flat(true, x(mix(seamAt + 1, bust + 72 * s, t)) * 0.92, mix(seamAt + 1, bust + 72 * s, t))),
      seam,
    )
    const down = (behind: boolean) =>
      trace(120, t => flat(behind, side * s * mix(78, 112 + low.flare * 0.3, t), mix(seamAt - 2, skirt.hem + 1, t)))
    trim.ribbon(b, 'skirt', down(false), seam)
    trim.ribbon(b, 'skirt', down(true), seam)
    if (armBit) {
      trim.ribbon(
        b,
        'whole',
        trace(90, t => block.armhole(side, t)),
        seam,
      )
      trim.ribbon(
        b,
        'whole',
        trace(80, t => arm(side, t, sleeveEnd - 18)),
        [
          [-1, 0.3, 0],
          [0, 0.3, 0.45],
          [1, 0.3, 0],
        ],
      )
    }
  }
  trim.ribbon(
    b,
    'whole',
    trace(120, t => flat(true, 0, mix(shoulder.y + 60 * s, seamAt + 1, t))),
    seam,
  )
  trim.ribbon(
    b,
    'skirt',
    trace(140, t => flat(true, 0, mix(seamAt - 2, skirt.hem + 1, t))),
    seam,
  )
  // The waist seam covers the edges of both parts.
  const around = trace(180, t => torso(t < 0.5 ? -1 : 1, abs(2 * t - 1) * PI, seamAt + 1.5))
  trim.ribbon(b, 'whole', around, [
    [-4, 0.1, 0],
    [-1.6, 1, 0],
    [-0.2, 0.9, 0.2],
    [0.5, 0.35, 0.55],
    [1.4, 0.7, 0.1],
    [5, -0.9, 0],
  ])
  for (const loop of sheet.loops()) {
    const y = sheet.nodes[loop[0]].p.y * 1000
    if (abs(y - seamAt) > 14) trim.turn(b, y < seamAt ? 'skirt' : 'whole', loop, 1.3, y < seamAt ? 16 : 7)
  }
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut, 0.0024)
