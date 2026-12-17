// New packages live in Companion's own store. Older installations and local
// extras are read-only mounts. Neither is needed to download character data.
import {homedir} from 'node:os'
import {join} from 'node:path'

export function companionPaths(home=homedir(),env=process.env){
  const base=join(home,'Humanoit','PrivateAssets')
  const root=env.HUMANOIT_PACKAGES_ROOT||join(base,'Companion','Packages')
  // Explicit developer mounts are read only. Never replace a supplied pack.
  if(env.HUMANOIT_EPIC_ROOT)return {pack:env.HUMANOIT_EPIC_ROOT,root}
  return {pack:join(base,'Companion','Imported'),root,source:env.HUMANOIT_IMPORT_ROOT||join(base,'Epic')}
}
