import {dirname, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {addonPaths} from './package-catalog.ts'
import {assetsDir} from './exh-home.ts'
import assets from './epic-runtime.json' with {type: 'json'}
import tables from './epic-tables.json' with {type: 'json'}

export const modelRoot = process.env.EXH_PACKAGES_ROOT || join(assetsDir(), 'packages')
export const epicRoot = process.env.EXH_EPIC_ROOT || join(assetsDir(), 'epic')
const root = join(dirname(dirname(fileURLToPath(import.meta.url))), 'engine')
function resolver(source: string, folder: string, entries: string[]) {
  const base = join(root, source),
    keys = new Set(entries)
  return (path: string | URL) => {
    const absolute = path instanceof URL ? fileURLToPath(path) : resolve(root, path)
    const key = relative(base, absolute).split(sep).join('/')
    if (source === 'public' && addonPaths.has(key)) return join(epicRoot, addonPaths.get(key)!)
    return keys.has(key) ? join(epicRoot, folder, key) : absolute
  }
}
export const resolveAsset = resolver('public', 'Runtime', assets)
export const resolveTable = resolver('src', 'Tables', tables)
