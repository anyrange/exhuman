// Every file exhuman owns lives under one state root. Upstream services read
// their roots from documented environment variables when they are first
// imported, so applyAssetEnvironment() must run before importing packages/setup.
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
/** The engine package: its Vite config, the editor page and the public data. */
export const engineRoot = join(repoRoot, 'packages', 'engine')

const defaultHome = () => join(homedir(), '.exhuman')

export function exhHome(): string {
  return resolve(process.env.EXH_HOME || defaultHome())
}

/** The installed character assets: $EXH_ASSETS_DIR, else <home>/assets. */
export function assetsDir(home = exhHome()): string {
  return process.env.EXH_ASSETS_DIR ? resolve(process.env.EXH_ASSETS_DIR) : join(home, 'assets')
}

/**
 * Ports for the daemon API and the engine's Vite server. Only the default home
 * (~/.exhuman) uses the well-known 5880/5890; any other EXH_HOME (a worktree, a
 * test) asks the OS for free ports, so several checkouts run side by side.
 * EXH_PORT and EXH_VITE_PORT override either. The daemon records both in daemon.json.
 */
export function preferredPorts(home = exhHome()): {daemon: number; vite: number} {
  const fixed = home === resolve(defaultHome())
  const port = (name: string, fallback: number) => {
    const value = Number(process.env[name])
    return process.env[name] && Number.isInteger(value) && value >= 0 ? value : fallback
  }
  return {daemon: port('EXH_PORT', fixed ? 5880 : 0), vite: port('EXH_VITE_PORT', fixed ? 5890 : 0)}
}

export function paths(home = exhHome()) {
  const assets = assetsDir(home)
  return {
    home,
    assets,
    // Companion's private store: converted character files, Python tools, decoder.
    packages: join(assets, 'packages'),
    // A read-only "prepared pack" mount. exhuman never writes into it; it exists so the
    // upstream lookup order (pack first, then the managed store) has a valid directory.
    epic: join(assets, 'epic'),
    sessions: join(home, 'sessions'),
    renders: join(home, 'renders'),
    exports: join(home, 'exports'),
    daemonFile: join(home, 'daemon.json'),
    daemonLog: join(home, 'daemon.log'),
    build: join(home, 'build'),
    // Signs the web UI's session cookies, so they survive daemon restarts.
    uiKey: join(home, 'ui-key'),
    browserProfile: join(home, 'browser'),
  }
}

/** The web UI package and its build output (never committed). */
export const webRoot = join(repoRoot, 'apps', 'web')
export const webDist = join(webRoot, 'dist')
/** The new web UI, served next to it at /next/. */
export const webNextRoot = join(repoRoot, 'apps', 'web-next')
export const webNextDist = join(webNextRoot, 'dist')
export const contractsRoot = join(repoRoot, 'packages', 'contracts')

export function applyAssetEnvironment(home = exhHome()): void {
  const p = paths(home)
  process.env.EXH_PACKAGES_ROOT ||= p.packages
  process.env.EXH_EPIC_ROOT ||= p.epic
  process.env.EXH_IMPORT_ROOT ||= p.epic
}
