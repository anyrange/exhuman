import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {open, realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {generatedKeys, managedFolder} from './character-catalog.mjs'
import {contentFiles} from './content-catalog.mjs'
import {epicRoot, modelRoot} from './epic-paths.mjs'
import files from './pack-files.json' with {type: 'json'}
import {expectedHash, matchesHash, managed, conversions} from './package-catalog.mjs'

export {modelRoot}
export function validate(bytes, record) {
  if (!matchesHash(record, bytes.length, createHash('sha256').update(bytes).digest('hex')))
    throw Error('Package checksum mismatch.')
  return bytes
}

async function pathFor(root, key) {
  const path = join(await realpath(root), key)
  if ((await realpath(path)) !== path) throw Error('Unexpected package link.')
  return path
}

export async function readVerified(root, key, record) {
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
export function readPackFile(key, root = epicRoot) {
  if (!Object.hasOwn(files, key)) throw Error('Unknown package file.')
  return readVerified(root, key, files[key])
}
export function readModel(id, root = modelRoot) {
  if (!Object.hasOwn(managed, id)) throw Error('Unknown package.')
  const item = managed[id]
  return readVerified(root, item.path, item.key ? files[item.key] : item)
}

const supplements = new Map(Object.entries(conversions).map(([id, item]) => [item.key, id]))
const libraryPath = key => join('Library', files[key].sha256)
export async function readMountedFile(key, pack, root = modelRoot) {
  if (contentFiles.has(key)) {
    try {
      return await readVerified(root, libraryPath(key), files[key])
    } catch {
      /* An authorized local pack can also provide the same pinned file. */
    }
  }
  try {
    return await readPackFile(key, pack)
  } catch (error) {
    const group = generatedKeys.get(key)
    if (group) return readVerified(root, join(managedFolder, group, key), files[key])
    const id = supplements.get(key)
    if (id) return readModel(id, root)
    throw error
  }
}
export function readMountedModel(id, pack, root) {
  if (!Object.hasOwn(managed, id)) throw Error('Unknown package.')
  const {key} = managed[id]
  return key ? readMountedFile(key, pack, root) : readModel(id, root)
}
