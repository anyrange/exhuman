// Lays the character's face over a portrait and finds, for a grid of places, how far the picture is off
// there. The finder's points know where features usually are; the edges of lids, lips, nostrils and folds
// know where they are on this person.
import {lab} from './colors.ts'
import {blur} from './planes.ts'
import type {Pixels} from './picture.ts'

/** Two pictures of a face in one frame. */
export interface Frame {
  /** Pixels per millimetre of the face. */
  readonly scale: number
  readonly size: number
}
export const FRAME: Frame = {scale: 2.5, size: 400}

/** What the picture shows at a place of the character's: `x`, `y` in the frame, moved by `dx`, `dy`. */
export interface Shift {
  readonly x: number
  readonly y: number
  readonly dx: number
  readonly dy: number
  /** Two directions at right angles, each with how sure the shift along it is: one over millimetres. */
  readonly along: readonly [readonly [number, number, number], readonly [number, number, number]]
}

const BINS = 8
const CHANNELS = 2 * BINS

/** Directions of the edges around each pixel, in lightness and in redness, freed of how strong the light is. */
export function edges({data}: Pixels, size: number, spread: number, scale: number): Float32Array[] {
  const planes = [new Float32Array(size * size), new Float32Array(size * size)] as const
  for (let i = 0; i < size * size; i++) {
    const [l, a] = lab([data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!])
    planes[0][i] = l
    planes[1][i] = 1.6 * a
  }
  const out: Float32Array[] = []
  for (const plane of planes) {
    const soft = blur(plane, size, size, 0.35 * scale)
    const bins = Array.from({length: BINS}, () => new Float32Array(size * size))
    for (let y = 1; y < size - 1; y++)
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x,
          gx = soft[i + 1]! - soft[i - 1]!,
          gy = soft[i + size]! - soft[i - size]!,
          strength = Math.hypot(gx, gy)
        if (strength < 1e-4) continue
        const turn = ((Math.atan2(gy, gx) / (2 * Math.PI) + 1) % 1) * BINS,
          low = Math.floor(turn),
          part = turn - low
        bins[low % BINS]![i]! += strength * (1 - part)
        bins[(low + 1) % BINS]![i]! += strength * part
      }
    out.push(...bins.map(bin => blur(bin, size, size, spread * scale)))
  }
  // Strong and weak edges count alike, but noise is not an edge.
  const energy = new Float32Array(size * size)
  for (const plane of out) for (let i = 0; i < energy.length; i++) energy[i]! += plane[i]! ** 2
  const around = blur(energy, size, size, 3 * scale)
  const floor = 0.4
  for (const plane of out) for (let i = 0; i < energy.length; i++) plane[i]! /= Math.sqrt(around[i]! + floor ** 2)
  return out
}

interface Level {
  readonly spread: number
  /** Window, reach and step in mm. */
  readonly window: number
  readonly reach: number
  readonly step: number
  readonly stiff: number
}
const LEVELS: ReadonlyArray<Level> = [
  {spread: 1.4, window: 3, reach: 4.8, step: 0.8, stiff: 0.03},
  {spread: 0.7, window: 1.8, reach: 1.6, step: 0.4, stiff: 0.06},
]
/** Pixels of the frame between the places. */
const NODE = 5

/**
 * How the portrait is shifted against the character's picture. `known` says where the character's skin shows
 * and `clear` where the portrait shows the person's.
 */
