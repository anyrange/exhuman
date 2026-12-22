// Page setup for headless sessions: the export consent, the page layout, the seed of the preview
// effects, and `guardErrors`, which turns the errors the engine reports into failures.

// The user accepts the publisher terms with `exh setup --accept-terms`; exhuman
// returns the notice with every covered export instead of opening a dialog.
const exportConsentKey = 'humanoit.export.character.2026-12-10'

/** Small seeded generator (mulberry32) for the preview effects that draw random numbers. */
export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The page reports failures here instead of throwing. */
export interface Reporter {
  error(error: unknown): void
  notify(label: string, error?: boolean): void
}

export interface Guard {
  /** Runs one operation, waits until the engine is idle, and fails with the first error it reported. */
  run<T>(fn: () => T | Promise<T>): Promise<T>
  /** What the last operation told the user, without the errors. */
  readonly notices: readonly string[]
}

/** Collects what `reporter` hears during an operation, so a command can fail with the real message. */
export function guardErrors(reporter: Reporter, idle: () => Promise<void>): Guard {
  let current: {errors: unknown[]; notices: string[]} | undefined
  let notices: readonly string[] = []
  const {error, notify} = reporter
  reporter.error = e => {
    if (current) current.errors.push(e)
    else error.call(reporter, e)
  }
  reporter.notify = (label, isError = false) => {
    if (current && !isError) current.notices.push(String(label))
    notify.call(reporter, label, isError)
  }
  return {
    async run(fn) {
      if (current) return fn()
      const seen = (current = {errors: [] as unknown[], notices: [] as string[]})
      try {
        const result = await fn()
        await idle()
        const failure = seen.errors.find(Boolean) as {message?: unknown} | undefined
        if (failure) throw failure instanceof Error ? failure : Error(String(failure.message || failure))
        return result
      } finally {
        current = undefined
        notices = seen.notices
      }
    },
    get notices() {
      return notices
    },
  }
}

/** Page setup that every render depends on: the viewport fills the page, so its size sets the aspect. */
export function preparePage(): void {
  try {
    sessionStorage.setItem(exportConsentKey, 'accepted')
  } catch {}
  const style = document.createElement('style')
  style.textContent =
    '.canvas-host{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483000}'
  document.head.append(style)
}
