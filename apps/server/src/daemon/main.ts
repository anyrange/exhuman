// exhd: the warm exhuman daemon. Started on demand by the CLI (or `exh daemon.start`).
import {randomBytes} from 'node:crypto'
import {appendFileSync, mkdirSync} from 'node:fs'
import {rename, rm, writeFile} from 'node:fs/promises'
import {paths, preferredPorts} from '../paths.ts'
import {readDaemonFile, healthy, type DaemonInfo} from '../client.ts'
import {Manager} from './manager.ts'
import {API_VERSION, startServer} from './server.ts'

const p = paths()
mkdirSync(p.home, {recursive: true, mode: 0o700})

function log(line: string) {
  const text = `${new Date().toISOString()} ${line}\n`
  try {
    appendFileSync(p.daemonLog, text)
  } catch {}
}

const seconds = (name: string, fallback: number) => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

async function main() {
  const existing = await readDaemonFile()
  if (existing && existing.pid !== process.pid && (await healthy(existing))) {
    log(`another daemon (pid ${existing.pid}) is already running on port ${existing.port}; exiting`)
    return
  }
  const manager = new Manager(log)
  manager.sessionIdleSeconds = seconds('EXH_SESSION_IDLE', 30 * 60)
  manager.idleShutdownSeconds = seconds('EXH_DAEMON_IDLE', 20 * 60)
  const token = randomBytes(24).toString('hex')
  const preferred = preferredPorts().daemon
  let server
  try {
    server = await startServer(manager, token, preferred)
  } catch (error) {
    log(`port ${preferred} unavailable (${(error as Error).message}); using a random port`)
    server = await startServer(manager, token, 0)
  }
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : preferred
  const info: DaemonInfo = {
    pid: process.pid,
    port,
    token,
    url: `http://127.0.0.1:${port}`,
    api: API_VERSION,
    startedAt: new Date().toISOString(),
    home: p.home,
  }
  let recordSeq = 0
  const record = async () => {
    const tmp = `${p.daemonFile}.${process.pid}.${++recordSeq}.tmp`
    try {
      await writeFile(tmp, JSON.stringify(info, null, 2), {mode: 0o600})
      await rename(tmp, p.daemonFile)
    } catch (error) {
      await rm(tmp, {force: true}).catch(() => {})
      throw error
    }
  }
  await record()
  log(`daemon listening on ${info.url} (pid ${process.pid})`)
  manager.engine.onReady = engine => {
    info.enginePort = Number(new URL(engine.url).port)
    record().catch(error => log(`could not record the engine port: ${(error as Error).message}`))
  }

  let stopping = false
  manager.shutdown = async (reason: string) => {
    if (stopping) return
    stopping = true
    log(`shutting down: ${reason}`)
    for (const session of manager.sessions.values()) {
      await session.persist().catch(() => {})
      await session.close().catch(() => {})
    }
    await manager.engine.stop()
    server.close()
    const current = await readDaemonFile()
    if (current?.pid === process.pid) await rm(p.daemonFile, {force: true})
    log('stopped')
    process.exit(0)
  }

  // Park idle sessions (their state stays on disk and resumes on next use), then stop when idle.
  setInterval(
    async () => {
      const now = Date.now()
      // Parking removes sessions from the map: iterate over a copy.
      // oxlint-disable-next-line unicorn/no-useless-spread
      for (const session of [...manager.sessions.values()]) {
        // A page that is still starting is not idle: parking it would close it under session.open.
        if (session.busy || session.status === 'starting' || !manager.sessionIdleSeconds) continue
        if (now - session.lastUsed > manager.sessionIdleSeconds * 1000) {
          log(`[${session.name}] parking after ${manager.sessionIdleSeconds}s idle`)
          await manager
            .park(session.name)
            .catch((error: unknown) => log(`[${session.name}] parking failed: ${String(error)}`))
        }
      }
      if (
        manager.idleShutdownSeconds &&
        !manager.sessions.size &&
        !manager.viewers &&
        now - manager.lastActivity > manager.idleShutdownSeconds * 1000
      ) {
        await manager.shutdown(`idle for ${manager.idleShutdownSeconds}s`)
      }
      // Look often enough that a short EXH_SESSION_IDLE (as in the tests) is kept to.
    },
    Math.min(15_000, Math.max(1_000, (manager.sessionIdleSeconds || 30) * 500)),
  ).unref()

  process.on('SIGTERM', () => manager.shutdown('SIGTERM'))
  process.on('SIGINT', () => manager.shutdown('SIGINT'))
  process.on('uncaughtException', error => log(`uncaught: ${error.stack || error.message}`))
  process.on('unhandledRejection', error => log(`unhandled rejection: ${(error as Error)?.stack || error}`))
}

main().catch(error => {
  log(`daemon failed to start: ${error.stack || error.message}`)
  process.exit(1)
})