export function findShifts(
  own: Pixels,
  picture: Pixels,
  known: Uint8Array,
  clear: Uint8Array,
  /** Where the middle of a face seen from the front lies: its two halves then help each other. */
  middle?: number,
  {scale, size}: Frame = FRAME,
): Shift[] {
  const across = Math.floor(size / NODE)
  let flow = new Float32Array(2 * across * across)
  let shifts: Shift[] = []
  for (const {spread, window, reach, step, stiff} of LEVELS) {
    const a = edges(own, size, spread, scale),
      b = edges(picture, size, spread, scale)
    const steps = Math.round(reach / step),
      wide = 2 * steps + 1,
      count = wide * wide
    const costs = new Float32Array(across * across * count),
      half = size >> 1
    // The flow so far, for every second pixel.
    const base = new Float32Array(2 * half * half)
    for (let y = 0; y < half; y++)
      for (let x = 0; x < half; x++)
        for (let c = 0; c < 2; c++)
          base[2 * (y * half + x) + c] = between(flow, across, (2 * x) / NODE, (2 * y) / NODE, c)
    const gap = new Float32Array(half * half),
      valid = new Float32Array(half * half)
    for (let k = 0; k < count; k++) {
      const mx = ((k % wide) - steps) * step * scale,
        my = (Math.floor(k / wide) - steps) * step * scale
      for (let y = 0; y < half; y++)
        for (let x = 0; x < half; x++) {
          const h = y * half + x,
            i = 2 * y * size + 2 * x
          gap[h] = valid[h] = 0
          if (!known[i]) continue
          const px = Math.round(2 * x + base[2 * h]! + mx),
            py = Math.round(2 * y + base[2 * h + 1]! + my)
          if (px < 1 || py < 1 || px >= size - 1 || py >= size - 1) continue
          const j = py * size + px
          if (!clear[j]) continue
          let sum = 0
          for (let c = 0; c < CHANNELS; c++) {
            const d = a[c]![i]! - b[c]![j]!
            sum += d * d
          }
          gap[h] = sum
          valid[h] = 1
        }
      const total = blur(gap, half, half, (window * scale) / 2),
        seen = blur(valid, half, half, (window * scale) / 2)
      for (let n = 0; n < across * across; n++) {
        const h = Math.min(half - 1, Math.floor((Math.floor(n / across) * NODE) / 2)) * half + ((n % across) * NODE) / 2
        const at = Math.floor(h)
        costs[n * count + k] = seen[at]! > 0.35 ? total[at]! / seen[at]! : NaN
      }
    }
    // Neighbours pull each other: a place with nothing to see goes where those around it go.
    const move = new Float32Array(2 * across * across)
    const usable = new Uint8Array(across * across)
    for (let n = 0; n < usable.length; n++) {
      usable[n] = 1
      for (let k = 0; k < count; k++) if (Number.isNaN(costs[n * count + k])) usable[n] = 0
    }
    for (let round = 0; round < 24; round++) {
      const mean = blur2(move, usable, across, round < 8 ? 3 : 1.5)
      for (let n = 0; n < usable.length; n++) {
        if (!usable[n]) {
          move[2 * n] = mean[2 * n]!
          move[2 * n + 1] = mean[2 * n + 1]!
          continue
        }
        const pull = round ? stiff : 0
        // The place on the other side of the nose.
        const other =
          middle === undefined ? -1 : Math.round(2 * (middle / NODE) - (n % across)) + Math.floor(n / across) * across
        const paired =
          round > 0 && other >= 0 && Math.floor(other / across) === Math.floor(n / across) && usable[other] === 1
        let least = Infinity,
          best = 0
        for (let k = 0; k < count; k++) {
          const dx = ((k % wide) - steps) * step - mean[2 * n]!,
            dy = (Math.floor(k / wide) - steps) * step - mean[2 * n + 1]!
          let cost = costs[n * count + k]! + pull * (dx * dx + dy * dy)
          if (paired) {
            const ex = ((k % wide) - steps) * step + mean[2 * other]!,
              ey = (Math.floor(k / wide) - steps) * step - mean[2 * other + 1]!
            cost += 0.7 * pull * (ex * ex + ey * ey)
          }
          if (cost < least) {
            least = cost
            best = k
          }
        }
        move[2 * n] = ((best % wide) - steps) * step
        move[2 * n + 1] = (Math.floor(best / wide) - steps) * step
      }
    }
    shifts = []
    const next = new Float32Array(flow.length)
    for (let n = 0; n < usable.length; n++) {
      const x = (n % across) * NODE,
        y = Math.floor(n / across) * NODE
      let [dx, dy] = [move[2 * n]!, move[2 * n + 1]!]
      if (usable[n]) {
        const cx = Math.min(wide - 2, Math.max(1, Math.round(dx / step) + steps)),
          cy = Math.min(wide - 2, Math.max(1, Math.round(dy / step) + steps))
        const cost = (i: number, j: number) => costs[n * count + (cy + j) * wide + cx + i]!
        const c0 = cost(0, 0)
        const xx = (cost(1, 0) + cost(-1, 0) - 2 * c0) / step ** 2,
          yy = (cost(0, 1) + cost(0, -1) - 2 * c0) / step ** 2,
          xy = (cost(1, 1) + cost(-1, -1) - cost(1, -1) - cost(-1, 1)) / (4 * step ** 2)
        const gx = (cost(1, 0) - cost(-1, 0)) / (2 * step),
          gy = (cost(0, 1) - cost(0, -1)) / (2 * step)
        const turn = 0.5 * Math.atan2(2 * xy, xx - yy),
          [c, s] = [Math.cos(turn), Math.sin(turn)]
        const directions = [
          [c, s, xx * c * c + 2 * xy * c * s + yy * s * s],
          [-s, c, xx * s * s - 2 * xy * c * s + yy * c * c],
        ] as const
        dx = (cx - steps) * step
        dy = (cy - steps) * step
        const along = directions.map(([ux, uy, bend]) => {
          if (bend <= 1e-3) return [ux, uy, 0] as const
          const t = Math.max(-step, Math.min(step, -(gx * ux + gy * uy) / bend))
          dx += t * ux
          dy += t * uy
          // The cost grows by its own size within one standard deviation.
          return [ux, uy, Math.min(1 / 0.3, Math.sqrt(bend / 2 / (c0 + 0.02)))] as const
        }) as [readonly [number, number, number], readonly [number, number, number]]
        shifts.push({
          x,
          y,
          dx: between(flow, across, x / NODE, y / NODE, 0) + dx * scale,
          dy: between(flow, across, x / NODE, y / NODE, 1) + dy * scale,
          along,
        })
      }
      next[2 * n] = between(flow, across, x / NODE, y / NODE, 0) + dx * scale
      next[2 * n + 1] = between(flow, across, x / NODE, y / NODE, 1) + dy * scale
    }
    flow = next
  }
  return shifts
}

