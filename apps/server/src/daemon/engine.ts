// Hosts the engine for headless sessions: one loopback server with the built engine page and the
// installed character files, and one shared Chrome process. Each session gets its own browser context
// and page.
import {applyAssetEnvironment} from '../paths.ts'
import {EngineTransportHost} from '../rpc/EngineTransport.ts'
import {engineBundle} from './engine-bundle.ts'
import {serveEngine, type EngineServer} from './engine-server.ts'

export type GpuMode = 'metal' | 'gl' | 'swiftshader' | 'default'

export interface EngineInfo {
  url: string
  gpuMode: GpuMode
  renderer?: string
  serverMs: number
  browserMs: number
  chromeVersion?: string
}

const GPU_ARGS: Record<GpuMode, string[]> = {
  metal: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  gl: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  default: ['--enable-unsafe-swiftshader'],
}

export function defaultGpuMode(): GpuMode {
  const requested = process.env.EXH_GPU as GpuMode | undefined
  if (requested && requested in GPU_ARGS) return requested
  return process.platform === 'darwin' ? 'metal' : 'default'
}

/** Launch headless Chrome with the configured GPU flags, falling back to SwiftShader. */
export async function launchChrome(log: (line: string) => void = () => {}): Promise<{browser: any; gpuMode: GpuMode}> {
  const {chromium} = await import('playwright-core')
  const extra = (process.env.EXH_CHROME_ARGS || '').split(/\s+/).filter(Boolean)
  const launch = (mode: GpuMode) =>
    chromium.launch({
      ...(process.env.EXH_CHROME_PATH
        ? {executablePath: process.env.EXH_CHROME_PATH}
        : {channel: process.env.EXH_CHROME_CHANNEL || 'chrome'}),
      headless: true,
      args: [...GPU_ARGS[mode], ...extra],
    })
  let gpuMode = defaultGpuMode()
  try {
    return {browser: await launch(gpuMode), gpuMode}
  } catch (error) {
    if (gpuMode === 'swiftshader') throw error
    log(`chrome launch with ${gpuMode} failed: ${(error as Error).message}; retrying with swiftshader`)
    gpuMode = 'swiftshader'
    return {browser: await launch(gpuMode), gpuMode}
  }
}

/** Runs in a page: the WebGL2 renderer and vendor strings. */
export function readRenderer() {
  const gl = document.createElement('canvas').getContext('webgl2') as WebGL2RenderingContext | null
  if (!gl) return {renderer: 'WebGL2 unavailable', vendor: ''}
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    renderer: String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
    vendor: String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
  }
}

export class EngineHost {
  info: EngineInfo | null = null
  /** Called each time the engine (page server and Chrome) finishes starting. */
  onReady: (info: EngineInfo) => void = () => {}
  private server: EngineServer | null = null
  private browser: any = null
  private starting: Promise<EngineInfo> | null = null
  private transport: EngineTransportHost | null = null
  private log: (line: string) => void

  constructor(log: (line: string) => void) {
    this.log = log
  }

  start(): Promise<EngineInfo> {
    this.starting ??= this.boot().catch(error => {
      this.starting = null
      throw error
    })
    return this.starting
  }

  private async boot(): Promise<EngineInfo> {
    applyAssetEnvironment()
    const t0 = Date.now()
    this.server = await serveEngine(await engineBundle(this.log), this.log)
    const {url} = this.server
    const serverMs = Date.now() - t0
    const t1 = Date.now()
    const launched = await launchChrome(this.log)
    this.browser = launched.browser
    const gpuMode = launched.gpuMode
    this.browser.on('disconnected', () => {
      this.log('chrome disconnected')
      this.browser = null
      this.starting = null
    })
    this.info = {url, gpuMode, serverMs, browserMs: Date.now() - t1, chromeVersion: this.browser.version()}
    this.log(`engine ready: page server ${serverMs} ms, chrome ${this.info.browserMs} ms (${gpuMode}) at ${url}`)
    this.onReady(this.info)
    return this.info
  }

  async newContext(): Promise<any> {
    await this.start()
    if (!this.browser) {
      this.starting = null
      await this.start()
    }
    return this.browser.newContext({
      viewport: {width: 1024, height: 1024},
      deviceScaleFactor: 1,
      acceptDownloads: false,
    })
  }

  private gpu: {renderer: string; vendor: string; gpuMode: GpuMode} | null = null

  /** WebGL renderer string of the shared browser, e.g. "ANGLE (Apple, ANGLE Metal Renderer: Apple M4...)". */
  async probeGpu() {
    if (this.gpu) return this.gpu
    const context = await this.newContext()
    try {
      const page = await context.newPage()
      const result = await page.evaluate(readRenderer)
      this.gpu = {...result, gpuMode: this.info!.gpuMode}
      return this.gpu
    } finally {
      await context.close().catch(() => {})
    }
  }

  /** Start (or reuse) the loopback WebSocket server that the engine pages connect to. */
  async ensureTransport(): Promise<EngineTransportHost> {
    const info = await this.start()
    this.transport ??= new EngineTransportHost({log: this.log})
    await this.transport.start()
    this.transport.allowOrigin(new URL(info.url).origin)
    return this.transport
  }

  async stop(): Promise<void> {
    await this.transport?.stop().catch(() => {})
    this.transport = null
    await this.browser?.close().catch(() => {})
    await this.server?.close().catch(() => {})
    this.browser = null
    this.server = null
    this.starting = null
  }
}
