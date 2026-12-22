// A test belongs to the editor session. It can outlive a layer rebuild, but it
// never enters the wardrobe, history, worker inputs or exported materials.
import type {DamageBake, DamageBakeOwner, DamageMark, DamageTest} from '../types/damage.ts'

const intact: readonly DamageMark[] = Object.freeze([])
export const committedMarks = (item?: DamageBakeOwner | null): readonly DamageMark[] =>
  item?.damageBake?.marks ?? intact

export function createDamageTest(): DamageTest {
  let baseline: readonly DamageMark[] | undefined,
    changes: readonly DamageMark[] | undefined,
    revision = 0
  function reset() {
    baseline = changes = undefined
    revision++
  }
  function compatible(item?: DamageBakeOwner | null) {
    return (
      !changes || baseline === committedMarks(item) || JSON.stringify(baseline) === JSON.stringify(committedMarks(item))
    )
  }
  return {
    get revision() {
      return revision
    },
    get dirty() {
      return !!changes
    },
    get marks() {
      return changes
    },
    compatible,
    reset,
    apply(item: DamageBakeOwner | null | undefined, marks: readonly DamageMark[]) {
      if (!compatible(item)) return false
      baseline ??= committedMarks(item)
      if (JSON.stringify(baseline) === JSON.stringify(marks)) reset()
      else {
        changes = marks
        revision++
      }
      return true
    },
  }
}

// Mark arrays are replaced atomically. Project and wardrobe writers validate
// the same record, including files imported before this feature existed.
export function damageRecord(marks?: readonly DamageMark[]): DamageBake | undefined {
  if (marks?.length)
    return {
      version: 1,
      chart: 1,
      generator: marks.some(m => m.pattern) ? 2 : 1,
      marks: structuredClone(marks) as DamageMark[],
    }
}
