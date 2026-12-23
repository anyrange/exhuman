import {join} from 'node:path'
import {epicRoot} from './epic-paths.ts'
import {addonPaths} from './package-catalog.ts'
import files from './pack-files.json' with {type: 'json'}

export function addonPath(name: string) {
  const key = addonPaths.get(name) ?? 'Addons/' + name
  if (!Object.hasOwn(files, key)) throw Error('Unknown add-on.')
  return join(epicRoot, key)
}
