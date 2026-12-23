import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {open, realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {generatedKeys, managedFolder} from './character-catalog.ts'
import {contentFiles} from './content-catalog.ts'
import {epicRoot, modelRoot} from './epic-paths.ts'
import files from './pack-files.json' with {type: 'json'}
import {type Hashes, expectedHash, matchesHash, managed, conversions} from './package-catalog.ts'
import type {PackFile} from './types.ts'

export {modelRoot}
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
export function readPackFile(key: string, root = epicRoot) {
  if (!Object.hasOwn(files, key)) throw Error('Unknown package file.')
  return readVerified(root, key, (files as Record<string, PackFile>)[key]!)
}
export function readModel(id: string, root = modelRoot) {
  if (!Object.hasOwn(managed, id)) throw Error('Unknown package.')
  const item = managed[id]!
  return readVerified(root, item.path, item.key ? (files as Record<string, PackFile>)[item.key]! : (item as Hashes))
}

const supplements = new Map(Object.entries(conversions).map(([id, item]) => [item.key, id]))
const libraryPath = (key: string) => join('Library', (files as Record<string, PackFile>)[key]!.sha256)
export async function readMountedFile(key: string, pack?: string, root = modelRoot): Promise<Buffer> {
  if (contentFiles.has(key)) {
    try {
      return await readVerified(root, libraryPath(key), (files as Record<string, PackFile>)[key]!)
    } catch {
      /* An authorized local pack can also provide the same pinned file. */
    }
  }
  try {
    return await readPackFile(key, pack)
  } catch (error) {
    const group = generatedKeys.get(key)
    if (group) return readVerified(root, join(managedFolder, group, key), (files as Record<string, PackFile>)[key]!)
    const id = supplements.get(key)
    if (id) return readModel(id, root)
    throw error
  }
}
export function readMountedModel(id: string, pack: string | undefined, root: string) {
  if (!Object.hasOwn(managed, id)) throw Error('Unknown package.')
  const {key} = managed[id]!
  return key ? readMountedFile(key, pack, root) : readModel(id, root)
}
