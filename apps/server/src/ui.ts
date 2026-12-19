// `exh ui`: build the web UI if needed, make sure the daemon runs, and open the
// browser with a one-time login code in the URL fragment (see daemon/ui.ts).
import {spawn} from 'node:child_process'
import {readdir, stat} from 'node:fs/promises'
import {join} from 'node:path'
import {connect} from './client.ts'
import {ExhError} from './errors.ts'
import {contractsRoot, webDist, webRoot} from './paths.ts'

interface WebUi {
  /** Where the daemon serves it. */
  path: string
  root: string
  dist: string
  config: string
  /** Folders whose changes make a build stale. */
  sources: string[]
}

const UI: WebUi = {
  path: '/',
  root: webRoot,
  dist: webDist,
  config: 'vite.config.ts',
  sources: [webRoot, join(contractsRoot, 'src')],
}

async function newest(dir: string): Promise<number> {
  let latest = 0
  for (const entry of await readdir(dir, {withFileTypes: true}).catch(() => [])) {
    if (entry.name === 'dist' || entry.name === 'node_modules' || entry.name === 'test') continue
    // Written by the build itself.
    if (entry.name === 'routeTree.gen.ts') continue
    const path = join(dir, entry.name)
    latest = Math.max(latest, entry.isDirectory() ? await newest(path) : (await stat(path)).mtimeMs)
  }
  return latest
}

/** True when the build is missing or older than its sources. */
async function uiStale(ui: WebUi): Promise<boolean> {
  const built = await stat(join(ui.dist, 'index.html')).catch(() => null)
  if (!built) return true
  // The npm distribution ships a prebuilt UI without its build config.
  if (!(await stat(join(ui.root, ui.config)).catch(() => null))) return false
  return Math.max(...(await Promise.all(ui.sources.map(newest)))) > built.mtimeMs
}

async function buildUi(ui: WebUi): Promise<void> {
  let vite: typeof import('vite')
  try {
    vite = await import('vite')
  } catch {
    throw new ExhError(
      'setup_required',
      'The web UI is not built and Vite is not installed.',
      'Run `vp install` in the exhuman checkout, then `vp run build`.',
    )
  }
  process.stderr.write('Building the web UI (first run only)…\n')
  // Vite keeps a NODE_ENV that is already set, and anything but "production" makes a development
  // build, which includes the fake daemon and is refused by the web UI's build guard.
  const nodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    await vite.build({configFile: join(ui.root, ui.config), root: ui.root, logLevel: 'warn'})
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnv
  }
}

function openBrowser(url: string): boolean {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url]]
        : ['xdg-open', [url]]
  try {
    const child = spawn(cmd as string, args as string[], {stdio: 'ignore', detached: true})
    child.on('error', () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

export async function openUi({
  session,
  open = true,
  build = true,
}: {
  session?: string | undefined
  open?: boolean
  build?: boolean
}) {
  const ui = UI
  const built = build && (await uiStale(ui))
  if (built) await buildUi(ui)
  const info = await connect()
  const res = await fetch(`${info!.url}/v1/ui/code`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${info!.token}`},
  })
  const data = (await res.json()) as {code?: string; error?: {code: any; message: string; hint?: string}}
  if (!data.code)
    throw new ExhError(
      data.error?.code ?? 'internal',
      data.error?.message ?? 'The daemon did not issue a login code.',
      data.error?.hint,
    )
  const fragment = new URLSearchParams({login: data.code, ...(session ? {session} : {})})
  const url = `${info!.url}${ui.path}#${fragment}`
  const opened = open ? openBrowser(url) : false
  return {url, session: session ?? null, opened, built}
}
