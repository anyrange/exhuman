// Where the arms hang. Loose sleeves hide how the arm runs, so the fit of the body can hardly see its angle; the
// hands and forearms beside the body show it.
import type {Mask} from './mask.ts'
import {gridHeight, gridTop, ROWS} from './body.ts'

/** The middle of the arm in one row on each side of the body, or null where it does not stand free. */
function beside(mask: Mask, y: number, axis: number): readonly [number | null, number | null] {
  const runs: [number, number][] = []
  for (let x = 0; x < mask.width; x++) {
    if (!mask.data[y * mask.width + x]) continue
    const last = runs.at(-1)
    if (last && last[1] === x) last[1] = x + 1
    else runs.push([x, x + 1])
  }
  const body = runs.findIndex(([from, to]) => from <= axis && to > axis)
  // Below the crotch the runs are legs.
  if (body < 0) return [null, null]
  const middle = (part: [number, number][]) => (part.length ? (part[0]![0] + part.at(-1)![1]) / 2 : null)
  return [middle(runs.slice(0, body)), middle(runs.slice(body + 1))]
}

/** Fewer rows than this may be a finger or a fold. */
const LEAST = 8

/**
 * Degrees by which each arm (left and right in the picture) hangs further to the right in `wanted` than in `drawn`,
 * measured from its shoulder; null when it does not stand free of the body in both.
 */
export function armTurns(
  wanted: Mask,
  drawn: Mask,
  axis: number,
  shoulders: readonly [readonly [number, number], readonly [number, number]],
): [number | null, number | null] {
  return [0, 1].map(side => {
    const [sx, sy] = shoulders[side]!
    let sum = 0,
      rows = 0
    // The upper arm lies against the chest, and its sleeve may billow.
    for (let y = Math.ceil(sy + 0.12 * ROWS); y < Math.min(gridHeight, gridTop + 0.62 * ROWS); y++) {
      const a = beside(wanted, y, axis)[side],
        b = beside(drawn, y, axis)[side]
      if (a == null || b == null) continue
      sum += Math.atan2(a - sx, y + 0.5 - sy) - Math.atan2(b - sx, y + 0.5 - sy)
      rows++
    }
    return rows < LEAST ? null : ((sum / rows) * 180) / Math.PI
  }) as [number | null, number | null]
}

/**
 * Degrees by which both arms together hang further to the right in `wanted` than in `drawn`, for a view from three
 * quarters, where they hardly stand free. A wider body or sleeve moves the two outer edges apart, and arms that
 * hang further forward or back move them the same way.
 */
export function armSwing(wanted: Mask, drawn: Mask, shoulder: number): number | null {
  const edges = ({data, width}: Mask, y: number): [number, number] | null => {
    const row = data.subarray(y * width, (y + 1) * width),
      from = row.indexOf(1)
    return from < 0 ? null : [from, row.lastIndexOf(1)]
  }
  let sum = 0,
    rows = 0
  // Forearms and hands: above them the chest makes the outline, below them the legs.
  for (let y = Math.round(gridTop + 0.33 * ROWS); y < gridTop + 0.48 * ROWS; y++) {
    const [a, b] = [edges(wanted, y), edges(drawn, y)]
    if (!a || !b || y - shoulder < 0.1 * ROWS) continue
    sum += Math.atan((a[0] + a[1] - b[0] - b[1]) / 2 / (y - shoulder))
    rows++
  }
  return rows < LEAST ? null : ((sum / rows) * 180) / Math.PI
}
