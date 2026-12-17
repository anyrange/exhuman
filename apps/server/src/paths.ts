// Every file exhuman owns lives under one state root. Upstream services read
// their roots from documented environment variables when they are first
// imported, so applyAssetEnvironment() must run before importing services/*.
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
/** The engine package: its Vite config, the editor page and the public data. */
export const engineRoot = join(repoRoot, 'packages', 'engine')

export function exhHome(): string {
  return resolve(process.env.EXH_HOME || join(homedir(), '.exhuman'))
}

export function paths(home = exhHome()) {
  return {
    home,
    assets: join(home, 'assets'),
    // Companion's private store: converted character files, Python tools, decoder.
    packages: join(home, 'assets', 'packages'),
    // A read-only "prepared pack" mount. exhuman never writes into it; it exists so the
    // upstream lookup order (pack first, then the managed store) has a valid directory.
    epic: join(home, 'assets', 'epic'),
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

export function applyAssetEnvironment(home = exhHome()): void {
  const p = paths(home)
  process.env.HUMANOIT_PACKAGES_ROOT ||= p.packages
  process.env.HUMANOIT_EPIC_ROOT ||= p.epic
  process.env.HUMANOIT_IMPORT_ROOT ||= p.epic
}
