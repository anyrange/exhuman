// Tells the people in a picture from what is behind them, without a model: a studio backdrop is a smooth
// surface, and a simple room is a few colours. A picture that fits neither is refused with the reason.
import {piecesOf, type Box, type Mask} from './mask.ts'

export interface Pixels {
  readonly width: number
  readonly height: number
  /** RGBA, row by row. */
  readonly data: ArrayLike<number>
}

export type Rgb = [number, number, number]

export interface Segmented {
  readonly mask: Mask
  /** The mean colour behind the people. */
  readonly backdrop: Rgb
  /** `plain` is a smooth backdrop; `simple` a few colours, whose outline is a little less exact. */
  readonly kind: 'plain' | 'simple'
}

const MARGIN = 0.02
/** Sum of the channel differences that surely sets a figure apart from its backdrop. */
const CONTRAST = 60
/** The least difference that can, on a clean backdrop. */
const FAINT = 15

/** Mean difference of a gap that shows the backdrop, between an arm and the body. */
const CLEAN = 6.5

/** Six terms of a quadratic surface over the picture, for x and y in -1..1. */
const terms = (x: number, y: number) => [1, x, y, x * x, x * y, y * y]

/** Solves A x = b for a small symmetric positive matrix, by elimination with pivoting. */
function solveSmall(a: number[][], b: number[]): number[] {
  const n = b.length
  for (let i = 0; i < n; i++) {
    let pivot = i
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r]![i]!) > Math.abs(a[pivot]![i]!)) pivot = r
    ;[a[i], a[pivot]] = [a[pivot]!, a[i]!]
    ;[b[i], b[pivot]] = [b[pivot]!, b[i]!]
    const row = a[i]!
    if (Math.abs(row[i]!) < 1e-9) continue
    for (let r = i + 1; r < n; r++) {
      const f = a[r]![i]! / row[i]!
      for (let c = i; c < n; c++) a[r]![c]! -= f * row[c]!
      b[r]! -= f * b[i]!
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!
    for (let c = i + 1; c < n; c++) s -= a[i]![c]! * b[c]!
    b[i] = Math.abs(a[i]![i]!) < 1e-9 ? 0 : s / a[i]![i]!
  }
  return b
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0

/** For each row the median colour of its left and right margin. */
function margins({width, height, data}: Pixels) {
  const n = Math.max(2, Math.round(width * MARGIN)),
    left = new Float32Array(3 * height),
    right = new Float32Array(3 * height)
  let busy = 0
  for (let y = 0; y < height; y++)
    for (const [side, from] of [
      [left, 0],
      [right, width - n],
    ] as const) {
      for (let c = 0; c < 3; c++)
        side[3 * y + c] = median(Array.from({length: n}, (_, k) => data[4 * (y * width + from + k) + c]!))
      for (let k = 0; k < n; k++) {
        const i = 4 * (y * width + from + k)
        let off = 0
        for (let c = 0; c < 3; c++) off += Math.abs(data[i + c]! - side[3 * y + c]!)
        if (off > CONTRAST) busy++
      }
    }
  return {left, right, busy: busy / (2 * n * height)}
}

/** Whether both upper corners show more than the smooth change from side to side, such as panels or shelves. */
function busyTop({width, height, data}: Pixels, left: Float32Array, right: Float32Array): boolean {
  const n = Math.max(2, Math.round(height * MARGIN)),
    quarter = Math.floor(width / 4)
  const share = (from: number) => {
    let off = 0
    for (let y = 0; y < n; y++)
      for (let x = from; x < from + quarter; x++) {
        let sum = 0
        const t = x / width
        for (let c = 0; c < 3; c++)
          sum += Math.abs(data[4 * (y * width + x) + c]! - left[3 * y + c]! * (1 - t) - right[3 * y + c]! * t)
        if (sum > CONTRAST) off++
      }
    return off / (n * quarter)
  }
  return share(0) > 0.15 && share(width - quarter) > 0.15
}

