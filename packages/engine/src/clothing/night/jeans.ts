// Five-pocket jeans: straight, slim and loose are the same pattern with other ease.
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, shellClearance, shellPose} from '../shell.ts'
import {mix, smooth} from '../sand-finish.ts'
export {finish} from './denim-finish.ts'
import {legBlock, legFolds, legSettings, legStart, line} from './leg-shell.ts'
import {hemRidge, seam, turnUp, waistband} from './leg-trim.ts'

const {PI, abs, min, sin} = Math
const denim = {fabric: 'denim', color: '#26324a', material: {roughness: 0.88}}
const thread = {fabric: 'woven', color: '#b98552', material: {roughness: 0.7, weaveContrast: 0}}
const metal = {metalness: 0.82, roughness: 0.34, weaveContrast: 0, weaveNormalStrength: 0}
const start = legStart()
export const regions = {
  whole: {...denim, name: 'Whole', fit: start},
  waistband: {...denim, name: 'Waistband'},
  loops: {...denim, name: 'Belt loops'},
  pockets: {...denim, name: 'Pockets'},
  stitches: {...thread, name: 'Contrast stitching'},
  hardware: {name: 'Button and rivets', fabric: 'woven', color: '#a8794e', material: metal},
}
/** The other cuts of the catalog. */
export const variants = {
  slimJeans: {whole: {fit: {hipEase: 4, thighEase: 14, kneeEase: 14, hem: 262, length: 93, break: 4}}},
  looseJeans: {whole: {fit: {hipEase: 34, thighEase: 135, kneeEase: 200, hem: 540, length: 104, break: 16}}},
}
export {legRanges as ranges} from './leg-shell.ts'
/** The thread and the metal keep their color when the denim is dyed. */
export const keeps = ['stitches', 'hardware']
export const recut = true
export const clearance = shellClearance

