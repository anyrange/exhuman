// New packages live in Companion's own store. Older installations and local
// extras are read-only mounts. Neither is needed to download character data.
import {homedir} from 'node:os'
import {join} from 'node:path'
import {assetsDir} from './exh-home.mjs'

export function companionPaths(home=homedir(),env=process.env){
  const base=assetsDir(env,home)
  const root=env.EXH_PACKAGES_ROOT||join(base,'packages')
  // Explicit developer mounts are read only. Never replace a supplied pack.
  if(env.EXH_EPIC_ROOT)return {pack:env.EXH_EPIC_ROOT,root}
  return {pack:join(base,'imported'),root,source:env.EXH_IMPORT_ROOT||join(base,'epic')}
}
