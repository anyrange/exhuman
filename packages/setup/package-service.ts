import {mkdir, mkdtemp, readFile, writeFile, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {modelRoot, readMountedModel, validate} from './package-store.ts'
import files from './pack-files.json' with {type: 'json'}
import {managed} from './package-catalog.ts'
import {downloadVerified} from './package-download.ts'
import {characterBase} from './character-catalog.ts'
import {inspectCharacter} from './character-install.ts'
import type {IncomingMessage, ServerResponse} from 'node:http'
import type {TLSSocket} from 'node:tls'
import type {PackFile} from './types.ts'

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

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
    validate(bytes, (files as Record<string, PackFile>)[item.key]!)
    const path = join(temp, item.path)
    await writeFile(path, bytes, {flag: 'wx', mode: 0o600, signal})
    signal.throwIfAborted()
    await rename(path, target)
  } finally {
    await rm(temp, {recursive: true, force: true})
  }
}

// Which character files are installed. Read only: nothing on this server can
// download a package or accept its terms.
export function packageHandler({root = modelRoot, pack}: {root?: string; pack?: string | undefined} = {}) {
  return async function handle(req: IncomingMessage, res: ServerResponse, next: () => unknown) {
    if (req.url !== characterBase) return next()
    const {host, origin} = req.headers
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const json = (status: number, data: unknown) =>
      res.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(data))
    const expected = ((req.socket as TLSSocket).encrypted ? 'https://' : 'http://') + host
    if (
      !loopback.has(req.socket.remoteAddress!) ||
      !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host!) ||
      (origin !== undefined && origin !== expected) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return json(403, {error: 'Local requests only.'})
    if (req.method !== 'GET') return json(405, {error: 'Unsupported method.'})
    const job = new AbortController()
    res.once('close', () => job.abort())
    try {
      return json(200, await inspectCharacter(pack, root, job.signal))
    } catch {
      if (!res.destroyed) return json(500, {error: 'Could not verify character files.'})
    }
  }
}
// Install one optional package. Used by `exh setup --optional` after the user accepted the terms.
export async function installManaged(
  id: string,
  {
    root = modelRoot,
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
    return await readMountedModel(id, undefined, root)
  } catch {}
  await mkdir(root, {recursive: true, mode: 0o700})
  await install(id, root, download, progress, signal)
  return readMountedModel(id, undefined, root)
}
