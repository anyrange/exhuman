// Rendered pictures of the garments and outfits, for the web UI's Clothing library. They came with
// the Humanoit import (packages/engine/public/thumbs/garments, MIT) and are not made from the
// installed character, so they need no assets. `catalog.list` names each row's picture; this
// serves them at the UI's origin under the same rule as its other static files: no auth, GET or
// HEAD only, and only names that cannot leave the folder.
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {join} from 'node:path'
import {engineRoot} from '../paths.ts'

export const THUMBS_PATH = '/thumbs/garments/'
export const garmentThumbs = join(engineRoot, 'public', 'thumbs', 'garments')

// `boots.webp`, `boots-side.webp`, `look-1.webp`: a letter or digit first, no dots, slashes or
// backslashes, so a name can only ever be a file directly in the folder.
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.webp$/

/** The file name a thumbnail path asks for, null for a name that cannot be one; throws URIError on a broken escape. */
export function thumbName(pathname: string): string | null {
  const name = decodeURIComponent(pathname.slice(THUMBS_PATH.length))
  return NAME.test(name) ? name : null
}

const plain = (res: ServerResponse, status: number, text: string) => {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(text)
}

/** Serve a garment or outfit picture. Returns false for any path that is not one, so the caller goes on. */
export async function serveThumb(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  dir = garmentThumbs,
): Promise<boolean> {
  if (!pathname.startsWith(THUMBS_PATH) || (req.method !== 'GET' && req.method !== 'HEAD')) return false
  let name: string | null
  try {
    name = thumbName(pathname)
  } catch (error) {
    if (!(error instanceof URIError)) throw error
    plain(res, 400, 'Bad request: the path has a malformed percent escape.')
    return true
  }
  const file = name === null ? null : join(dir, name)
  const info = file === null ? null : await stat(file).catch(() => null)
  if (file === null || !info?.isFile()) {
    plain(res, 404, 'No such picture.')
    return true
  }
  const etag = `W/"${info.size.toString(36)}-${Math.trunc(info.mtimeMs).toString(36)}"`
  const headers = {
    ETag: etag,
    // Not hashed names: keep them a day, then ask again with the ETag.
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  }
  if (req.headers['if-none-match']?.split(',').some(tag => tag.trim() === etag)) {
    res.writeHead(304, headers)
    res.end()
    return true
  }
  res.writeHead(200, {...headers, 'Content-Type': 'image/webp', 'Content-Length': info.size})
  if (req.method === 'HEAD') res.end()
  else createReadStream(file).pipe(res)
  return true
}
