// Which character files are installed. Read only: nothing on this server can download a package or
// accept its terms.
import type {AssetRoots} from './asset-roots.ts'
import {characterBase} from './character-catalog.ts'
import {type Handler, isLocalRequest, privateHeaders} from './local-request.ts'
import {inspectPackages} from './package-store.ts'

export function characterRoute(roots: AssetRoots): Handler {
  return async (req, res, next) => {
    if (req.url !== characterBase) return next()
    privateHeaders(res)
    const json = (status: number, data: unknown) =>
      res.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(data))
    if (!isLocalRequest(req)) return json(403, {error: 'Local requests only.'})
    if (req.method !== 'GET') return json(405, {error: 'Unsupported method.'})
    const job = new AbortController()
    res.once('close', () => job.abort())
    try {
      return json(200, await inspectPackages(roots, job.signal))
    } catch {
      if (!res.destroyed) return json(500, {error: 'Could not verify character files.'})
    }
  }
}
