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
