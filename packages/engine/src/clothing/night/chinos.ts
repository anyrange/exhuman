// Cotton chinos: slanted pockets, welt pockets behind, and a plain or turned-up hem. Straight or tapered.
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, shellClearance, shellPose} from '../shell.ts'
import {mix, smooth} from '../sand-finish.ts'
import {legBlock, legFolds, legSettings, legStart, line} from './leg-shell.ts'
import {hemRidge, seam, turnUp, waistband} from './leg-trim.ts'

const {PI, min} = Math
const cotton = {
  fabric: 'woven',
  color: '#b5a27f',
  material: {roughness: 0.86, weaveContrast: 0.05, weaveNormalStrength: 0.16},
}
const start = legStart({hipEase: 26, thighEase: 88, kneeEase: 92, hem: 400, break: 8})
export const regions = {
  whole: {...cotton, name: 'Whole', fit: start},
  waistband: {...cotton, name: 'Waistband'},
  loops: {...cotton, name: 'Belt loops'},
  pockets: {...cotton, name: 'Pocket edges'},
  stitches: {fabric: 'woven', color: '#a3906e', name: 'Stitching', material: {roughness: 0.75, weaveContrast: 0}},
  buttons: {
    fabric: 'woven',
    color: '#6b563d',
    name: 'Buttons',
    material: {roughness: 0.35, weaveContrast: 0, weaveNormalStrength: 0},
  },
}
const black = {material: {color: '#1d1d20'}},
  dark = {material: {color: '#151517'}}
/** The other cut of the catalog. */
export const variants = {
  taperedChinos: {
    whole: {...black, fit: {hipEase: 16, thighEase: 58, kneeEase: 62, hem: 318, length: 94, break: 4, turnUp: 34}},
    waistband: black,
    loops: black,
    pockets: black,
    stitches: dark,
    buttons: dark,
  },
}
export {legRanges as ranges} from './leg-shell.ts'
/** Buttons keep their color when the cloth is dyed. */
export const keeps = ['buttons']
export const recut = true
export const clearance = shellClearance

const band = 36
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = legSettings(item.regions.whole.fit, start)
  const block = legBlock(body, frame, fit),
    {sheet, s, fork, hem, edge, waistline, hip, leg, flat, outseam, chart, left, back} = block,
    {trim} = sheet
  sheet.fold(legFolds(block, fit, 1.25))
  const charts = [chart(false), chart(true)]
  sheet.sew(b, face => {
    const side = sheet.sides[face]
    return {
      region: 'whole',
      key: (side & left ? 'l' : 'r') + (side & back ? 'b' : 'f'),
      chart: charts[side & back ? 1 : 0]!,
    }
  })
  for (const side of [1, -1]) {
    trim.ribbon(
      b,
      'whole',
      line(150, t => outseam(side, 0, mix(waistline(PI / 2) - band, hem + 1, t))),
      seam,
    )
    trim.ribbon(
      b,
      'whole',
      line(110, t => leg(side, 0, mix(fork - 30 * s, hem + 1, t))),
      seam,
    )
    // The slanted pocket, from the band to the side seam.
    const mouth = (inset: number) =>
      line(30, t => hip(side, mix(0.98, 1.52, t ** 1.15) - inset / 150, waistline(1) - band + 2 - mix(0, 158 * s, t)))
    trim.ribbon(b, 'pockets', mouth(0), [
      [-2.2, -0.6, 0.75],
      [-1.2, 1.6, 0.1],
      [1.8, 1.25, 0],
      [3.4, 0.2, 0.35],
    ])
    trim.stitch(b, 'stitches', mouth(6))
    // A welt pocket behind, with its button.
    const welt = (d: number) =>
      line(30, t => flat(true, side * mix(38, 146, t) * s, waistline(PI) - band - (74 + 6 * t) * s - d))
    trim.ribbon(b, 'pockets', welt(0), [
      [-6.2, 0.2, 0.4],
      [-5.6, 1.4, 0.05],
      [-0.8, 1.5, 0],
      [-0.1, 0.4, 0.8],
      [0.6, 1.5, 0],
      [5.4, 1.4, 0.05],
      [6, 0.2, 0.4],
    ])
    const button = flat(true, side * 92 * s, waistline(PI) - band - 93 * s)
    if (button) trim.button(b, 'buttons', button, 6, {thread: 'stitches', lift: 0.4})
    // A dart runs from the band to the pocket.
    trim.ribbon(
      b,
      'whole',
      line(16, t => flat(true, side * 90 * s, waistline(PI) - band - t * 66 * s)),
      [
        [-1.2, 0.05, 0.1],
        [-0.2, 0.7, 0.05],
        [0.5, 0.05, 0.5],
      ],
    )
    if (fit.turnUp > 1) turnUp(b, block, side, fit.turnUp, 'whole')
    else {
      trim.stitch(
        b,
        'stitches',
        line(110, t => leg(side, t, edge(t) + 26)),
      )
      trim.ribbon(
        b,
        'whole',
        line(110, t => leg(side, t, edge(t) + 28)),
        hemRidge,
      )
    }
  }
  for (const loop of sheet.loops()) if (sheet.nodes[loop[0]].p.y * 1000 < fork) trim.turn(b, 'whole', loop, 1.4, 7)

  trim.ribbon(
    b,
    'whole',
    line(60, t => flat(true, 0, mix(waistline(PI) - band, fork + 14 * s, t))),
    seam,
  )
  const flyTop = waistline(0) - band,
    flyLow = mix(flyTop, fork, 0.78)
  trim.ribbon(
    b,
    'whole',
    line(50, t => flat(false, 1.5, mix(flyTop, fork + 22 * s, t))),
    [
      [-2.4, 0.1, 0.8],
      [-1.4, 1.25, 0.1],
      [2.6, 1.6, 0],
      [4.6, 0.3, 0.15],
    ],
  )
  const curve = (t: number) =>
    flat(false, mix(34, 3, smooth((t - 0.6) / 0.4) ** 1.5), mix(flyTop, flyLow, min(1, t * 1.1)))
  trim.stitch(b, 'stitches', line(60, curve))
  waistband(b, block, {band, region: 'waistband', stitches: null, loops: [0.55, 1.25, -0.55, -1.25, PI - 0.02]})
  const front = flat(false, 6, waistline(0) - band / 2)
  if (front) trim.button(b, 'buttons', front, 7.5, {thread: 'stitches', lift: 2.4})
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut)
