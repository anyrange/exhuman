// Reads installed files. Nothing is released before its size and SHA-256 match the pins.
import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {open, realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {type AssetRoots, assetRoots} from './asset-roots.ts'
import {generatedKeys, managedFolder} from './character-catalog.ts'
import {contentKeys} from './content-catalog.ts'
import {packFile} from './pack-files.ts'
import {type Hashes, conversions, expectedHash, managed, matchesHash} from './package-catalog.ts'

export function validate<Bytes extends Uint8Array>(bytes: Bytes, record: Hashes): Bytes {
  if (!matchesHash(record, bytes.length, createHash('sha256').update(bytes).digest('hex')))
    throw Error('Package checksum mismatch.')
  return bytes
}

async function pathFor(root: string, key: string) {
  const path = join(await realpath(root), key)
  if ((await realpath(path)) !== path) throw Error('Unexpected package link.')
  return path
}

export async function readVerified(root: string, key: string, record: Hashes): Promise<Buffer> {
  const path = await pathFor(root, key)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || !expectedHash(record, info.size)) throw Error('Unexpected file size.')
    return validate(await file.readFile(), record)
  } finally {
    await file.close()
  }
}

/** A file of a pack folder, by its key. */
export async function readPackFile(key: string, pack: string): Promise<Buffer> {
  return readVerified(pack, key, packFile(key))
}

/** An optional package by its id, from the managed store only. */
export async function readPackage(id: string, packages: string): Promise<Buffer> {
  const item = Object.hasOwn(managed, id) ? managed[id] : undefined
  if (!item) throw Error('Unknown package.')
  const record = item.key ? packFile(item.key) : {bytes: item.bytes, sha256: item.sha256 ?? ''}
  return readVerified(packages, item.path, record)
}

const supplements = new Map(Object.entries(conversions).map(([id, item]) => [item.key, id]))

/** A character file by its key: from the prepared pack, else from what `exh setup` installed. */
export async function readMountedFile(key: string, roots: AssetRoots = assetRoots()): Promise<Buffer> {
  if (contentKeys.has(key)) {
    const record = packFile(key)
    try {
      return await readVerified(roots.packages, join('Library', record.sha256), record)
    } catch {
      // A prepared pack may hold the same pinned file.
    }
  }
  try {
    return await readPackFile(key, roots.pack)
  } catch (error) {
    const group = generatedKeys.get(key)
    if (group) return readVerified(roots.packages, join(managedFolder, group, key), packFile(key))
    const id = supplements.get(key)
    if (id) return readPackage(id, roots.packages)
    throw error
  }
}

/** An optional package by its id, from the pack or the managed store. */
export async function readMountedPackage(id: string, roots: AssetRoots): Promise<Buffer> {
  const key = Object.hasOwn(managed, id) ? managed[id]?.key : undefined
  return key ? readMountedFile(key, roots) : readPackage(id, roots.packages)
}

/** The names whose files are intact, one file at a time to bound the memory. */
async function intact(
  names: Iterable<string>,
  roots: AssetRoots,
  read: (name: string, roots: AssetRoots) => Promise<Buffer>,
  signal: AbortSignal | undefined,
) {
  const found: string[] = []
  for (const name of names) {
    signal?.throwIfAborted()
    try {
      await read(name, roots)
      found.push(name)
    } catch {
      // Missing or changed: not installed.
    }
  }
  return found
}

/** The keys of the character files and the ids of the optional packages that are installed. */
export async function inspectPackages(roots: AssetRoots, signal?: AbortSignal) {
  return {
    present: await intact(generatedKeys.keys(), roots, readMountedFile, signal),
    installed: await intact(Object.keys(managed), roots, readMountedPackage, signal),
  }
}
