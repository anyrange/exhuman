// Where the character files are. Everything here takes the folders as a value; only the engine's loaders
// under Node, which have no caller to ask, use the default.
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'

export interface AssetRoots {
  /** A prepared pack, read before the installed packages and never written. */
  readonly pack: string
  /** What `exh setup` installs, with its tools and its cache of publisher files. */
  readonly packages: string
}

/** The folders the environment names: EXH_EPIC_ROOT and EXH_PACKAGES_ROOT, else those of EXH_ASSETS_DIR or EXH_HOME. */
export function assetRoots(env: NodeJS.ProcessEnv = process.env, home = homedir()): AssetRoots {
  const assets = env.EXH_ASSETS_DIR || join(env.EXH_HOME || join(home, '.exhuman'), 'assets')
  return {
    pack: resolve(env.EXH_EPIC_ROOT || join(assets, 'epic')),
    packages: resolve(env.EXH_PACKAGES_ROOT || join(assets, 'packages')),
  }
}
