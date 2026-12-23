// What jeans and chinos share: seams, the waistband with its loops, and the turned-up hem.
import type {NightBuilder} from '../../types/night-outerwear.ts'
import type {ClothPoint} from '../shell.ts'
import {line, type LegBlock} from './leg-shell.ts'

const {PI, abs, hypot, max} = Math

/** A lapped seam: offset across, height, shade. */
export const seam = [
  [-1.6, 0.1, 0.35],
  [-0.8, 0.9, 0.05],
  [0.9, 0.9, 0.05],
  [1.4, 0.1, 0.5],
] as const
/** The upper edge of a hem that is folded inside and sewn. */
export const hemRidge = [
  [-1.2, 0.8, 0],
  [0.2, 0.6, 0.1],
  [1, -0.2, 0.5],
] as const
/** The same line, lying on trim of that thickness, mm. */
export const over = (points: ClothPoint[], lift: number): ClothPoint[] =>
  points.map(q => ({...q, p: q.p.clone().addScaledVector(q.normal, 0.001 * lift)}))

export function waistband(
  b: NightBuilder,
  {sheet: {trim}, hip, flat, waistline, fork}: LegBlock,
  {band, region, stitches, loops}: {band: number; region: string; stitches: string | null; loops: readonly number[]},
): void {
  const around = (t: number, y: number) => {
    const a = t * 2 * PI - PI
    return hip(a < 0 ? -1 : 1, abs(a), max(fork + 30, waistline(a) - y))
  }
  // Folded over its top edge.
  const turned = [
    [16, -1.8, 0.8],
    [2, -1.6, 0.6],
    [0.6, -0.6, 0.3],
    [0.5, 1, 0.05],
    [1.4, 2.2, 0],
    [band / 2, 2.5, 0],
    [band - 2, 2.3, 0.05],
    [band, 1.4, 0.3],
    [band + 0.8, -0.4, 0.7],
  ] as const
  trim.patch(b, region, 150, turned.length - 1, (u, _, _i, j) => ({
    at: around(u, max(1.2, turned[j][0]))!,
    lift: turned[j][1],
    shade: turned[j][2],
  }))
  if (stitches)
    for (const y of [4, band - 4])
      trim.stitch(
        b,
        stitches,
        over(
          line(150, t => around(t, y)),
          2.4,
        ),
      )
  // The end of the band laps over at the front.
  const lap = line(8, t => flat(false, -7, waistline(0) - 1.5 - t * (band - 2)))
  trim.ribbon(b, region, over(lap, 2.2), [
    [-0.8, 0, 0.6],
    [0, 0.7, 0.1],
    [3, 0.5, 0],
    [5, -0.2, 0],
  ])
  // Their own region: a shirt goes under the band, not into the loops.
  const w = 11,
    loop = [
      [-1.5, 1.8, 0.4],
      [1, 4.4, 0],
      [6, 5, 0],
      [band - 5, 5, 0.05],
      [band + 5, 3.4, 0.05],
      [band + 9, 0.6, 0.5],
    ] as const
  for (const a of loops)
    trim.patch(b, 'loops', 4, loop.length - 1, (u, _, i, j) => {
      const side = i === 0 || i === 4
      return {
        at: hip(a < 0 ? -1 : 1, abs(a) + ((u - 0.5) * w) / 150, waistline(a) - max(1.2, loop[j][0]))!,
        lift: side ? loop[j][1] - 1.6 : loop[j][1],
        shade: side ? 0.4 : loop[j][2],
      }
    })
}

/** The end of the leg folded up on the outside, `height` mm deep. */
export function turnUp(
  b: NightBuilder,
  {sheet: {trim}, leg, hem}: LegBlock,
  side: number,
  height: number,
  region: string,
): void {
  const cols = 90
  const low = Array.from({length: cols + 1}, (_, i) => {
    // Below a raised edge the ray meets the other side of the leg, away from the cloth above.
    const above = leg(side, i / cols, hem + 60)?.p
    const found = (y: number) => {
      const p = leg(side, i / cols, y)?.p
      return !!p && (!above || hypot(p.x - above.x, p.z - above.z) < 0.03)
    }
    let y = hem - 12
    while (y < hem + 40 && !found(y)) y += 1
    return y + 0.5
  })
  // Where the hem rises over the shoe its height comes in steps, so draw the fold's edge smooth above them.
  const round = (i: number) => (i + cols) % cols
  let line = low.map((_, i) => max(...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(k => low[round(i + k)])))
  for (let pass = 0; pass < 10; pass++)
    line = line.map((y, i) => max(low[i], 0.5 * y + 0.25 * (line[round(i - 1)] + line[round(i + 1)])))
  const rows = [
    [0, -0.6, 0.3],
    [0, 1.4, 0.1],
    [1.2, 2.8, 0],
    [height * 0.35, 3.3, 0],
    [height * 0.7, 3.2, 0],
    [height - 1.2, 3, 0],
    [height, 2.2, 0.15],
    [height - 0.4, 0.6, 0.6],
  ] as const
  trim.patch(
    b,
    region,
    cols,
    rows.length - 1,
    (u, _, i, j) => ({at: leg(side, u, line[i] + rows[j][0])!, lift: rows[j][1], shade: rows[j][2]}),
    side > 0,
  )
}
