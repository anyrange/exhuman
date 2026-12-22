// The garment and outfit pictures (daemon/thumbs.ts), and the names catalog.list gives them. The
// pictures are tracked in Git, so this needs neither the assets nor Chrome.
import type {Server} from 'node:http'
import type {AddressInfo} from 'node:net'
import {mkdtemp, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test'
import {garmentPicture, lookPicture} from '../../../packages/engine/src/commands/pictures.ts'
import {nightLooks, nightPresets} from '../../../packages/engine/src/content/night.ts'
import {Manager} from '../src/daemon/manager.ts'
import {startServer} from '../src/daemon/server.ts'
import {garmentThumbs, serveThumb, thumbName} from '../src/daemon/thumbs.ts'

const TOKEN = 'a-token-only-the-tests-know'
let home = ''
let server: Server
let port = 0

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-thumbs-'))
  process.env.EXH_HOME = home
  server = await startServer(new Manager(() => {}), TOKEN, 0)
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise(closed => server.close(closed))
  await rm(home, {recursive: true, force: true})
})

const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  fetch(`http://127.0.0.1:${port}${path}`, {method, headers})

describe('GET /thumbs/garments/<name>.webp', () => {
  it('serves a picture without credentials, as a WebP with a validator', async () => {
    const answer = await get('/thumbs/garments/boots.webp')
    expect(answer.status).toBe(200)
    expect(answer.headers.get('content-type')).toBe('image/webp')
    expect(answer.headers.get('cache-control')).toMatch(/max-age=\d+/)
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    const bytes = new Uint8Array(await answer.arrayBuffer())
    expect(new TextDecoder().decode(bytes.subarray(8, 12))).toBe('WEBP')
    expect(Number(answer.headers.get('content-length'))).toBe(bytes.length)
    const etag = answer.headers.get('etag') ?? ''
    expect(etag).not.toBe('')
    const again = await get('/thumbs/garments/boots.webp', {'if-none-match': etag})
    expect(again.status).toBe(304)
    expect(await again.text()).toBe('')
    const head = await get('/thumbs/garments/look-1.webp', {}, 'HEAD')
    expect(head.status).toBe(200)
    expect(head.headers.get('content-type')).toBe('image/webp')
  })

  it('answers 404 for a picture that is not there and for names that are not pictures', async () => {
    for (const path of [
      '/thumbs/garments/nothing.webp',
      '/thumbs/garments/boots.png',
      '/thumbs/garments/.webp',
      '/thumbs/garments/',
      '/thumbs/garments/boots.webp.webp',
      '/thumbs/garments/..%2f..%2fpackage.json',
      '/thumbs/garments/..%2f..%2f..%2f..%2fREADME.webp',
      '/thumbs/garments/%2e%2e%5cboots.webp',
      '/thumbs/garments/sub%2fboots.webp',
      '/thumbs/garments/boots%00.webp',
    ]) {
      const answer = await get(path)
      expect(answer.status, path).toBe(404)
      expect(answer.headers.get('content-type'), path).toMatch(/^text\/plain/)
    }
  })

  it('answers 400 for a broken percent escape', async () => {
    const answer = await get('/thumbs/garments/%E0%A4%A.webp')
    expect(answer.status).toBe(400)
  })

  it('keeps the daemon rules for hosts and origins', async () => {
    // fetch cannot set Host; ask the handler the way a DNS-rebinding page would.
    const {request} = await import('node:http')
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({port, path: '/thumbs/garments/boots.webp', headers: {host: 'evil.example'}}, res => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
    expect(status).toBe(401)
    expect((await get('/thumbs/garments/boots.webp', {origin: 'https://example.com'})).status).toBe(401)
  })

  it('only takes GET and HEAD, and leaves other paths to the rest of the daemon', async () => {
    const res = {writeHead: () => res, end: () => {}} as never
    expect(await serveThumb({method: 'POST', headers: {}} as never, res, '/thumbs/garments/boots.webp')).toBe(false)
    expect(await serveThumb({method: 'GET', headers: {}} as never, res, '/thumbs/hair/boots.webp')).toBe(false)
    expect(thumbName('/thumbs/garments/look-6-side.webp')).toBe('look-6-side.webp')
    expect(thumbName('/thumbs/garments/..%2fboots.webp')).toBeNull()
    expect(() => thumbName('/thumbs/garments/%E0%A4%A.webp')).toThrow(URIError)
  })
})

describe('catalog.list pictures', () => {
  const presets = [
    ...nightPresets,
    {id: 'pleats', type: 'skirt'},
    {id: 'silverRing', type: 'silverRing'},
    {id: 'packRing', type: 'accessory'},
    {id: 'plainTee', type: 'tee'},
  ]

  it('names garments by id with a slot, by type without, and none for pack accessories', () => {
    const byId = new Map(presets.map(preset => [preset.id, garmentPicture(preset)]))
    expect(byId.get('plaidInk')).toBe('/thumbs/garments/plaidInk.webp')
    expect(byId.get('pleats')).toBe('/thumbs/garments/skirt.webp')
    expect(byId.get('silverRing')).toBe('/thumbs/garments/silverRing.webp')
    expect(byId.get('packRing')).toBeNull()
    expect(byId.get('plainTee')).toBeNull()
  })

  it('has a picture in the folder for every garment and look it names', async () => {
    const files = new Set(await readdir(garmentThumbs))
    for (const picture of [...presets.map(garmentPicture), ...nightLooks.map(lookPicture)]) {
      if (picture === null) continue
      expect(picture).toMatch(/^\/thumbs\/garments\//)
      expect(files.has(thumbName(picture) ?? ''), picture).toBe(true)
    }
    expect(nightLooks.map(lookPicture)).toEqual(nightLooks.map(look => `/thumbs/garments/look-${look.ref}.webp`))
  })
})
