// Read generated data without executing code from the local workspace.
import {readFileSync, realpathSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {type AssetRoots, assetRoots} from './asset-roots.ts'
import {generatedKeys, managedFolder} from './character-catalog.ts'
import tables from './epic-tables.json' with {type: 'json'}
import {packFile} from './pack-files.ts'
import {atlasKey, contactKey, conversions, expectedHash, textileKeys} from './package-catalog.ts'
import {validate} from './package-store.ts'
import {parseTable} from './table.ts'

function verified(root: string, key: string, name = key) {
  const file = join(realpathSync(root), name)
  if (realpathSync(file) !== file || !expectedHash(packFile(key), statSync(file).size))
    throw Error('Unexpected table file.')
  return validate(readFileSync(file), packFile(key))
}

/** The first of these that can be read, or undefined. */
function firstOf(...reads: (() => Buffer)[]): Buffer | undefined {
  for (const read of reads) {
    try {
      return read()
    } catch {
      // An unavailable add-on must not block standard editing.
    }
  }
}

/** Every table of the character by its key, from the prepared pack or from what `exh setup` installed. */
export function loadTables({pack, packages}: AssetRoots = assetRoots()) {
  function readTable(key: string) {
    const name = 'Tables/' + key
    try {
      return verified(pack, name).toString('utf8')
    } catch (error) {
      const group = generatedKeys.get(name)
      if (!group) throw error
      return verified(packages, name, join(managedFolder, group, name)).toString('utf8')
    }
  }
  const data: Record<string, unknown> = Object.fromEntries(tables.map(key => [key, parseTable(key, readTable(key))]))
  // Worker contacts and geometry need synchronous access. Only literal
  // verified data crosses this boundary, never a generated JS module.
  const atlas = firstOf(
    () => verified(pack, atlasKey),
    () => verified(packages, atlasKey, conversions.anatomy.path),
  )
  const contact = firstOf(() => verified(pack, contactKey))
  if (atlas) data[atlasKey] = atlas.toString('utf8')
  if (contact) data[contactKey] = contact.toString('utf8')
  // Only pass verified file names to the editor. Image bytes stay in the
  // private store until a worn garment requests them through epic-local.
  const present = textileKeys.filter(key => firstOf(() => verified(pack, key)) !== undefined)
  if (present.length) data.textiles = present
  return data
}