function between(field: Float32Array, across: number, x: number, y: number, c: number): number {
  const x0 = Math.min(across - 1, Math.floor(x)),
    y0 = Math.min(across - 1, Math.floor(y)),
    x1 = Math.min(across - 1, x0 + 1),
    y1 = Math.min(across - 1, y0 + 1),
    [u, v] = [x - Math.floor(x), y - Math.floor(y)]
  const at = (i: number, j: number) => field[2 * (j * across + i) + c]!
  return (at(x0, y0) * (1 - u) + at(x1, y0) * u) * (1 - v) + (at(x0, y1) * (1 - u) + at(x1, y1) * u) * v
}

/** The smooth flow that the usable places agree on. */
function blur2(move: Float32Array, usable: Uint8Array, across: number, sigma: number): Float32Array {
  const [x, y, w] = [0, 1, 2].map(() => new Float32Array(across * across)) as [Float32Array, Float32Array, Float32Array]
  for (let n = 0; n < usable.length; n++) {
    const weight = usable[n] ? 1 : 0.02
    x[n] = move[2 * n]! * weight
    y[n] = move[2 * n + 1]! * weight
    w[n] = weight
  }
  const [bx, by, bw] = [x, y, w].map(p => blur(p, across, across, sigma)) as [Float32Array, Float32Array, Float32Array]
  const out = new Float32Array(move.length)
  for (let n = 0; n < usable.length; n++) {
    out[2 * n] = bx[n]! / Math.max(1e-9, bw[n]!)
    out[2 * n + 1] = by[n]! / Math.max(1e-9, bw[n]!)
  }
  return out
}
