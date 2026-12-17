// Compares one scenario's fresh results with its golden.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {decodePng, diffPixels} from './formats.ts'

/** Allowed differences when the golden comes from another GPU. On the same GPU nothing may differ. */
export const CROSS_GPU = {
  /** |Δ| for body numbers (cm, degrees, percents). */
  number: 1e-4,
  /** A pixel differs when its largest channel moves by more than this (0..255). */
  pixelThreshold: 3,
  /** Share of differing pixels allowed per render. */
  pixelShare: 0.001,
  /** Mean channel difference allowed per render (0..255 units). */
  pixelMean: 0.5,
  /** Mean channel difference allowed in any one 32 × 32 tile, so a small broken spot fails too. */
  tileMean: 4,
}

/** Paths where a and b differ; numbers within `tolerance` count as equal. At most 12 are listed. */
export function differences(a: unknown, b: unknown, tolerance = 0, path = '', out: string[] = []): string[] {
  if (out.length >= 12) return out
  const show = (value: unknown) => JSON.stringify(value)?.slice(0, 80)
  if (typeof a === 'number' && typeof b === 'number') {
    if (!(Math.abs(a - b) <= tolerance)) out.push(`${path || '.'}: ${a} → ${b}`)
  } else if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const left = a as Record<string, unknown>
    const right = b as Record<string, unknown>
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
      differences(left[key], right[key], tolerance, `${path}.${key}`, out)
  } else if (a !== b) out.push(`${path || '.'}: ${show(a)} → ${show(b)}`)
  return out
}

export interface Comparison {
  ok: boolean
  text: string
}

export function compareScenario({
  name,
  checks,
  golden,
  current,
  goldenDir,
  runDir,
  exact,
}: {
  name: string
  checks: string[]
  golden: any
  current: any
  goldenDir: string
  runDir: string
  /** The golden was captured on this GPU, so renders and numbers must be identical. */
  exact: boolean
}): Comparison[] {
  if (!golden) return [{ok: false, text: `${name}: no golden (capture first)`}]
  return checks.map(check => {
    const before = golden.checks[check]
    const after = current.checks[check]
    if (before === undefined || after === undefined)
      return {ok: false, text: `${name} ${check}: missing from the ${before === undefined ? 'golden' : 'run'}`}
    if (!check.startsWith('render:')) {
      const tolerance = !exact && (check === 'measure' || check === 'params') ? CROSS_GPU.number : 0
      const diff = differences(before, after, tolerance)
      return {ok: !diff.length, text: [`${name} ${check}`, ...diff].join('\n       ')}
    }
    if (before.sha256 === after.sha256) return {ok: true, text: `${name} ${check}: identical bytes`}
    const d = diffPixels(
      decodePng(readFileSync(join(goldenDir, before.file))),
      decodePng(readFileSync(join(runDir, after.file))),
      CROSS_GPU.pixelThreshold,
    )
    const ok =
      !exact &&
      d.sameSize &&
      d.over <= CROSS_GPU.pixelShare &&
      d.mean <= CROSS_GPU.pixelMean &&
      d.tile.mean <= CROSS_GPU.tileMean
    return {
      ok,
      text: `${name} ${check}: ${(d.over * 100).toFixed(4)}% px over ${CROSS_GPU.pixelThreshold}/255, mean ${d.mean.toFixed(4)}, max ${d.max}, worst tile at ${d.tile.x},${d.tile.y} mean ${d.tile.mean.toFixed(2)}${exact ? ' (must be identical on the same GPU)' : ''}`,
    }
  })
}
