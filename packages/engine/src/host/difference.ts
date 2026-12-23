// What changed between two renders of the same view, by area of the body.
import type {Pixels} from './outline.ts'

/** Which area of the body each cell of a picture shows, coarser than the picture. */
export interface AreaMap {
  readonly width: number
  readonly height: number
  /** One more than the index of the area, 0 for the background. */
  readonly cells: Uint8Array
}

export interface AreaChange {
  readonly area: string
  readonly changedPercent: number
}

export interface Difference {
  /** How much each pixel changed, 0 to 255. Below the threshold it is 0. */
  readonly change: Uint8Array
  /** Share of the character, in either picture, that changed. */
  readonly changedPercent: number
  /** Largest change first; areas without a change are left out. */
  readonly areas: readonly AreaChange[]
}

/** Sum of the channel differences that a person can see side by side. */
const SEEN = 18

/** Edges flicker by single pixels when the body moves by a hair: a change has neighbours that changed too. */
function inPatch(off: Uint16Array, width: number, height: number, x: number, y: number): boolean {
  let near = 0
  for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++)
    for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) if (off[v * width + u]! >= SEEN) near++
  return near > 3
}

const percent = (part: number, whole: number): number => (whole ? Math.round((1000 * part) / whole) / 10 : 0)

export function differenceOf(
  before: Pixels,
  after: Pixels,
  maps: readonly AreaMap[],
  names: readonly string[],
): Difference {
  const {width, height} = after
  if (before.width !== width || before.height !== height) throw new RangeError('The two pictures differ in size.')
  const off = new Uint16Array(width * height),
    change = new Uint8Array(width * height),
    all = new Float64Array(names.length + 1),
    changed = new Float64Array(names.length + 1)
  for (let i = 0; i < off.length; i++)
    for (let c = 0; c < 3; c++) off[i]! += Math.abs(before.data[4 * i + c]! - after.data[4 * i + c]!)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      // An area counts where either picture shows it, so that hair that is gone still belongs to the hair.
      let area = 0
      for (const map of maps) {
        const cell = Math.floor((y * map.height) / height) * map.width + Math.floor((x * map.width) / width)
        area ||= map.cells[cell] ?? 0
      }
      all[area]!++
      if (off[i]! < SEEN || !inPatch(off, width, height, x, y)) continue
      change[i] = Math.min(255, 70 + off[i]!)
      changed[area]!++
    }
  const sum = (list: Float64Array) => list.reduce((total, value) => total + value, 0) - list[0]!
  const areas = names
    .map((area, i) => ({area, changedPercent: percent(changed[i + 1]!, all[i + 1]!)}))
    .filter(({changedPercent}) => changedPercent > 0)
    .sort((a, b) => b.changedPercent - a.changedPercent)
  // Mostly a shadow on the floor, or the backdrop.
  const background = percent(changed[0]!, all[0]!)
  if (background > 0) areas.push({area: 'background', changedPercent: background})
  return {change, changedPercent: percent(sum(changed), sum(all)), areas}
}
