// Each worker has its own module instance. A nested worker can inherit the
// verified tables from its parent before loading any character modules.
import type {EpicTables} from '../types/engine.ts'

export let inheritedTables: EpicTables | undefined
export function inheritTables(tables: EpicTables | null | undefined): void {
  if (!tables) throw Error('Missing character tables from the preview worker.')
  inheritedTables = tables
}
