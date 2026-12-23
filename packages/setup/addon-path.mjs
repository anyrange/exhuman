import {join} from 'node:path'
import {epicRoot} from './epic-paths.mjs'
import {addonPaths} from './package-catalog.mjs'
import files from './pack-files.json' with {type: 'json'}

export function addonPath(name) {
  const key = addonPaths.get(name) ?? 'Addons/' + name
  if (!Object.hasOwn(files, key)) throw Error('Unknown add-on.')
  return join(epicRoot, key)
}
