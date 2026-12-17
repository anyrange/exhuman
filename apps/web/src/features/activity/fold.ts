// Pure list logic for the activity feed, kept apart so it can be unit tested.
import type {DaemonEvent} from '../../api/types.ts'

export type CommandEvent = Extract<DaemonEvent, {type: 'command'}>
export type ActivityEvent =
  | CommandEvent
  | Extract<DaemonEvent, {type: 'session.crashed' | 'session.opened' | 'session.closed'}>
export type ActivityItem = ActivityEvent & {id: number; steps?: number}

export const LIMIT = 400

/** A slider drag arrives as many commands with one gesture key: show it as one row. */
function mergeable(top: CommandEvent, next: CommandEvent) {
  return (
    !!next.coalesce &&
    next.coalesce === top.coalesce &&
    next.session === top.session &&
    next.client === top.client &&
    next.command === top.command &&
    top.ok &&
    next.ok
  )
}

function merge(top: CommandEvent & {id: number; steps?: number}, next: CommandEvent): ActivityItem {
  // Keep where the gesture started from and where it ended.
  const from = new Map((top.diff ?? []).map(d => [d.path, d.from]))
  const diff = (next.diff ?? []).map(d => (from.has(d.path) ? {...d, from: from.get(d.path)} : d))
  for (const d of top.diff ?? []) if (!diff.some(x => x.path === d.path)) diff.push(d)
  const changed = [...new Set([...(top.changed ?? []), ...(next.changed ?? [])])]
  return {...next, id: top.id, steps: (top.steps ?? 1) + 1, diff, changed, ms: top.ms + next.ms}
}

/** Add an event to the newest-first list, folding the steps of one gesture together. */
export function fold(list: ActivityItem[], event: ActivityEvent, id: number): ActivityItem[] {
  if (event.type === 'command' && !event.readOnly) {
    // Reads (the panels refetching) land between the steps of a drag; look past them.
    const at = list.slice(0, 12).findIndex(i => !(i.type === 'command' && i.readOnly))
    const top = list[at]
    if (top?.type === 'command' && mergeable(top, event)) return [merge(top, event), ...list.filter((_, i) => i !== at)]
  }
  return [{...event, id}, ...list].slice(0, LIMIT)
}
