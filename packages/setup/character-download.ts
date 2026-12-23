// The release catalog describes a slice of the publisher’s Commit.gitdeps.xml at one
// commit. No project, tab, environment override or remote manifest supplies
// a package URL. The raw cache is never mounted on the web server.
import {createHash, randomUUID} from 'node:crypto'
import {lstat, mkdir, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {gunzip} from 'node:zlib'
import {sourceHost, revision} from './character-catalog.ts'
import type {NamedSource, Pin, PinnedSource, Progress} from './types.ts'

const expand = promisify(gunzip)
const hash = (bytes: Uint8Array, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex')
export class SetupError extends Error {}

export async function privateDirectory(parent: string, name: string) {
  const path = join(await realpath(parent), name)
  await mkdir(path, {recursive: true, mode: 0o700})
  if ((await realpath(path)) !== path) throw new SetupError('Unexpected link in the local package directory.')
  return path
}

export async function verifiedSource(path: string, source: Pin) {
  try {
    const stat = await lstat(path)
    return stat.isFile() && stat.size === source.bytes && hash(await readFile(path)) === source.sha256
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export function checkBlob(bytes: Buffer, item: Pin & {name: string}) {
  if (bytes.length !== item.bytes || hash(bytes) !== item.sha256)
    throw new SetupError('Source verification failed for ' + item.name + '. No new package was mounted.')
  return bytes
}

async function saveBlob(root: string, item: NamedSource, bytes: Buffer, signal: AbortSignal) {
  checkBlob(bytes, item)
  const path = join(root, item.sha256),
    temp = path + '.' + randomUUID() + '.part'
  try {
    await writeFile(temp, bytes, {signal, mode: 0o600, flag: 'wx'})
    signal.throwIfAborted()
    await rename(temp, path)
  } finally {
    await rm(temp, {force: true})
  }
}

export function characterSourceUrl(item: Pick<PinnedSource, 'direct' | 'path' | 'remote' | 'pack'>) {
  if (item.direct) {
    if (!/^Engine\/[\w+./ -]+$/.test(item.path) || item.path.includes('..')) throw Error('Invalid source path.')
    return (
      'https://raw.githubusercontent.com/UnrealEngine/UnrealEngine/' +
      revision +
      '/' +
      item.path.split('/').map(encodeURIComponent).join('/')
    )
  }
  if (!/^UnrealEngine-\d+$/.test(item.remote!) || !/^\w{40}$/.test(item.pack)) throw Error('Invalid dependency pack.')
  return sourceHost + '/' + item.remote + '/' + item.pack
}

// Use the upstream pack digest for identifying the archive and a release
// SHA-256 digest for every extracted member before passing it to any reader.
export async function unpackSources(items: readonly NamedSource[], compressed: Buffer) {
  const [spec] = items as [NamedSource]
  if (compressed.length !== spec.compressed) throw new SetupError('Incomplete source download. Retry the package.')
  const raw = spec.direct ? compressed : await expand(compressed, {maxOutputLength: spec.expanded!})
  if (!spec.direct && (raw.length !== spec.expanded || hash(raw, 'sha1') !== spec.pack))
    throw new SetupError('Unexpected Epic dependency archive. Check for a package update.')
  return items.map(item => checkBlob(raw.subarray(item.offset, item.offset! + item.bytes), item))
}

async function receive(item: NamedSource, report: (bytes: number) => void, signal: AbortSignal): Promise<Buffer> {
  const timeout = AbortSignal.timeout(10 * 60 * 1000)
  const response = await fetch(characterSourceUrl(item), {
    redirect: 'error',
    headers: {'accept-encoding': 'identity'},
    signal: AbortSignal.any([timeout, signal]),
  })
  const length = response.headers.get('content-length')
  if (response.status !== 200 || (length !== null && Number(length) !== item.compressed)) {
    await response.body?.cancel()
    throw new SetupError(
      'Publisher response changed or was unavailable for ' + item.name + ' (HTTP ' + response.status + ').',
    )
  }
  const archive = Buffer.alloc(item.compressed)
  let offset = 0
  for await (const chunk of response.body!) {
    if (offset + chunk.length > archive.length) throw new SetupError('Publisher response exceeded the expected size.')
    archive.set(chunk, offset)
    offset += chunk.length
    report(offset)
  }
  return archive.subarray(0, offset)
}

export async function fetchSources(
  root: string,
  items: readonly NamedSource[],
  {
    progress,
    signal,
    receivePack = receive,
  }: {progress: (event: Progress) => void; signal: AbortSignal; receivePack?: typeof receive | undefined},
): Promise<Record<string, string>> {
  const byPack = new Map<string, NamedSource[]>(),
    sources: Record<string, string> = {}
  for (const item of items) {
    const key = item.pack
    if (!byPack.has(key)) byPack.set(key, [])
    byPack.get(key)!.push(item)
    sources[item.name] = join(root, item.sha256)
  }
  let done = 0
  for (const group of byPack.values()) {
    signal.throwIfAborted()
    const missing: NamedSource[] = []
    for (const item of group) if (!(await verifiedSource(sources[item.name]!, item))) missing.push(item)
    const [first] = group as [NamedSource]
    if (missing.length) {
      progress({bytes: done, message: 'Downloading ' + missing[0]!.name})
      let next = 0
      const archive = await receivePack(
        first,
        n => {
          if (n >= next) {
            progress({bytes: done + n})
            next = n + 262144
          }
        },
        signal,
      )
      signal.throwIfAborted()
      const parts = await unpackSources(missing, archive)
      for (const [i, item] of missing.entries()) await saveBlob(root, item, parts[i]!, signal)
    }
    done += first.compressed
    progress({bytes: done, message: (missing.length ? 'Verified ' : 'Reused ') + first.name})
  }
  return sources
}
