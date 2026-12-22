// exhd: the warm exhuman daemon. Started on demand by the CLI (or `exh daemon.start`).
import {randomBytes} from 'node:crypto'
import {appendFileSync, mkdirSync} from 'node:fs'
import {rename, rm, writeFile} from 'node:fs/promises'
import {API_VERSION, type EngineInfo} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schedule from 'effect/Schedule'
import {healthy, readDaemonFile, type DaemonInfo} from '../client.ts'
import {paths, preferredPorts} from '../paths.ts'
import * as Activity from '../services/Activity.ts'
import * as Sessions from '../services/Sessions.ts'
import * as Shutdown from '../services/Shutdown.ts'
import {settings} from '../settings.ts'
import {layer} from './layer.ts'
import {serve} from './server.ts'

const home = paths()
mkdirSync(home.home, {recursive: true, mode: 0o700})

function log(line: string) {
  try {
    appendFileSync(home.daemonLog, `${new Date().toISOString()} ${line}\n`)
  } catch {
    // A full disk must not stop the daemon.
  }
}

let writes = 0
/** Write daemon.json, which is how clients find this daemon. Readers never see half of it. */
async function record(info: DaemonInfo) {
  const temp = `${home.daemonFile}.${process.pid}.${++writes}.tmp`
  try {
    await writeFile(temp, JSON.stringify(info, null, 2), {mode: 0o600})
    await rename(temp, home.daemonFile)
  } catch (error) {
    await rm(temp, {force: true}).catch(() => {})
    throw error
  }
}

const removeRecord = Effect.promise(async () => {
  const current = await readDaemonFile()
  if (current?.pid === process.pid) await rm(home.daemonFile, {force: true})
})

/** Park sessions nobody used for a while (they resume on next use), and stop a daemon with nothing left to do. */
const tidy = Effect.fnUntraced(function* () {
  const activity = yield* Activity.Activity
  const sessions = yield* Sessions.Sessions
  const shutdown = yield* Shutdown.Shutdown
  const {sessionIdleSeconds, idleShutdownSeconds} = settings()
  for (const session of sessionIdleSeconds > 0 ? sessions.live() : []) {
    // A page that is still starting is not idle: parking it would close it under session.open.
    if (session.info().busy || session.status() === 'starting') continue
    if (Date.now() - session.lastUsed() <= sessionIdleSeconds * 1000) continue
    log(`[${session.name}] parking after ${sessionIdleSeconds}s idle`)
    yield* sessions
      .park(session.name)
      .pipe(Effect.catch(error => Effect.sync(() => log(`[${session.name}] parking failed: ${error.message}`))))
  }
  const unused = sessions.live().length === 0 && activity.viewers() === 0
  if (idleShutdownSeconds > 0 && unused && activity.idleMs() > idleShutdownSeconds * 1000)
    yield* shutdown.request(`idle for ${idleShutdownSeconds}s`)
})

const daemon = Effect.gen(function* () {
  const existing = yield* Effect.promise(() => readDaemonFile())
  if (existing && existing.pid !== process.pid && (yield* Effect.promise(() => healthy(existing)))) {
    log(`another daemon (pid ${existing.pid}) is already running on port ${existing.port}; exiting`)
    return
  }
  // Runs last, so that a daemon that is found through its record is one that answers.
  yield* Effect.addFinalizer(() => removeRecord)

  let info: DaemonInfo | null = null
  const onStart = (engine: EngineInfo) => {
    if (info === null) return
    info = {...info, enginePort: Number(new URL(engine.url).port)}
    record(info).catch((error: unknown) => log(`could not record the engine port: ${String(error)}`))
  }
  const services = yield* Layer.build(layer(log, {onStart}))
  const token = randomBytes(24).toString('hex')
  yield* Effect.gen(function* () {
    const port = yield* serve({token, port: preferredPorts().daemon})
    const url = `http://127.0.0.1:${port}`
    const started: DaemonInfo = {
      pid: process.pid,
      port,
      token,
      url,
      api: API_VERSION,
      startedAt: new Date().toISOString(),
      home: home.home,
    }
    info = started
    yield* Effect.promise(() => record(started))
    log(`daemon listening on ${url} (pid ${process.pid})`)

    // Look often enough that a short EXH_SESSION_IDLE (as in the tests) is kept to.
    const every = Math.min(15_000, Math.max(1_000, (settings().sessionIdleSeconds || 30) * 500))
    yield* Effect.repeat(tidy(), Schedule.spaced(`${every} millis`)).pipe(Effect.forkScoped)

    const shutdown = yield* Shutdown.Shutdown
    for (const signal of ['SIGTERM', 'SIGINT'] as const)
      process.on(signal, () => Effect.runFork(shutdown.request(signal)))
    const reason = yield* shutdown.requested
    log(`shutting down: ${reason}`)
  }).pipe(Effect.provideContext(services))
}).pipe(Effect.scoped)

process.on('uncaughtException', error => log(`uncaught: ${error.stack || error.message}`))
process.on('unhandledRejection', error =>
  log(`unhandled rejection: ${error instanceof Error ? error.stack || error.message : String(error)}`),
)

Effect.runPromise(daemon).then(
  () => {
    log('stopped')
    process.exit(0)
  },
  (error: unknown) => {
    log(`daemon failed: ${error instanceof Error ? error.stack || error.message : String(error)}`)
    process.exit(1)
  },
)
