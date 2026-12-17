// A machine-wide lock for work that needs the one GPU on this machine: the golden
// gate, the end-to-end suites and the benchmarks. Parallel worktrees each run their
// own daemon, but their renders and timings are only trustworthy one at a time.
import {closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync} from 'node:fs'
import {homedir, hostname} from 'node:os'
import {join} from 'node:path'

export const lockPath = (name = 'gpu') =>
  join(process.env.EXH_LOCK_DIR || join(homedir(), '.exhuman', 'locks'), `${name}.lock`)

interface Holder {
  pid: number
  host: string
  cwd: string
  purpose: string
  since: string
}

/** A lock file is written right after it is created; one still unreadable after this long was abandoned. */
const UNREADABLE_MS = 10_000

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const readHolder = (path: string): Holder | undefined => {
  try {
    const holder = JSON.parse(readFileSync(path, 'utf8')) as Partial<Holder> | null
    return Number.isInteger(holder?.pid) && holder?.host ? (holder as Holder) : undefined
  } catch {
    return undefined
  }
}

const ageMs = (path: string) => {
  try {
    return Date.now() - statSync(path).mtimeMs
  } catch {
    return 0
  }
}

/** Why the lock at `path` can be taken over, or undefined while its holder may still be working. */
function staleReason(path: string): string | undefined {
  const holder = readHolder(path)
  if (!holder) return ageMs(path) > UNREADABLE_MS ? 'an unreadable lock' : undefined
  if (holder.host === hostname() && !alive(holder.pid)) return `a lock left by pid ${holder.pid} (${holder.purpose})`
  return undefined
}

/** Create `path` with `text`, or return false when it exists. */
function create(path: string, text: string): boolean {
  let fd: number
  try {
    fd = openSync(path, 'wx', 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
  writeSync(fd, text)
  closeSync(fd)
  return true
}

/**
 * Remove a stale lock. Two waiters can both see the same stale lock, and the slower one must
 * not delete the lock the faster one has just taken: only the holder of `<path>.break` removes
 * locks, and it looks at the lock again first.
 */
function breakStale(path: string, log: (line: string) => void) {
  const breaker = `${path}.break`
  if (!create(breaker, String(process.pid))) {
    // Breaking takes microseconds; an older breaker belongs to a process that died doing it.
    if (ageMs(breaker) > UNREADABLE_MS) rmSync(breaker, {force: true})
    return
  }
  try {
    const reason = staleReason(path)
    if (!reason) return
    log(`gpu lock: removing ${reason}`)
    rmSync(path, {force: true})
  } finally {
    rmSync(breaker, {force: true})
  }
}

/** Take the lock, waiting for another holder; returns a release function. A stale lock is taken over. */
export async function acquireGpuLock(
  purpose: string,
  {
    timeoutMs = 60 * 60 * 1000,
    pollMs = 2000,
    name = 'gpu',
    log = (line: string) => console.error(line),
  }: {timeoutMs?: number; pollMs?: number; name?: string; log?: (line: string) => void} = {},
): Promise<() => void> {
  const path = lockPath(name)
  mkdirSync(join(path, '..'), {recursive: true})
  const start = Date.now()
  let announced = false
  for (;;) {
    const holder: Holder = {
      pid: process.pid,
      host: hostname(),
      cwd: process.cwd(),
      purpose,
      since: new Date().toISOString(),
    }
    if (create(path, JSON.stringify(holder))) {
      const release = () => {
        if (readHolder(path)?.pid === process.pid) rmSync(path, {force: true})
      }
      process.once('exit', release)
      return release
    }
    if (staleReason(path)) {
      breakStale(path, log)
      if (staleReason(path) === undefined) continue
    }
    const other = readHolder(path)
    const who = other
      ? `pid ${other.pid} (${other.purpose}, since ${other.since}) in ${other.cwd}`
      : 'an unknown holder'
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${path}, held by ${who}`)
    if (!announced) {
      log(`gpu lock: waiting for ${who}`)
      announced = true
    }
    await new Promise(resolve => setTimeout(resolve, pollMs))
  }
}
