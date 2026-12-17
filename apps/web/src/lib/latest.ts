// Latest-wins scheduling for anything that can be requested faster than it
// completes (viewport frames, slider edits): at most one task runs; while it
// runs, only the newest request waits, and every request it replaced resolves
// as superseded. Stale work never queues up, and the last request always runs.

export type Outcome<T> = {status: 'done'; value: T} | {status: 'superseded'}

interface Pending<T> {
  task: () => Promise<T>
  resolve: (outcome: Outcome<T>) => void
  reject: (error: unknown) => void
}

export class LatestWins<T> {
  private running = false
  private pending: Pending<T> | null = null
  private idleWaiters: (() => void)[] = []

  get busy(): boolean {
    return this.running
  }

  run(task: () => Promise<T>): Promise<Outcome<T>> {
    return new Promise((resolve, reject) => {
      const next = {task, resolve, reject}
      if (!this.running) {
        this.start(next)
        return
      }
      this.pending?.resolve({status: 'superseded'})
      this.pending = next
    })
  }

  /** Drop the waiting request, if any (it resolves as superseded). */
  cancelPending() {
    this.pending?.resolve({status: 'superseded'})
    this.pending = null
  }

  /** Resolves once nothing is running or waiting. */
  idle(): Promise<void> {
    if (!this.running) return Promise.resolve()
    return new Promise(resolve => this.idleWaiters.push(resolve))
  }

  private start(item: Pending<T>) {
    this.running = true
    let promise: Promise<T>
    try {
      promise = item.task()
    } catch (error) {
      promise = Promise.reject(error)
    }
    void promise
      .then(
        value => ({ok: true as const, value}),
        error => ({ok: false as const, error}),
      )
      .then(result => {
        // Hand over (or go idle) before settling, so callers see a consistent `busy`.
        const next = this.pending
        this.pending = null
        if (next) this.start(next)
        else {
          this.running = false
          const waiters = this.idleWaiters
          this.idleWaiters = []
          waiters.forEach(w => w())
        }
        if (result.ok) item.resolve({status: 'done', value: result.value})
        else item.reject(result.error)
      })
  }
}