/** The backdrop at every pixel: a line from margin to margin in each row, then a smooth surface through all of it. */
function smoothBackdrop(pixels: Pixels, left: Float32Array, right: Float32Array): Float32Array {
  const {width, height, data} = pixels,
    back = new Float32Array(3 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 3; c++) {
        const t = x / Math.max(1, width - 1)
        back[3 * (y * width + x) + c] = left[3 * y + c]! * (1 - t) + right[3 * y + c]! * t
      }
  // Lamps brighten the middle of a backdrop. What is left of that is smooth, so fit it and take it away too.
  const step = Math.max(1, Math.round(Math.sqrt((width * height) / 20_000)))
  for (let pass = 0; pass < 2; pass++) {
    const limit = pass ? CONTRAST / 2 : CONTRAST
    for (let c = 0; c < 3; c++) {
      const a = Array.from({length: 6}, () => Array.from({length: 6}, () => 0)),
        b = Array.from({length: 6}, () => 0)
      for (let y = 0; y < height; y += step)
        for (let x = 0; x < width; x += step) {
          const i = y * width + x
          let off = 0
          for (let k = 0; k < 3; k++) off += Math.abs(data[4 * i + k]! - back[3 * i + k]!)
          if (off > limit) continue
          const t = terms((2 * x) / width - 1, (2 * y) / height - 1),
            r = data[4 * i + c]! - back[3 * i + c]!
          for (let p = 0; p < 6; p++) {
            b[p]! += t[p]! * r
            for (let q = 0; q < 6; q++) a[p]![q]! += t[p]! * t[q]!
          }
        }
      const s = solveSmall(a, b)
      const [s0, sx, sy, sxx, sxy, syy] = s as [number, number, number, number, number, number]
      for (let y = 0; y < height; y++) {
        const v = (2 * y) / height - 1,
          flat = s0 + sy * v + syy * v * v,
          tilt = sx + sxy * v
        for (let x = 0; x < width; x++) {
          const u = (2 * x) / width - 1
          back[3 * (y * width + x) + c]! += Math.max(-CONTRAST / 2, Math.min(CONTRAST / 2, flat + u * (tilt + sxx * u)))
        }
      }
    }
  }
  return back
}

/** How far every pixel is from a smooth backdrop. */
function offBackdrop({width, height, data}: Pixels, back: Float32Array): Float32Array {
  const off = new Float32Array(width * height)
  for (let i = 0; i < off.length; i++) {
    let sum = 0
    for (let c = 0; c < 3; c++) sum += Math.abs(data[4 * i + c]! - back[3 * i + c]!)
    off[i] = sum
  }
  return off
}

/** The floor in a shadow or in a pool of light: the backdrop's tint, darker or brighter, without edges. */
function isFloor({width, data}: Pixels, back: Float32Array, i: number): boolean {
  const [r, g, b] = [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!],
    [br, bg, bb] = [back[3 * i]!, back[3 * i + 1]!, back[3 * i + 2]!]
  const light = (r + g + b + 6) / (br + bg + bb + 6)
  if (light < 0.6 || light > 6) return false
  // Warmth and tint per brightness, which a lamp or a shadow changes little.
  const sum = r + g + b + 24,
    bsum = br + bg + bb + 24
  if (Math.abs((r - b) / sum - (br - bb) / bsum) > 0.06 || Math.abs((g - r) / sum - (bg - br) / bsum) > 0.04)
    return false
  let edge = 0
  for (const j of [i - 2, i + 2, i - 2 * width, i + 2 * width]) {
    const v = data[4 * j + 1]
    if (v !== undefined) edge = Math.max(edge, Math.abs(v - g))
  }
  return edge < 9
}

/** Few colours that cover the margins of a busy picture, or null when it takes too many. */
function palette({width, height, data}: Pixels): Rgb[] | null {
  const n = Math.max(2, Math.round(width * MARGIN)),
    samples: Rgb[] = []
  const take = (x: number, y: number) => {
    const i = 4 * (y * width + x)
    samples.push([data[i]!, data[i + 1]!, data[i + 2]!])
  }
  for (let y = 0; y < height; y += 2) for (let k = 0; k < n; k++) for (const x of [k, width - 1 - k]) take(x, y)
  for (let x = 0; x < width; x += 2) for (let y = 0; y < n; y++) take(x, y)
  const colors: Rgb[] = []
  let left = samples
  while (left.length > 0.02 * samples.length) {
    if (colors.length === 8) return null
    const seed = left[left.length >> 1]!
    let center = seed
    for (let k = 0; k < 4; k++) {
      const near = left.filter(s => distance(s, center) < CONTRAST)
      if (!near.length) break
      center = [0, 1, 2].map(c => near.reduce((sum, s) => sum + s[c]!, 0) / near.length) as Rgb
    }
    const rest = left.filter(s => distance(s, center) >= CONTRAST)
    if (rest.length === left.length) return null
    colors.push(center)
    left = rest
  }
  return colors
}

const distance = (a: Rgb, b: Rgb) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

