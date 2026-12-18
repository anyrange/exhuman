// Web UI login: one-time codes and signed same-origin cookies (daemon/ui.ts).
import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, test} from 'vite-plus/test'

let home = ''
let ui: typeof import('../src/daemon/ui.ts')

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'exh-ui-'))
  process.env.EXH_HOME = home
  ui = await import('../src/daemon/ui.ts')
})
afterAll(() => rm(home, {recursive: true, force: true}))

const request = (headers: Record<string, string>) => ({headers}) as any

test('login codes work once', () => {
  const {code} = ui.issueCode()
  assert.equal(ui.redeemCode(code), true)
  assert.equal(ui.redeemCode(code), false)
  assert.equal(ui.redeemCode('made-up'), false)
  assert.equal(ui.redeemCode(undefined), false)
})

test('signed cookies authorize same-origin requests only', async () => {
  const header = await ui.sessionCookie(5880)
  assert.match(header, /HttpOnly; SameSite=Strict/)
  const cookie = header.split(';')[0]!
  const host = '127.0.0.1:5880'
  assert.equal(await ui.cookieAuthorized(request({host, cookie, 'sec-fetch-site': 'same-origin'}), 5880), true)
  assert.equal(await ui.cookieAuthorized(request({host, cookie, origin: 'http://127.0.0.1:5880'}), 5880), true)
  assert.equal(
    await ui.cookieAuthorized(request({host, cookie, 'sec-fetch-site': 'same-site'}), 5880),
    false,
    'another local port',
  )
  assert.equal(await ui.cookieAuthorized(request({host, cookie, origin: 'http://localhost:3000'}), 5880), false)
  assert.equal(
    await ui.cookieAuthorized(
      request({host, cookie: cookie.replace('exh_ui_5880', 'exh_ui_5881'), 'sec-fetch-site': 'same-origin'}),
      5881,
    ),
    false,
  )
  const forged = cookie.slice(0, -4) + 'AAAA'
  assert.equal(await ui.cookieAuthorized(request({host, cookie: forged, 'sec-fetch-site': 'same-origin'}), 5880), false)
})

// Whether or not the UI is built here: 503 is the page that says how to build it.
const ask = async (pathname: string, method = 'HEAD', search = '') => {
  let status = 0
  let headers: Record<string, unknown> = {}
  const res = {
    writeHead: (code: number, values: Record<string, unknown> = {}) => {
      status = code
      headers = values
    },
    end: () => {},
  } as any
  const served = await ui.serveUi({method, headers: {}} as any, res, pathname, search)
  return {served, status, type: headers['Content-Type'], cache: headers['Cache-Control'], location: headers.Location}
}

test('the UI lives at / and never serves a file outside its build', async () => {
  for (const page of ['/', '/index.html', '/s', '/s/hero', '/s/hero/hair']) {
    const answer = await ask(page)
    assert.equal(answer.served, true, page)
    assert.ok([200, 503].includes(answer.status), page)
    assert.match(String(answer.type), /^text\/html/, page)
    assert.equal(answer.cache, 'no-store', page)
  }
  for (const other of [
    '/assets/missing.js',
    '/assets/..%2f..%2fpackage.json',
    '/assets/..%2f..%2f..%2fserver%2fpackage.json',
    '/package.json',
    '/sessions',
    '/v1/health',
    '/v1/rpc',
  ])
    assert.equal((await ask(other)).served, false, other)
  assert.equal((await ask('/', 'POST')).served, false)
})

test('the old addresses below /next/ redirect to the same place at /, for one release', async () => {
  const moves: Array<[string, string, string]> = [
    ['/next', '', '/'],
    ['/next/', '', '/'],
    ['/next/s/hero/hair', '', '/s/hero/hair'],
    ['/next/', '?backend=socket', '/?backend=socket'],
    ['/next/assets/index-abc.js', '', '/assets/index-abc.js'],
  ]
  for (const [pathname, search, location] of moves) {
    const answer = await ask(pathname, 'GET', search)
    assert.equal(answer.served, true, pathname)
    assert.equal(answer.status, 307, pathname)
    assert.equal(answer.location, location, pathname)
    assert.equal(answer.cache, 'no-store', pathname)
  }
  // Never to another host: `//host` and `/\host` are other hosts to a browser.
  for (const pathname of ['/next//evil.example', '/next/\\evil.example', '/next/\\/evil.example', '/next///'])
    assert.match(String((await ask(pathname, 'GET')).location), /^\/(?![/\\])/, pathname)
  assert.equal(ui.movedFromNext('/next//evil.example/x'), '/evil.example/x')
  for (const other of ['/nextdoor', '/s/next', '/v1/next']) assert.equal(ui.movedFromNext(other), null, other)
  assert.equal((await ask('/next/', 'POST')).served, false)
})

test('a path with a broken percent escape is a bad request, not a server error', async () => {
  for (const pathname of ['/assets/%E0%A4%A.js']) {
    let status = 0
    const res = {writeHead: (code: number) => (status = code), end: () => {}} as any
    assert.equal(await ui.serveUi({method: 'GET', headers: {}} as any, res, pathname), true, pathname)
    assert.equal(status, 400, pathname)
  }
})
