/**
 * Runs `work` so that Ctrl-C first stops it and lets it clean up. The process then ends by that signal, as
 * it would have without this. A second Ctrl-C ends it at once.
 */
export async function untilSignal<A>(work: (signal: AbortSignal) => Promise<A>): Promise<A> {
  const stopped = new AbortController()
  let received: NodeJS.Signals | undefined
  const stop = (signal: NodeJS.Signals) => {
    received = signal
    stopped.abort()
  }
  const signals = ['SIGINT', 'SIGTERM'] as const
  for (const signal of signals) process.once(signal, stop)
  try {
    return await work(stopped.signal)
  } finally {
    for (const signal of signals) process.off(signal, stop)
    if (received !== undefined) process.kill(process.pid, received)
  }
}