/** Everything that is not backdrop. Backdrop reaches the picture's edge, or shows clearly between arm and body. */
function figureMask(width: number, height: number, off: Float32Array, limit: number, floor?: (i: number) => boolean) {
  const like = new Uint8Array(width * height)
  for (let i = 0; i < like.length; i++) like[i] = off[i]! <= limit || floor?.(i) ? 1 : 0
  const {ids, pieces} = piecesOf({width, height, data: like})
  const sum = new Float64Array(pieces.length + 1)
  for (let i = 0; i < ids.length; i++) sum[ids[i]!]! += off[i]!
  const open = new Uint8Array(pieces.length + 1)
  for (const {id, area, left, right, top} of pieces) {
    const edge = left === 0 || right === width || top === 0
    // A gap between arm and body is as clean as the backdrop; the shaded side of a white shirt is not.
    open[id] = Number(edge || (area > 0.0002 * like.length && sum[id]! / area < CLEAN))
  }
  const data = new Uint8Array(like.length)
  for (let i = 0; i < data.length; i++) data[i] = open[ids[i]!] ? 0 : 1
  return {width, height, data} satisfies Mask
}

export function segment(pixels: Pixels): Segmented | {readonly refused: string} {
  const {width, height} = pixels
  const {left, right, busy} = margins(pixels)
  if (busy <= 0.04 && !busyTop(pixels, left, right)) {
    const back = smoothBackdrop(pixels, left, right)
    const off = offBackdrop(pixels, back)
    const n = Math.max(2, Math.round(width * MARGIN)),
      noise: number[] = []
    for (let y = 0; y < height; y++)
      for (let k = 0; k < n; k++) noise.push(off[y * width + k]!, off[y * width + width - 1 - k]!)
    noise.sort((a, b) => a - b)
    const limit = Math.max(FAINT, Math.min(CONTRAST, 3 * (noise[Math.floor(0.95 * noise.length)] ?? 0)))
    const first = figureMask(width, height, off, limit)
    const bottom = lowestOf(first)
    // Only the floor carries a shadow or a pool of light that touches the figure.
    const ground = bottom.bottom - 0.2 * (bottom.bottom - bottom.top)
    const mask = figureMask(width, height, off, limit, i => i / width > ground && isFloor(pixels, back, i))
    const mean: Rgb = [0, 0, 0]
    for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) mean[c]! += back[3 * i + c]! / (width * height)
    return {mask, backdrop: mean, kind: 'plain'}
  }
  const colors = palette(pixels)
  if (!colors) return {refused: 'the background has too many colours to tell the person from it'}
  const off = new Float32Array(width * height)
  for (let i = 0; i < off.length; i++) {
    const at: Rgb = [pixels.data[4 * i]!, pixels.data[4 * i + 1]!, pixels.data[4 * i + 2]!]
    off[i] = Math.min(...colors.map(color => distance(at, color)))
  }
  const mask = figureMask(width, height, off, CONTRAST)
  const main = figuresIn(mask)[0]
  const area = main ? main.area / (width * height) : 0
  if (!main || area < 0.02) return {refused: 'nothing in it stands out from the background as a whole person'}
  if (main.left <= 1 && main.right >= width - 1)
    return {refused: 'the person and the background share colours, so the outline runs into the background'}
  // Clothes in a colour of the room leave the outline in shreds.
  const solid = main.area / ((main.right - main.left) * (main.bottom - main.top))
  if (solid < 0.18) return {refused: 'the person and the background share colours, so parts of the outline are missing'}
  return {mask, backdrop: colors[0]!, kind: 'simple'}
}

function lowestOf(mask: Mask): Pick<Box, 'top' | 'bottom'> {
  return figuresIn(mask)[0] ?? {top: 0, bottom: mask.height}
}

export interface Figure extends Box {
  readonly area: number
  /** The figure alone, on the grid of the picture. */
  readonly mask: Mask
  /** Cut off by the picture's lower edge: a portrait rather than a whole person. */
  readonly cropped: boolean
}

/** The people of a picture from left to right, without stray pieces. The first one is the largest when `largestFirst`. */
export function figuresOf(mask: Mask): Figure[] {
  const {ids, pieces} = piecesOf(mask)
  const largest = Math.max(0, ...pieces.map(p => p.area)),
    tallest = Math.max(0, ...pieces.filter(p => p.area > 0.12 * largest).map(p => p.bottom - p.top))
  if (largest < 0.002 * mask.data.length) return []
  return pieces
    .filter(p => p.area > 0.12 * largest && p.bottom - p.top > 0.6 * tallest)
    .sort((a, b) => a.left - b.left)
    .map(({id, area, left, right, top, bottom}) => {
      const data = new Uint8Array(mask.data.length)
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++) {
          const i = y * mask.width + x
          if (ids[i] === id) data[i] = 1
        }
      return {area, left, right, top, bottom, cropped: bottom >= mask.height - 1, mask: {...mask, data}}
    })
}

const figuresIn = (mask: Mask) =>
  piecesOf(mask)
    .pieces.filter(p => p.area > 0.002 * mask.data.length)
    .sort((a, b) => b.area - a.area)
