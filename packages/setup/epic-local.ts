import {readFile, realpath, stat} from 'node:fs/promises'
import {join, extname} from 'node:path'
import runtime from './epic-runtime.json' with {type: 'json'}
import {epicRoot} from './epic-paths.ts'
import {addonPaths} from './package-catalog.ts'
import {readMountedFile} from './package-store.ts'
import {loadTables} from './epic-data.ts'
import {bodyDetail} from './body-detail.ts'
import {createHash} from 'node:crypto'
import sources from './body-sources.json' with {type: 'json'}
import groomCatalog from './epic-grooms.json' with {type: 'json'}
import type {IncomingMessage, ServerResponse} from 'node:http'
import type {TLSSocket} from 'node:tls'

const allowed = new Set(runtime.map(key => '/' + key))
const groomList = '/api/exh/grooms'
const groomFiles = Object.entries(groomCatalog).map(([cut]) => {
  const files = ['bin', 'jpg'].map(ext => 'epic/grooms/' + cut + '.' + ext)
  for (const key of files) allowed.add('/' + key)
  return {cut, files}
})
const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const mime = {'.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp'}
const manifest = '/api/exh/epic-tables'
const detail = '/api/exh/body-detail'
const athletic = '/api/exh/athletic-body'
const textures = new Map(sources.textures.map((_, i) => [detail + '/' + i, i]))
textures.set(detail, 2)

async function fileFor(key: string, folder = 'Runtime') {
  const path = join(await realpath(epicRoot), folder, key)
  if ((await realpath(path)) !== path || !(await stat(path)).isFile()) throw Error('Missing private file')
  return path
}

// Only exact local paths on the engine page's server. No public directory mount,
// listing, absolute filename query, cross-origin access or on-disk build copy.
export async function epicRequest(req: IncomingMessage, res: ServerResponse, next: () => unknown) {
  const path = req.url!.split('?')[0]!
  if (
    path !== manifest &&
    path !== athletic &&
    path !== groomList &&
    !textures.has(path) &&
    !allowed.has(path) &&
    !addonPaths.has(path.slice(1))
  )
    return next()
  const {host, origin} = req.headers
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (
    !['GET', 'HEAD'].includes(req.method!) ||
    !local.has(req.socket.remoteAddress!) ||
    !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host!) ||
    (origin && origin !== ((req.socket as TLSSocket).encrypted ? 'https://' : 'http://') + host) ||
    (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
  ) {
    res.writeHead(403)
    return res.end()
  }
  try {
    let bytes: Uint8Array, type: string
    if (path === manifest) {
      bytes = Buffer.from(JSON.stringify(loadTables()))
      type = 'application/json'
    } else if (path === groomList) {
      const installed = await Promise.all(
        groomFiles.map(async ({cut, files}) => {
          try {
            await readMountedFile('Runtime/' + files[0]!)
            return cut
          } catch {
            return null
          }
        }),
      )
      bytes = Buffer.from(JSON.stringify(installed.filter(Boolean)))
      type = 'application/json'
    } else if (path === athletic) {
      bytes = await readFile(await fileFor('Athletic.body', 'BodySources'))
      if (createHash('sha256').update(bytes).digest('hex') !== sources.athletic) throw Error('Unexpected body archive')
      type = 'application/octet-stream'
    } else if (textures.has(path)) {
      const index = textures.get(path)!
      bytes = await bodyDetail(await fileFor('surface-' + index + '-2048.bin', 'Skin'), index)
      type = 'application/octet-stream'
    } else {
      bytes = await readMountedFile(addonPaths.get(path.slice(1)) ?? 'Runtime/' + path.slice(1))
      type = (mime as Record<string, string>)[extname(path)] || 'application/octet-stream'
    }
    res.writeHead(200, {'Content-Type': type, 'Content-Length': bytes.length})
    return res.end(req.method === 'HEAD' ? undefined : bytes)
  } catch {
    res.writeHead(404)
    return res.end('Private character data unavailable')
  }
}
