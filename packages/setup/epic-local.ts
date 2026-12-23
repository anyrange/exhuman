// The files the engine page reads. Only exact paths on its own server: no directory mount, listing,
// file name from a query, cross-origin access or copy in a build.
import {createHash} from 'node:crypto'
import {readFile, realpath, stat} from 'node:fs/promises'
import {extname, join} from 'node:path'
import type {AssetRoots} from './asset-roots.ts'
import {bodyDetail} from './body-detail.ts'
import sources from './body-sources.json' with {type: 'json'}
import {loadTables} from './epic-data.ts'
import groomCatalog from './epic-grooms.json' with {type: 'json'}
import runtime from './epic-runtime.json' with {type: 'json'}
import {type Handler, isLocalRequest, privateHeaders} from './local-request.ts'
import {addonPaths} from './package-catalog.ts'
import {readMountedFile} from './package-store.ts'

interface Answer {
  type: string
  bytes: Uint8Array
}

const cuts = Object.keys(groomCatalog)
const groomKey = (cut: string, extension: string) => 'epic/grooms/' + cut + '.' + extension
const allowed = new Set([...runtime, ...cuts.flatMap(cut => [groomKey(cut, 'bin'), groomKey(cut, 'jpg')])])
const mime: Readonly<Record<string, string>> = {'.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp'}

const binary = (bytes: Uint8Array): Answer => ({type: 'application/octet-stream', bytes})
const json = (data: unknown): Answer => ({type: 'application/json', bytes: Buffer.from(JSON.stringify(data))})

async function packPath(pack: string, folder: string, name: string) {
  const path = join(await realpath(pack), folder, name)
  if ((await realpath(path)) !== path || !(await stat(path)).isFile()) throw Error('Missing private file')
  return path
}

async function installedCuts(roots: AssetRoots) {
  const installed = await Promise.all(
    cuts.map(cut =>
      readMountedFile('Runtime/' + groomKey(cut, 'bin'), roots).then(
        () => true,
        () => false,
      ),
    ),
  )
  return cuts.filter((_, i) => installed[i])
}

async function athleticBody({pack}: AssetRoots) {
  const bytes = await readFile(await packPath(pack, 'BodySources', 'Athletic.body'))
  if (createHash('sha256').update(bytes).digest('hex') !== sources.athletic) throw Error('Unexpected body archive')
  return bytes
}

const surface = async ({pack}: AssetRoots, index: number) =>
  binary(await bodyDetail(await packPath(pack, 'Skin', 'surface-' + index + '-2048.bin'), index))

/** The answers that are made rather than read, by their paths. */
const routes = new Map<string, (roots: AssetRoots) => Promise<Answer>>([
  ['/api/exh/epic-tables', async roots => json(loadTables(roots))],
  ['/api/exh/grooms', async roots => json(await installedCuts(roots))],
  ['/api/exh/athletic-body', async roots => binary(await athleticBody(roots))],
  ['/api/exh/body-detail', roots => surface(roots, 2)],
  ...sources.textures.map(
    (_, index) => ['/api/exh/body-detail/' + index, (roots: AssetRoots) => surface(roots, index)] as const,
  ),
])

/** What answers a path, or undefined for one this server does not know. */
function routeFor(path: string) {
  const route = routes.get(path)
  if (route) return route
  const name = path.slice(1)
  const key = addonPaths.get(name) ?? (path.startsWith('/') && allowed.has(name) ? 'Runtime/' + name : undefined)
  if (key === undefined) return undefined
  return async (roots: AssetRoots): Promise<Answer> => ({
    type: mime[extname(path)] ?? 'application/octet-stream',
    bytes: await readMountedFile(key, roots),
  })
}

export function epicRoutes(roots: AssetRoots): Handler {
  return async (req, res, next) => {
    const answer = routeFor((req.url ?? '').split('?')[0] ?? '')
    if (!answer) return next()
    privateHeaders(res)
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !isLocalRequest(req)) {
      res.writeHead(403)
      return res.end()
    }
    try {
      const {type, bytes} = await answer(roots)
      res.writeHead(200, {'Content-Type': type, 'Content-Length': bytes.length})
      return res.end(req.method === 'HEAD' ? undefined : bytes)
    } catch {
      res.writeHead(404)
      return res.end('Private character data unavailable')
    }
  }
}
