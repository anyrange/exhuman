// Where the installed packages live, and the read-only pack mounted before them.
import {homedir} from 'node:os'
import {join} from 'node:path'
import {assetsDir} from './exh-home.mjs'

export function companionPaths(home = homedir(), env = process.env) {
  const base = assetsDir(env, home)
  return {pack: env.EXH_EPIC_ROOT || join(base, 'epic'), root: env.EXH_PACKAGES_ROOT || join(base, 'packages')}
}
