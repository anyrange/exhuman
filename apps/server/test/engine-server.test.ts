import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {request} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, expect, it} from 'vite-plus/test'
import {type EngineServer, fileBelow, serveEngine} from '../src/daemon/engine-server.ts'

let root: string
let server: EngineServer

/** Sends the path as written: `fetch` would resolve the dots away. */
const send = (path: string, options: {method?: string; host?: string} = {}) =>
  new Promise<{status: number; type: string | undefined; body: string}>((done, fail) => {
    const {port} = new URL(server.url)
    const req = request(
      {host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: {Host: options.host ?? 'localhost'}},
      res => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (body += chunk))
        res.on('end', () => done({status: res.statusCode ?? 0, type: res.headers['content-type'], body}))
      },
    )
    req.on('error', fail)
    req.end()
  })

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'exh-engine-server-'))
  await mkdir(join(root, 'page/assets'), {recursive: true})
  await writeFile(join(root, 'page/index.html'), '<title>engine</title>')
  await writeFile(join(root, 'page/assets/a.js'), 'export {}')
  await writeFile(join(root, 'secret.txt'), 'secret')
  server = await serveEngine(join(root, 'page'), () => {})
})

afterAll(async () => {
  await server.close()
  await rm(root, {recursive: true, force: true})
})

it('keeps paths inside the served folder', () => {
  expect(fileBelow('/srv/page', '/assets/a.js')).toBe('/srv/page/assets/a.js')
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fpage-2/a.js', '/a%00.js', '/%zz'])
    expect(fileBelow('/srv/page', path)).toBeNull()
})

it('serves the built page', async () => {
  expect(await send('/index.html')).toMatchObject({status: 200, type: 'text/html; charset=utf-8'})
  expect(await send('/assets/a.js')).toMatchObject({status: 200, body: 'export {}'})
  expect(await send('/assets/missing.js')).toMatchObject({status: 404})
})

it('refuses other hosts, writes and paths outside the page', async () => {
  expect((await send('/index.html', {host: 'example.com'})).status).toBe(403)
  expect((await send('/index.html', {method: 'POST'})).status).toBe(405)
  expect((await send('/..%2fsecret.txt')).status).toBe(404)
})

it('has no route that installs a package', async () => {
  const {status} = await send('/api/humanoit/packages/character', {method: 'POST'})
  expect(status).toBe(405)
})
