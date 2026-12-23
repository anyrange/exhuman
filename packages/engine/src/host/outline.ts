// Measures the outline of a figure in a picture, so that a render can be held against a reference.

import {resample} from '../match/mask.ts'
import {segment, type Pixels, type Rgb} from '../match/picture.ts'

export type {Pixels}

export interface Outline {
  readonly width: number
  readonly height: number
  readonly mask: Uint8Array
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

export interface OutlineBand {
  /** From the top of the figure (0) to its bottom (1). */
  readonly at: number
  /** Filled width in percent of the figure's height. */
  readonly reference: number
  readonly render: number
  /** Shared share of both outlines at this height, 0..1. */
  readonly overlap: number
  /** The width of each piece, left to right, where either outline has more than one. */
  readonly parts?: {readonly reference: number[]; readonly render: number[]}
}

/** The figure of a transparent render. */
export function renderedOutline({width, height, data}: Pixels): Outline | null {
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) mask[i] = Number(data[4 * i + 3]! > 96)
  return largest(mask, width, height)
}

/** The largest figure of a reference picture with the colour behind it, or why it cannot be told from there. */
export function picturedOutline(
  pixels: Pixels,
): {readonly outline: Outline; readonly backdrop: Rgb} | {readonly refused: string} {
  const cut = segment(pixels)
  if ('refused' in cut) return cut
  const outline = largest(cut.mask.data, pixels.width, pixels.height)
  return outline ? {outline, backdrop: cut.backdrop} : {refused: 'nothing in it stands out from the background'}
}

/** A part of a picture on a grid of its own: `scale` pixels of the picture make one of the crop. */
export interface Crop {
  readonly left: number
  readonly top: number
  readonly scale: number
  readonly width: number
  readonly height: number
}

/**
 * The largest figure in a part of a picture. The backdrop is read from the whole picture: in the margins of a
 * tight crop stand sleeves, hands and neighbours, which would pass for a restless backdrop and hide pale clothes.
 */
export function croppedOutline(whole: Pixels, crop: Crop): ReturnType<typeof picturedOutline> {
  const cut = segment(whole)
  if ('refused' in cut) return cut
  const {data} = resample(cut.mask, crop.left, crop.top, crop.scale, crop.width, crop.height)
  const outline = largest(data, crop.width, crop.height)
  return outline ? {outline, backdrop: cut.backdrop} : {refused: 'nothing in it stands out from the background'}
}

// A crop of a turnaround often holds a hand of the figure next to it. Keep the largest piece only.
function largest(mask: Uint8Array, width: number, height: number): Outline | null {
  const piece = new Int32Array(mask.length),
    stack: number[] = []
  let best = 0,
    bestSize = 0,
    id = 0
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || piece[start]) continue
    id++
    let size = 0
    piece[start] = id
    stack.push(start)
    for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
      size++
      const x = i % width
      for (const [j, inside] of [
        [i - 1, x > 0],
        [i + 1, x < width - 1],
        [i - width, i >= width],
        [i + width, i < mask.length - width],
      ] as const)
        if (inside && mask[j] && !piece[j]) {
          piece[j] = id
          stack.push(j)
        }
    }
    if (size > bestSize) {
      bestSize = size
      best = id
    }
  }
  if (bestSize < 0.005 * mask.length) return null
  let left = width,
    right = 0,
    top = height,
    bottom = 0
  for (let i = 0; i < mask.length; i++) {
    mask[i] = Number(piece[i] === best)
    if (!mask[i]) continue
    const x = i % width,
      y = Math.floor(i / width)
    left = Math.min(left, x)
    right = Math.max(right, x + 1)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y + 1)
  }
  return {width, height, mask, left, right, top, bottom}
}

/** The middle of the figure's upper quarter. The head and torso hold still while arms and legs differ. */
export function axisOf({mask, width, top, bottom}: Outline): number {
  let sum = 0,
    count = 0
  for (let y = top; y < top + (bottom - top) / 4; y++)
    for (let x = 0; x < width; x++)
      if (mask[y * width + x]) {
        sum += x + 0.5
        count++
      }
  return count ? sum / count : width / 2
}

/** Counts one more filled point: into the last piece when the point before it was filled too. */
function extend(run: number[], goesOn: boolean) {
  if (goesOn) run[run.length - 1]!++
  else run.push(1)
}

/** Both outlines at the same height and axis: how far they overlap, and their widths from head to foot. */
export function compareOutlines(
  reference: Outline,
  render: Outline,
  bands = 20,
): {overlap: number; bands: OutlineBand[]} {
  const rows = 400
  const sampler = (outline: Outline) => {
    const scale = (outline.bottom - outline.top) / rows,
      axis = axisOf(outline)
    return (x: number, row: number) => {
      const px = Math.floor(axis + x * scale),
        py = Math.min(outline.bottom - 1, Math.floor(outline.top + (row + 0.5) * scale))
      return px >= 0 && px < outline.width && outline.mask[py * outline.width + px] === 1
    }
  }
  const inReference = sampler(reference),
    inRender = sampler(render)
  const lines = Array.from({length: rows}, () => ({runs: [[], []] as [number[], number[]], both: 0, either: 0}))
  let both = 0,
    either = 0
  for (const [row, line] of lines.entries()) {
    let [wasA, wasB] = [false, false]
    for (let x = -rows; x < rows; x++) {
      const a = inReference(x + 0.5, row),
        b = inRender(x + 0.5, row)
      if (a) extend(line.runs[0], wasA)
      if (b) extend(line.runs[1], wasB)
      if (a && b) line.both++
      if (a || b) line.either++
      wasA = a
      wasB = b
    }
    both += line.both
    either += line.either
  }
  const share = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 1000 : 0)
  const total = (run: number[]) => run.reduce((sum, width) => sum + width, 0)
  const percent = (value: number) => Math.round((1000 * value) / rows) / 10
  return {
    overlap: share(both, either),
    bands: Array.from({length: bands}, (_, i) => {
      const at = (i + 0.5) / bands,
        {runs, ...line} = lines[Math.floor(at * rows)]!
      // Hair ends and laces are a few points wide and would only add noise.
      const [a, b] = runs.map(run => run.filter(width => width > 0.01 * rows).map(percent)) as [number[], number[]]
      return {
        at: Math.round(at * 1000) / 1000,
        reference: percent(total(runs[0])),
        render: percent(total(runs[1])),
        overlap: share(line.both, line.either),
        ...(a.length > 1 || b.length > 1 ? {parts: {reference: a, render: b}} : {}),
      }
    }),
  }
}
