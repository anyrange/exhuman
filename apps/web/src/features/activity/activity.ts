// The activity log: every command any client runs, as reported by the daemon's
// `command` events, newest first (kept for this browser tab only).
import {onEvent} from '../../api/events.ts'
import {Store} from '../../lib/store.ts'
import {fold, type ActivityEvent, type ActivityItem} from './fold.ts'

export type {ActivityItem, CommandEvent} from './fold.ts'

let seq = 0
export const activity = new Store<ActivityItem[]>([])

onEvent(event => {
  if (
    event.type === 'command' ||
    event.type === 'session.crashed' ||
    event.type === 'session.opened' ||
    event.type === 'session.closed'
  ) {
    activity.set(list => fold(list, event as ActivityEvent, ++seq))
  }
})

/** The most recent change made by someone other than this UI, for presence hints. */
export const lastAgentChange = new Store<{
  session: string
  command: string
  client: string
  changed: string[]
  at: number
} | null>(null)

onEvent(event => {
  if (event.type === 'state.changed' && event.session && event.client && event.client !== 'web') {
    lastAgentChange.set({
      session: event.session,
      command: event.command,
      client: event.client,
      changed: event.changed ?? [],
      at: Date.now(),
    })
  }
})
