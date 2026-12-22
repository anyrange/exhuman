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

/** Launch headless Chrome with the configured GPU flags, falling back to SwiftShader. */
export async function launchChrome(
  log: (line: string) => void = () => {},
): Promise<{browser: Browser; gpuMode: GpuMode}> {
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
