import {mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {assetRoots} from './asset-roots.ts'
import {packFile} from './pack-files.ts'
import {managed} from './package-catalog.ts'
import {downloadVerified} from './package-download.ts'
import {readMountedPackage, validate} from './package-store.ts'

// Keep generated files separate from user-selected packs. Conversion runs
// only after review, in a private staging directory on the same volume.
async function install(
  id: string,
  root: string,
  download: typeof downloadVerified,
  progress: (bytes: number) => void,
  signal: AbortSignal,
) {
  const item = managed[id]!,
    target = join(root, item.path)
  if (!item.key) return download(target, item, progress, signal)
  const {convertLips, convertAtlas} = await import('./package-convert.ts')
  const temp = await mkdtemp(join(root, '.prepare-'))
  try {
    let bytes: Buffer
    if (id === 'anatomy') bytes = await convertAtlas({progress, signal})
    else if (id === 'lips') {
      const archive = join(temp, 'source.zip')
      await download(archive, item, progress, signal)
      bytes = convertLips(await readFile(archive))
    } else throw Error('Unknown converter.')
    validate(bytes, packFile(item.key))
    const path = join(temp, item.path)
    await writeFile(path, bytes, {flag: 'wx', mode: 0o600, signal})
    signal.throwIfAborted()
    await rename(path, target)
  } finally {
    await rm(temp, {recursive: true, force: true})
  }
}

// Install one optional package. Used by `exh setup --optional` after the user accepted the terms.
export async function installManaged(
  id: string,
  {
    root = assetRoots().packages,
    download = downloadVerified,
    progress = () => {},
    signal = new AbortController().signal,
  }: {
    root?: string
    download?: typeof downloadVerified
    progress?: (bytes: number) => void
    signal?: AbortSignal
  } = {},
) {
  if (!Object.hasOwn(managed, id)) throw Error('Unknown package.')
  try {
    return await readMountedPackage(id, {pack: assetRoots().pack, packages: root})
  } catch {}
  await mkdir(root, {recursive: true, mode: 0o700})
  await install(id, root, download, progress, signal)
  return readMountedPackage(id, {pack: assetRoots().pack, packages: root})
}
