// A machine-wide lock for work that needs the one GPU on this machine: the golden
// gate and the end-to-end suites. Parallel worktrees each run their own daemon,
// but their renders and timings are only trustworthy one at a time.
import {mkdirSync, openSync, readFileSync, rmSync, writeSync, closeSync} from 'node:fs'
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
    return JSON.parse(readFileSync(path, 'utf8')) as Holder
  } catch {
    return undefined
  }
}

/** Take the lock, waiting for another holder; returns a release function. A lock left by a dead process is taken over. */
export async function acquireGpuLock(
  purpose: string,
  {timeoutMs = 60 * 60 * 1000, name = 'gpu', log = (line: string) => console.error(line)} = {},
): Promise<() => void> {
  const path = lockPath(name)
  mkdirSync(join(path, '..'), {recursive: true})
  const start = Date.now()
  let announced = false
  for (;;) {
    try {
      const fd = openSync(path, 'wx', 0o600)
      const holder: Holder = {
        pid: process.pid,
        host: hostname(),
        cwd: process.cwd(),
        purpose,
        since: new Date().toISOString(),
      }
      writeSync(fd, JSON.stringify(holder))
      closeSync(fd)
      const release = () => {
        if (readHolder(path)?.pid === process.pid) rmSync(path, {force: true})
      }
      process.once('exit', release)
      return release
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const holder = readHolder(path)
    if (holder && holder.host === hostname() && !alive(holder.pid)) {
      log(`gpu lock: removing a stale lock left by pid ${holder.pid} (${holder.purpose})`)
      rmSync(path, {force: true})
      continue
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error(
        `Timed out waiting for ${path}, held by pid ${holder?.pid} (${holder?.purpose}) in ${holder?.cwd}`,
      )
    }
    if (!announced) {
      log(`gpu lock: waiting for pid ${holder?.pid} (${holder?.purpose}, since ${holder?.since}) in ${holder?.cwd}`)
      announced = true
    }
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
}
