// `exh doctor`: one report on everything exhuman needs, each with a fix.
import {connect, readDaemonFile, healthy} from './client.ts'
import {paths} from './paths.ts'

export interface Check {
  name: string
  ok: boolean
  detail: string
  fix?: string
}

const MIN_NODE = [22, 18]

export async function runDoctor() {
  const checks: Check[] = []
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
  const nodeOk = major > MIN_NODE[0]! || (major === MIN_NODE[0] && minor >= MIN_NODE[1]!)
  checks.push({
    name: 'node',
    ok: nodeOk,
    detail: `Node ${process.versions.node} (needs >= ${MIN_NODE.join('.')} for TypeScript type stripping)`,
    ...(nodeOk ? {} : {fix: 'Install Node 24 LTS.'}),
  })

  let setupReady = false
  try {
    const {checkSetup} = await import('./setup.ts')
    const status = await checkSetup()
    setupReady = status.ready
    const missing = status.groups.filter(g => !g.ready).map(g => g.id)
    checks.push({
      name: 'assets',
      ok: status.ready,
      detail: status.ready
        ? `All ${status.groups.length} character groups installed in ${status.root}`
        : `Missing: ${missing.join(', ')}`,
      ...(status.ready ? {} : {fix: 'Run `exh setup`, read the terms, then `exh setup --accept-terms`.'}),
    })
    const optional = status.optional.filter(o => o.installed).map(o => o.id)
    checks.push({
      name: 'optional',
      ok: true,
      detail: optional.length
        ? `Installed add-ons: ${optional.join(', ')}`
        : 'No optional add-ons (exh setup --accept-terms --optional)',
    })
    checks.push({
      name: 'tools',
      ok: !!status.tools.python,
      detail: status.tools.python
        ? `Python ${status.tools.python}, decoder ${status.tools.decoder}`
        : `Python tools missing${status.tools.reason ? `: ${status.tools.reason}` : ''}`,
      ...(status.tools.python ? {} : {fix: '`exh setup --accept-terms` installs them (needs uv or network access).'}),
    })
  } catch (error) {
    checks.push({
      name: 'assets',
      ok: false,
      detail: (error as Error).message,
      fix: 'Run `exh setup --check` for details.',
    })
  }

  const {defaultGpuMode} = await import('./daemon/engine.ts')
  const daemon = await readDaemonFile()
  const running = !!daemon && (await healthy(daemon))
  checks.push({
    name: 'daemon',
    ok: true,
    detail: running
      ? `Running, pid ${daemon!.pid} at ${daemon!.url}`
      : `Not running (starts on first command); state in ${paths().home}`,
  })

  // GPU: ask the running daemon, or launch Chrome briefly with the same flags.
  let gpu: {renderer: string; vendor?: string; gpuMode: string} | null = null
  let chromeError: string | null = null
  if (running) {
    try {
      const info = await connect({start: false})
      const res = await fetch(`${info!.url}/v1/run`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${info!.token}`},
        body: JSON.stringify({command: 'daemon.status', input: {gpu: true}, client: 'cli'}),
      })
      const data = (await res.json()) as any
      if (data.result?.gpu?.renderer) gpu = data.result.gpu
      else chromeError = data.result?.gpu?.error ?? data.error?.message ?? 'no GPU report'
    } catch (error) {
      chromeError = (error as Error).message
    }
  } else {
    try {
      const {launchChrome, readRenderer} = await import('./daemon/engine.ts')
      const {browser, gpuMode} = await launchChrome()
      try {
        const page = await browser.newPage()
        gpu = {...(await page.evaluate(readRenderer)), gpuMode}
      } finally {
        await browser.close().catch(() => {})
      }
    } catch (error) {
      chromeError = (error as Error).message.split('\n')[0]!
    }
  }
  checks.push({
    name: 'chrome',
    ok: !chromeError,
    detail:
      chromeError ??
      `Headless Chrome (${process.env.EXH_CHROME_PATH || `channel ${process.env.EXH_CHROME_CHANNEL || 'chrome'}`})`,
    ...(chromeError
      ? {
          fix: 'Install Google Chrome, or set EXH_CHROME_PATH to a Chromium binary (EXH_CHROME_CHANNEL=chromium for Playwright builds).',
        }
      : {}),
  })
  const software = !!gpu && /swiftshader|llvmpipe|software/i.test(gpu.renderer)
  checks.push({
    name: 'gpu',
    ok: !!gpu && gpu.renderer !== 'WebGL2 unavailable',
    detail: gpu
      ? `${gpu.gpuMode} mode (EXH_GPU, default ${defaultGpuMode()}): ${gpu.renderer}${software ? ' — software rendering, renders are slower' : ''}`
      : 'Not probed',
    ...(gpu && gpu.renderer !== 'WebGL2 unavailable'
      ? {}
      : {fix: 'Set EXH_GPU=swiftshader (software) or EXH_GPU=gl; extra Chrome flags go in EXH_CHROME_ARGS.'}),
  })

  const ok = checks.every(c => c.ok)
  return {ok, ready: ok && setupReady, checks}
}
