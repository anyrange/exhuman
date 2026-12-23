import {mkdir, mkdtemp, readFile, writeFile, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {modelRoot, readMountedModel, validate} from './package-store.mjs'
import files from './pack-files.json' with {type: 'json'}
import {managed} from './package-catalog.mjs'
import {downloadVerified} from './package-download.mjs'
import {characterBase} from './character-catalog.mjs'
import {inspectCharacter} from './character-install.mjs'

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// Keep generated files separate from user-selected packs. Conversion runs
// only after review, in a private staging directory on the same volume.
async function install(id, root, download, progress, signal) {
  const item = managed[id],
    target = join(root, item.path)
  if (!item.key) return download(target, item, progress, signal)
  const {convertLips, convertAtlas} = await import('./package-convert.mjs')
  const temp = await mkdtemp(join(root, '.prepare-'))
  try {
    let bytes
    if (id === 'anatomy') bytes = await convertAtlas({progress, signal})
    else if (id === 'lips') {
      const archive = join(temp, 'source.zip')
      await download(archive, item, progress, signal)
      bytes = convertLips(await readFile(archive))
    } else throw Error('Unknown converter.')
    validate(bytes, files[item.key])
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
export function packageHandler({root = modelRoot, pack} = {}) {
  return async function handle(req, res, next) {
    if (req.url !== characterBase) return next()
    const {host, origin} = req.headers
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const json = (status, data) => res.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(data))
    const expected = (req.socket.encrypted ? 'https://' : 'http://') + host
    if (
      !loopback.has(req.socket.remoteAddress) ||
      !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) ||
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
  id,
  {root = modelRoot, download = downloadVerified, progress = () => {}, signal = new AbortController().signal} = {},
) {
  if (!Object.hasOwn(managed, id)) throw Error('Unknown package.')
  try {
    return await readMountedModel(id, undefined, root)
  } catch {}
  await mkdir(root, {recursive: true, mode: 0o700})
  await install(id, root, download, progress, signal)
  return readMountedModel(id, undefined, root)
}
