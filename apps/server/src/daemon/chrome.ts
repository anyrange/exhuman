// Headless Chrome with the GPU flags this machine needs.
import type {GpuMode} from '@exhuman/contracts'
import type {Browser} from 'playwright-core'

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

/** How long a new Chrome may take to open a page. It needs well under a second, also on a busy machine. */
const ANSWER_MS = 10_000
const LAUNCHES = 3

/** Whether the browser opens a page in time. Playwright itself would wait for one forever. */
async function answers(browser: Browser, limit: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>(resolve => (timer = setTimeout(() => resolve(false), limit)))
  const opened = browser.newPage().then(async page => {
    await page.close()
    return true
  })
  // One that opens after the limit belongs to a browser that is closed by then.
  opened.catch(() => {})
  try {
    return await Promise.race([opened, late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Launch a browser that works. About one Chrome in a hundred starts and then never opens a page: such
 * a one is closed and another started.
 */
export async function launchAnswering(
  launch: () => Promise<Browser>,
  log: (line: string) => void,
  limit = ANSWER_MS,
): Promise<Browser> {
  for (let attempt = 1; ; attempt++) {
    const browser = await launch()
    if (await answers(browser, limit)) return browser
    // Not awaited: Playwright kills it when it does not close by itself.
    void browser.close().catch(() => {})
    if (attempt === LAUNCHES) throw new Error(`Chrome started ${LAUNCHES} times but did not open a page.`)
    log(`chrome started but opened no page in ${limit} ms; starting another`)
  }
}

/** Launch headless Chrome with the configured GPU flags, falling back to SwiftShader. */
export async function launchChrome(
  log: (line: string) => void = () => {},
): Promise<{browser: Browser; gpuMode: GpuMode}> {
  const {chromium} = await import('playwright-core')
  const extra = (process.env.EXH_CHROME_ARGS || '').split(/\s+/).filter(Boolean)
  const launch = (mode: GpuMode) =>
    launchAnswering(
      () =>
        chromium.launch({
          ...(process.env.EXH_CHROME_PATH
            ? {executablePath: process.env.EXH_CHROME_PATH}
            : {channel: process.env.EXH_CHROME_CHANNEL || 'chrome'}),
          headless: true,
          args: [...GPU_ARGS[mode], ...extra],
        }),
      log,
    )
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
