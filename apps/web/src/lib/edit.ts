// Sending edits. One-shot edits (`act`) report failures as toasts. Continuous
// edits (`live`, from slider drags) are latest-wins per control — at most one
// request in flight, only the newest waiting — and share a gesture key, which
// the daemon uses to merge the whole drag into one undo step (`coalesce`).
import {run, type RunResult} from '../api/http.ts'
import type {CommandInput, CommandName} from '../api/spec.ts'
import {toastError} from '../ui/toast.ts'
import {LatestWins} from './latest.ts'
import {Store} from './store.ts'

/** Number of edits this tab is waiting for (drives the busy hint). */
export const inflight = new Store(0)

async function tracked<T>(promise: Promise<T>): Promise<T> {
  inflight.set(n => n + 1)
  try {
    return await promise
  } finally {
    inflight.set(n => n - 1)
  }
}

export async function act<N extends CommandName>(
  session: string,
  command: N,
  input: CommandInput<N>,
): Promise<RunResult<N> | null> {
  try {
    return await tracked(run(command, input, {session}))
  } catch (error) {
    toastError(error)
    return null
  }
}

const schedulers = new Map<string, LatestWins<unknown>>()
const gestures = new Map<string, {id: string; timer: ReturnType<typeof setTimeout> | null}>()
let gestureSeq = 0

/** A gesture lasts until commit, or 800 ms without changes (keyboard nudges). */
function gestureFor(control: string): string {
  let g = gestures.get(control)
  if (!g) {
    g = {id: `ui-${Date.now().toString(36)}-${++gestureSeq}`, timer: null}
    gestures.set(control, g)
  }
  if (g.timer) clearTimeout(g.timer)
  g.timer = setTimeout(() => gestures.delete(control), 800)
  return g.id
}

function endGesture(control: string) {
  const g = gestures.get(control)
  if (g?.timer) clearTimeout(g.timer)
  gestures.delete(control)
}

/**
 * Send one step of a continuous edit. `control` identifies the control (one
 * scheduler and gesture per control and session); `final` ends the gesture.
 */
export function live<N extends CommandName>(
  session: string,
  control: string,
  command: N,
  input: CommandInput<N>,
  final = false,
): void {
  const key = `${session}|${control}`
  let scheduler = schedulers.get(key)
  if (!scheduler) schedulers.set(key, (scheduler = new LatestWins()))
  const coalesce = gestureFor(key)
  if (final) endGesture(key)
  scheduler.run(() => tracked(run(command, input, {session, coalesce}))).catch(toastError)
}
