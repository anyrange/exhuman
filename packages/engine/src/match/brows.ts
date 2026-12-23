// How thick the brows of a face are, seen in a picture. The points of the face finder lie on a brow of usual
// width whatever is there, so this looks at the pixels across it.
import {luminance} from './colors.ts'
import {faceLength, type Face} from './face-points.ts'
import type {Pixels, Rgb} from './picture.ts'

/** Inner end, arch and tail: pairs of a lower and an upper point, right brow and left brow. */
const STATIONS = {
  inner: [
    [65, 66],
    [55, 107],
    [295, 296],
    [285, 336],
  ],
  middle: [
    [52, 105],
    [282, 334],
  ],
  outer: [
    [53, 63],
    [283, 293],
  ],
} as const
export type BrowPart = keyof typeof STATIONS
export type BrowWidths = {readonly [P in BrowPart]: number | null}

/** The share of the way from skin to hair at which a pixel belongs to the brow. */
const HAIRY = 0.4

/** How wide the hair of each part is across the brow, in % of the length of the face; null where hair covers it. */
export function browWidths(pixels: Pixels, face: Face, skin: Rgb, brow: Rgb): BrowWidths {
  const size = faceLength(face),
    light = luminance(skin),
    contrast = light - luminance(brow)
  const across = ([low, high]: readonly [number, number]): number | null => {
    const [a, b] = [face.points[low]!, face.points[high]!]
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const long = Math.hypot(dx, dy)
    if (contrast < 12 || long < 2) return null
    // From just above the crease of the lid to well above the brow, the mean of seven lines side by side: single
    // hairs do not make gaps.
    const [from, to] = [-0.4, 2.2],
      step = 0.5 / long
    const dark: number[] = []
    for (let t = from; t < to; t += step) {
      let sum = 0
      for (let line = -3; line <= 3; line++) {
        const x = Math.round(a[0] + dx * t + 0.008 * size * line * (dy / long)),
          y = Math.round(a[1] + dy * t - 0.008 * size * line * (dx / long))
        if (x < 0 || y < 0 || x >= pixels.width || y >= pixels.height) return null
        const i = 4 * (y * pixels.width + x)
        sum += light - luminance([pixels.data[i]!, pixels.data[i + 1]!, pixels.data[i + 2]!])
      }
      dark.push(sum / 7 / contrast)
    }
    // The run of dark pixels around the darkest one near the points: a crease or lashes below are another run.
    let peak = -1
    for (const [i, v] of dark.entries()) {
      const t = from + i * step
      if (t > -0.1 && t < 1.4 && (peak < 0 || v > dark[peak]!)) peak = i
    }
    if (peak < 0 || dark[peak]! < HAIRY) return 0
    let [first, last] = [peak, peak]
    while (first > 0 && dark[first - 1]! >= HAIRY) first--
    while (last < dark.length - 1 && dark[last + 1]! >= HAIRY) last++
    // Dark all the way up is a fringe.
    return last === dark.length - 1 ? null : (100 * 0.5 * (last - first + 1)) / size
  }
  const mean = (part: BrowPart) => {
    const seen = STATIONS[part].flatMap(pair => across(pair) ?? [])
    return seen.length ? seen.reduce((sum, v) => sum + v, 0) / seen.length : null
  }
  return {inner: mean('inner'), middle: mean('middle'), outer: mean('outer')}
}