const band = 38
/** Heavy topstitching, seen from across a room. */
const heavy = {length: 3.6, gap: 0.8, width: 1.5, lift: 0.45}
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = legSettings(item.regions.whole.fit, start)
  const block = legBlock(body, frame, fit),
    {sheet, s, fork, hem, edge, waistline, hip, leg, flat, outseam} = block,
    {trim} = sheet
  sheet.fold(legFolds(block, fit, 1.5))
  const charts = [block.chart(false), block.chart(true)]
  sheet.sew(b, face => {
    const side = sheet.sides[face]
    return {
      region: 'whole',
      key: (side & block.left ? 'l' : 'r') + (side & block.back ? 'b' : 'f'),
      chart: charts[side & block.back ? 1 : 0]!,
    }
  })
  for (const side of [1, -1]) {
    // Side seam and inseam, the inseam with its two rows of thread.
    const outer = (d: number) =>
      line(150, t => {
        return outseam(side, d, mix(waistline(PI / 2) - band, hem + 1, t))
      })
    trim.ribbon(b, 'whole', outer(0), seam)
    const inner = (d: number) => line(110, t => leg(side, 0.0 + d / 420, mix(fork - 30 * s, hem + 1, t)))
    trim.ribbon(b, 'whole', inner(0), seam)
    trim.stitch(b, 'stitches', inner(3.5), heavy)
    // Front pocket: a scoop from the band to the side seam, with the coin pocket on the right.
    const mouth = (inset: number) =>
      line(34, t => {
        const u = (t * PI) / 2,
          y0 = waistline(0.9) - band,
          a = mix(0.72, 1.5, 1 - Math.cos(u)) - (inset / 150) * Math.cos(u * 0.8)
        return hip(side, a, y0 + 3 - (66 * s + inset * 0.9) * sin(u) ** 0.9)
      })
    trim.ribbon(b, 'pockets', mouth(0), [
      [-2, -0.6, 0.7],
      [-1.2, 1.4, 0.1],
      [1.6, 1.5, 0],
      [3, 0.2, 0.4],
    ])
    trim.stitch(b, 'stitches', mouth(3), heavy)
    trim.stitch(b, 'stitches', mouth(9), heavy)
    for (const t of [0.04, 0.96]) {
      const at = mouth(6)
      trim.button(b, 'hardware', at[Math.round(t * (at.length - 1))], 3.4, {dome: true, lift: 0.3})
    }
    // Back pocket: five corners, two rows of thread and an arc across.
    const width = 98 * s,
      height = 142 * s,
      mid = 82 * s,
      crown = waistline(PI) - band - 48 * s
    const place = (x: number, y: number) => {
      // The pocket leans with the seat: its inner edge hangs a little lower.
      const lean = 0.05
      return flat(true, side * (mid + x + lean * y), crown - y + lean * 60 - 0.06 * x)
    }
    const bottom = (x: number) => height - 22 * s * abs(x / (width / 2)) ** 1.1
    const patch = (inset: number) =>
      line(120, t => {
        const w = width / 2 - inset,
          sides = height - 24 * s
        const total = 2 * sides + 2 * w * 1.08
        let d = t * total
        if (d < sides) return place(-w + (d / sides) * -0 + 3 * (d / sides), d + inset * 0.0)
        d -= sides
        if (d < 2 * w * 1.08) {
          const x = -w + 3 + (d / (2 * w * 1.08)) * (2 * w - 6)
          return place(x, bottom(x) - inset)
        }
        d -= 2 * w * 1.08
        return place(w - 3 + 3 * (d / sides), sides - d)
      })
    trim.patch(
      b,
      'pockets',
      16,
      22,
      (u, v, i, j) => {
        const taper = 1 - 0.08 * v,
          x = (u - 0.5) * width * taper,
          y = v * bottom(x),
          rim = i === 0 || i === 16 || j === 0 || j === 22
        const at = place(x, y) ?? flat(true, side * mid, crown - height / 2)!
        return {at, lift: rim ? -0.3 : 1.5, shade: rim ? 0.55 : 0}
      },
      side < 0,
    )
    const over = (points: ReturnType<typeof patch>) =>
      points.map(q => ({...q, p: q.p.clone().addScaledVector(q.normal, 0.0015)}))
    trim.stitch(b, 'stitches', over(patch(2.4)), heavy)
    trim.stitch(b, 'stitches', over(patch(8)), heavy)
    for (const d of [4, 11]) trim.stitch(b, 'stitches', over(line(24, t => place((t - 0.5) * (width - 6), d))), heavy)
    // The yoke runs down from the side seam to the centre back.
    const yoke = (d: number) =>
      line(44, t => hip(side, mix(PI - 0.005, PI / 2 + 0.02, t), waistline(PI) - band - mix(52, 26, t) * s - d))
    trim.ribbon(b, 'whole', yoke(0), seam)
    trim.stitch(b, 'stitches', yoke(3), heavy)
    trim.stitch(b, 'stitches', yoke(8), heavy)
    if (fit.turnUp > 1) turnUp(b, block, side, fit.turnUp, 'whole')
    else {
      // The hem is folded up twice and sewn.
      trim.stitch(
        b,
        'stitches',
        line(110, t => leg(side, t, edge(t) + 13)),
        heavy,
      )
      trim.ribbon(
        b,
        'whole',
        line(110, t => leg(side, t, edge(t) + 15)),
        hemRidge,
      )
    }
  }
  for (const loop of sheet.loops()) if (sheet.nodes[loop[0]].p.y * 1000 < fork) trim.turn(b, 'whole', loop, 1.8, 7)

  // Centre seams: the seat, and the fly with its J of stitches.
  const seat = (d: number) => line(60, t => flat(true, d, mix(waistline(PI) - band, fork + 14 * s, t)))
  trim.ribbon(b, 'whole', seat(0), seam)
  trim.stitch(b, 'stitches', seat(3), heavy)
  trim.stitch(b, 'stitches', seat(8.5), heavy)
  const flyTop = waistline(0) - band,
    flyLow = mix(flyTop, fork, 0.78)
  trim.ribbon(
    b,
    'whole',
    line(50, t => flat(false, 1.5, mix(flyTop, fork + 22 * s, t))),
    [
      [-2.4, 0.1, 0.8],
      [-1.4, 1.7, 0.1],
      [2.6, 1.6, 0],
      [4.6, 0.3, 0.15],
    ],
  )
  for (const d of [30, 36])
    trim.stitch(
      b,
      'stitches',
      line(60, t => {
        const u = smooth((t - 0.6) / 0.4)
        return flat(false, mix(d, 3, u ** 1.5), mix(flyTop, flyLow - (d - 30), min(1, t * 1.1)))
      }),
      heavy,
    )
  trim.stitch(
    b,
    'stitches',
    line(24, t => flat(false, 4, mix(flyTop, flyLow, t))),
    heavy,
  )

  waistband(b, block, {band, region: 'waistband', stitches: 'stitches', loops: [0.62, 1.75, -0.62, -1.75, PI]})
  const front = flat(false, 6, waistline(0) - band / 2)
  if (front) trim.button(b, 'hardware', front, 8.5, {dome: true, lift: 2.6})
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut)
