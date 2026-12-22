// Hosts the engine for headless sessions: one loopback server with the built engine page and the
// installed character files, and one shared Chrome process. Each session gets its own browser
// context and page.
import {EngineFailure, type CommandError, type EngineInfo, type GpuMode} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Scope from 'effect/Scope'
import * as Semaphore from 'effect/Semaphore'
import type {Browser, BrowserContext} from 'playwright-core'
import {launchChrome, readRenderer} from '../daemon/chrome.ts'
import {engineBundle} from '../daemon/engine-bundle.ts'
import {serveEngine} from '../daemon/engine-server.ts'
import {applyAssetEnvironment} from '../paths.ts'
import * as DaemonLog from './DaemonLog.ts'
import * as EngineTransport from './EngineTransport.ts'

export interface GpuInfo {
  readonly renderer: string
  readonly vendor: string
  readonly gpuMode: GpuMode
}

export class EngineHost extends Context.Service<
  EngineHost,
  {
    /** The running engine, or null before the first session needed it. */
    readonly info: () => EngineInfo | null
    /** Start the page server and Chrome, or give the running ones. Chrome is started again after it died. */
    readonly start: Effect.Effect<EngineInfo, CommandError>
    /** The WebSocket server the engine pages connect to. */
    readonly transport: Effect.Effect<EngineTransport.EngineTransport['Service'], CommandError>
    readonly newContext: Effect.Effect<BrowserContext, CommandError>
    /** The WebGL renderer of the shared browser. Starts it when needed. */
    readonly gpu: Effect.Effect<GpuInfo, CommandError>
  }
>()('exh/EngineHost') {}

const firstLine = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? ''

/** A start-up step that failed, with the fix when the failure names one. */
const failed = (what: string) => (error: unknown) =>
  new EngineFailure({
    stage: 'start',
    reason: `${what}: ${firstLine(error)}`.slice(0, 2000),
    hint:
      error instanceof Error && 'hint' in error && typeof error.hint === 'string'
        ? error.hint
        : 'Run `exh doctor`; details are in `exh daemon.logs`.',
  })

export interface Options {
  /** Called with the address each time the engine finishes starting. */
  readonly onStart?: ((info: EngineInfo) => void) | undefined
}

const make = ({onStart}: Options) =>
  Effect.gen(function* () {
    const log = yield* DaemonLog.DaemonLog
    const scope = yield* Effect.scope
    const starting = yield* Semaphore.make(1)
    let server: {readonly url: string; readonly ms: number} | null = null
    let browser: Browser | null = null
    let info: EngineInfo | null = null
    let gpuInfo: GpuInfo | null = null
    let sockets: EngineTransport.EngineTransport['Service'] | null = null

    const attempt = <A>(what: string, run: () => Promise<A>) =>
      Effect.tryPromise({try: run, catch: error => error}).pipe(
        Effect.tapError(error =>
          Effect.sync(() => log.line(`${what}: ${error instanceof Error ? (error.stack ?? '') : String(error)}`)),
        ),
        Effect.mapError(failed(what)),
      )

    const startServer = Effect.gen(function* () {
      if (server !== null) return server
      applyAssetEnvironment()
      const t0 = Date.now()
      const running = yield* Effect.acquireRelease(
        attempt('The engine page could not be served', async () => serveEngine(await engineBundle(log.line), log.line)),
        served => Effect.promise(() => served.close().catch(() => {})),
      ).pipe(Scope.provide(scope))
      server = {url: running.url, ms: Date.now() - t0}
      return server
    })

    const boot = Effect.gen(function* () {
      const {url, ms: serverMs} = yield* startServer
      const t0 = Date.now()
      const launched = yield* Effect.acquireRelease(
        attempt('Chrome did not start', () => launchChrome(log.line)),
        chrome => Effect.promise(() => chrome.browser.close().catch(() => {})),
      ).pipe(Scope.provide(scope))
      browser = launched.browser
      launched.browser.on('disconnected', () => {
        log.line('chrome disconnected')
        if (browser === launched.browser) browser = null
      })
      const started: EngineInfo = {
        url,
        gpuMode: launched.gpuMode,
        serverMs,
        browserMs: Date.now() - t0,
        chromeVersion: launched.browser.version(),
      }
      info = started
      log.line(
        `engine ready: page server ${serverMs} ms, chrome ${started.browserMs} ms (${started.gpuMode}) at ${url}`,
      )
      onStart?.(started)
      return started
    })

    // Whoever asks first starts it, and may give up while others still wait: not interruptible.
    const start = Effect.uninterruptible(
      starting.withPermit(Effect.suspend(() => (browser !== null && info !== null ? Effect.succeed(info) : boot))),
    )

    const transport = Effect.gen(function* () {
      const {url} = yield* start
      return yield* starting.withPermit(
        Effect.gen(function* () {
          if (sockets === null) {
            const built = yield* Layer.build(EngineTransport.layer({log: log.line})).pipe(
              Scope.provide(scope),
              Effect.mapError(failed('The engine transport did not start')),
            )
            sockets = Context.get(built, EngineTransport.EngineTransport)
          }
          sockets.allowOrigin(new URL(url).origin)
          return sockets
        }),
      )
    }).pipe(Effect.uninterruptible)

    const newContext = Effect.gen(function* () {
      yield* start
      const current = browser
      if (current === null) return yield* failed('Chrome did not start')('it exited right away')
      return yield* attempt('Chrome could not open a page', () =>
        current.newContext({viewport: {width: 1024, height: 1024}, deviceScaleFactor: 1, acceptDownloads: false}),
      )
    })

    const gpu = Effect.gen(function* () {
      if (gpuInfo !== null) return gpuInfo
      const found = yield* Effect.acquireUseRelease(
        newContext,
        context => attempt('The GPU could not be read', async () => (await context.newPage()).evaluate(readRenderer)),
        context => Effect.promise(() => context.close().catch(() => {})),
      )
      gpuInfo = {...found, gpuMode: info?.gpuMode ?? 'default'}
      return gpuInfo
    })

    return EngineHost.of({info: () => info, start, transport, newContext, gpu})
  })

export const layer = (options: Options = {}) => Layer.effect(EngineHost, make(options))
