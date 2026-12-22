import {surfaceControls} from '../survey/surface.ts'

// Only migrate untouched values in previews saved before local sculpting.
// Preserve the user's own changes at every other station.
const previous: Record<number, readonly number[]> = {
  350: [-17, 3],
  375: [-17, 4],
  395: [-8, 3],
  420: [-1, 5],
  451: [3, 0],
  462: [2, -2],
  480: [8, -5],
  500: [0, -10],
  518: [-1, -6],
  541: [-4, -13],
  560: [-2, -9],
  580: [0, -5],
  613: [0, 3],
  642: [-5, 1],
  673: [-1.5, 0],
  700: [0, 4],
  745: [-11, 8],
  792: [-9, 9],
}
const firstFit: Record<number, readonly number[]> = {
  350: [-16, 4],
  375: [-16, 5],
  395: [-9, 8],
  420: [0, 7],
  451: [4, 0],
  462: [3, -2],
  480: [6, -4],
  500: [1, -6],
  518: [0, -6],
  541: [-3, -9],
  560: [-2, -7],
  580: [0, -5],
  613: [1, 2],
  642: [-4.5, 1],
  673: [-1, 3],
  700: [0, 7],
  745: [-10, 9],
  792: [-9, 9],
}
const firstSurface: Record<string, number> = {
  bustLift: 14,
  bustSpan: 14,
  bustDepth: 3,
  bustFill: 1,
  bustSize: -6,
  seatLift: 13,
  seatDepth: 2,
  belly: -8,
  shoulderSlope: 9,
  softness: 79,
}

/** Station rows `[y, front, back]` in millimetres and the torso surface settings (`detail.sections`). */
interface Sections {
  rows: number[][]
  surface: Record<string, number>
}

/** Saved sections over the current defaults, migrating untouched values of older previews. */
export function mergeSections<T extends Sections>(defaults: T, saved: Partial<Sections> | null | undefined): T {
  const shape = structuredClone(defaults)
  const migrate = !saved?.surface || !Object.hasOwn(saved.surface, 'chestBlend')
  const previousBack = saved?.surface?.scapula == null
  const oldRows = saved?.surface ? firstFit : previous
  if (Array.isArray(saved?.rows)) {
    // Match by station so inserting another station never shifts saved edits.
    const rows = new Map(saved.rows.filter(Array.isArray).map(r => [r[0], r] as const))
    for (const r of shape.rows) {
      const row = rows.get(r[0])
      if (!row) continue
      for (const j of [1, 2]) {
        if (previousBack && j === 1 && (r[0] === 0 || r[0] === 180) && row[j] === -3) continue
        if (migrate && oldRows[r[0]]?.[j - 1] === row[j]) continue
        if (Number.isFinite(row[j]) && Math.abs(row[j]) <= 30) r[j] = row[j]
      }
    }
  }
  for (const [id, , min, max] of surfaceControls) {
    const v = saved?.surface?.[id] ?? Number.NaN
    if (previousBack && id === 'backArc' && v === 8) continue
    if (migrate && firstSurface[id] === v) continue
    if (Number.isFinite(v) && v >= min && v <= max) shape.surface[id] = v
  }
  return shape
}
