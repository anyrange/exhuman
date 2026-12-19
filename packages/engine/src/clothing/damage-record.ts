import {damageHold, damageRegions} from './definitions.ts'
import type {
  DamageBake,
  DamageBakeInput,
  DamageMark,
  DamageMarkInput,
  DamagePattern,
  WardrobeVersionItem,
} from '../types/B20.ts'

export const MAX_DAMAGE_MARKS = 128

// A wardrobe is editable in memory. Choose the minimum file version at
// each write, including after an undo or when exporting just one garment.
export function wardrobeVersion(items: readonly WardrobeVersionItem[]): 1 | 2 {
  for (const item of items) {
    if (item.damageBake !== undefined || item.damageProfile === 'staged') return 2
    for (const {damage, material} of Object.values(item.regions ?? {})) {
      if (material?.knitVersion === 2 || (damage?.hold !== undefined && damage.hold !== damageHold.default)) return 2
    }
  }
  return 1
}

const chartRegions: string[] = damageRegions({type: 'stocking'} as Parameters<typeof damageRegions>[0]).filter(
  (key: string) => key !== 'whole',
)
function vector(v: unknown): number[] {
  if (!Array.isArray(v) || v.length !== 3) throw Error('Invalid damage anchor.')
  for (let i = 0; i < 3; i++) if (!Number.isFinite(v[i]) || Math.abs(v[i]) > 10) throw Error('Invalid damage anchor.')
  return v.slice()
}
const dimension = (n: number): boolean => Number.isFinite(n) && n > 0 && n <= 1

// Reconstruct just the authored rest-space fields. In particular, a hit's
// mesh index and any deformed points have no meaning after a refit.
function readMark(mark: DamageMarkInput | null | undefined, ids: Set<number>): DamageMark {
  const {id, kind, side, region, width, length, progress, seed} = (mark ?? {}) as DamageMarkInput
  if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) throw Error('Invalid or duplicate damage mark ID.')
  ids.add(id)
  if (
    !['run', 'opening'].includes(kind) ||
    !['l', 'r'].includes(side) ||
    !chartRegions.includes(region) ||
    !dimension(width) ||
    !dimension(length) ||
    !Number.isFinite(progress) ||
    progress < 0 ||
    progress > 1 ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff
  )
    throw Error('Invalid damage mark.')
  const point = vector(mark!.point),
    normal = vector(mark!.normal),
    tangent = vector(mark!.tangent)
  // Permit float32 roundoff while rejecting degenerate projection frames.
  const dot = normal[0] * tangent[0] + normal[1] * tangent[1] + normal[2] * tangent[2]
  if (Math.abs(Math.hypot(...normal) - 1) > 0.01 || Math.abs(Math.hypot(...tangent) - 1) > 0.01 || Math.abs(dot) > 0.01)
    throw Error('Invalid damage anchor orientation.')
  const out: DamageMark = {id, kind, side, region, point, normal, tangent, width, length, progress, seed}
  if (mark!.pattern !== undefined) {
    const {hole, run, stretch, dx, dy} = (mark!.pattern ?? {}) as DamagePattern
    if (
      !Number.isInteger(hole) ||
      hole < 0 ||
      hole > 6 ||
      !Number.isInteger(run) ||
      run < 0 ||
      run > 5 ||
      !Number.isFinite(stretch) ||
      stretch < 1 ||
      stretch > 3 ||
      !Number.isFinite(dx) ||
      Math.abs(dx) > 0.2 ||
      !Number.isFinite(dy) ||
      Math.abs(dy) > 0.3
    )
      throw Error('Invalid damage pattern.')
    out.pattern = {hole, run, stretch, dx, dy}
  }
  return out
}

export function normalizeDamageBake(value?: DamageBakeInput): DamageBake | undefined {
  if (value === undefined) return
  if (value?.version !== 1 || value.chart !== 1 || ![1, 2].includes(value.generator!))
    throw Error('Unsupported damage bake version.')
  if (!Array.isArray(value.marks) || !value.marks.length || value.marks.length > MAX_DAMAGE_MARKS)
    throw Error('A damage bake needs 1 to ' + MAX_DAMAGE_MARKS + ' marks.')
  const ids = new Set<number>()
  const marks = Array.from(value.marks as DamageMarkInput[], m => readMark(m, ids)).sort((a, b) => a.id - b.id)
  const generator: 1 | 2 = marks.some(m => m.pattern) ? 2 : 1
  if (value.generator !== generator) throw Error('Inconsistent damage generator.')
  return {version: 1, chart: 1, generator, marks}
}
