// The web UI in Chrome against the real daemon, at /: sign in through `exh ui`, edit from the
// inspector, see a CLI edit arrive live, undo, run a palette command, see a garment picture,
// download an export, and follow an old /next/ sign-in link. Needs the character assets and Chrome; skips cleanly without
// them. Run with `vp run test:ui`. Nothing it produces is written inside the repository.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import type {Browser, Page} from 'playwright-core'
import {afterAll, beforeAll, test} from 'vite-plus/test'
import {missingRequirement} from '../support/live.ts'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
const S = `uitest-${process.pid}`
let skip: string | false = false
let browser: Browser | undefined

function exh(args: Array<string>): Promise<any> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [bin, '--json', ...args], {maxBuffer: 64 << 20}, (error, stdout) => {
      let json: unknown = null
      try {
        json = JSON.parse(stdout)
      } catch {
        json = {raw: stdout}
      }
      if (error) reject(new Error(`exh ${args.join(' ')} failed: ${JSON.stringify(json)}`))
      else resolve(json)
    })
  })
}

beforeAll(async () => {
  skip = await missingRequirement()
  if (skip) return
  const {launchChrome} = await import('../../src/daemon/engine.ts')
  browser = (await launchChrome()).browser
}, 180_000)

afterAll(async () => {
  await browser?.close()
  if (!skip) await exh(['session.close', S, '--forget']).catch(() => {})
})

/** The journal revision the top bar shows. */
const shownRevision = async (page: Page) =>
  Number(
    (
      await page
        .getByRole('banner')
        .getByText(/^rev \d+$/)
        .innerText()
    ).replace('rev ', ''),
  )

/** Wait until the top bar shows at least `revision` and the viewport has drawn it. */
const drawn = (page: Page, revision: number) =>
  page.waitForFunction(
    (want: number) => {
      const top = [...document.querySelectorAll('header span')].find(e => /^rev \d+$/.test(e.textContent ?? ''))
      const frame = document.querySelector('img[alt^="Character preview at revision"]')?.getAttribute('alt')
      const at = (text: string | null | undefined) => Number(/\d+$/.exec(text ?? '')?.[0] ?? -1)
      return at(top?.textContent) >= want && at(frame) >= at(top?.textContent)
    },
    revision,
    {timeout: 60_000},
  )

test('the web UI at / edits, follows the CLI, undoes and exports', {timeout: 600_000}, async t => {
  if (skip || !browser) return t.skip(skip || 'no browser')
  await exh(['session.open', S, '--preset', 'asian', '--replace'])
  // `exh ui` builds the UI when needed and hands back a one-time sign-in link at /.
  const {url} = await exh(['--session', S, 'ui', '--no-open'])
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/#login=[\w-]+&session=/)
  const origin = new URL(url).origin

  const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true})
  const page = await context.newPage()
  const failures: Array<string> = []
  page.on('pageerror', e => failures.push(e.message))
  await page.goto(url)
  await page.locator('img[alt^="Character preview"]').waitFor({timeout: 60_000})
  assert.ok(!page.url().includes('login='), 'the sign-in code is removed from the address bar')
  assert.equal(new URL(page.url()).pathname, `/s/${S}/body`)

  // Inspector edit → journal entry attributed to the web client.
  const height = page.getByRole('textbox', {name: 'Height value', exact: true})
  await height.fill('160')
  await height.press('Enter')
  await drawn(page, 1)
  const history = await exh(['--session', S, 'history', '--limit', '1'])
  assert.equal(history.undo[0].command, 'body.set')
  assert.match(history.undo[0].client, /^web(\.|$)/)

  // CLI edits → the inspector, the viewport and the activity feed follow without a reload.
  await page.getByRole('navigation', {name: 'Sections'}).getByRole('link', {name: 'Hair', exact: true}).click()
  await page.getByRole('group', {name: 'Studio grooms'}).getByRole('button', {name: 'Short Casual'}).click()
  await page.getByRole('button', {name: 'Short Casual', pressed: true}).waitFor({timeout: 60_000})
  const before = await shownRevision(page)
  await drawn(page, before)
  await exh(['--session', S, 'hair.color', '#6b3b2a'])
  await page.waitForFunction(
    () =>
      (document.querySelector('input[aria-label="Hair color hex"]') as HTMLInputElement | null)?.value === '#6b3b2a',
    null,
    {timeout: 30_000},
  )
  await drawn(page, before + 1)
  const feed = page.getByRole('list', {name: 'Activity'}).getByRole('listitem').first()
  assert.match(await feed.innerText(), /cli[\s\S]*hair\.color/)

  // Undo from the top bar reverts the CLI edit.
  await page.getByRole('button', {name: 'Undo', exact: true}).click()
  await drawn(page, before + 2)
  const color = await exh(['--session', S, 'state.get', '--path', 'look.hairColor'])
  assert.notEqual(color.value, '#6b3b2a')

  // Palette: a generated form runs a command.
  await page.getByRole('button', {name: /Run a command/}).click()
  await page.keyboard.type('session.info')
  await page.getByRole('option', {name: /^session\.info/}).click()
  await page.getByRole('button', {name: 'Run', exact: true}).click()
  const result = page.getByRole('dialog').locator('[data-result]')
  await result.waitFor({timeout: 30_000})
  assert.match(await result.innerText(), /Done in \d+ ms/)
  assert.match(await result.innerText(), new RegExp(S))
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({state: 'detached', timeout: 10_000})

  // Clothing shows the daemon's rendered pictures of garments and outfits.
  await page.getByRole('navigation', {name: 'Sections'}).getByRole('link', {name: 'Clothing', exact: true}).click()
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll<HTMLImageElement>('img[src^="/thumbs/garments/"]')].some(
        image => image.complete && image.naturalWidth > 0,
      ),
    null,
    {timeout: 60_000},
  )

  // Export a measurements CSV (fast, no textures) and download it.
  await page.getByRole('banner').getByRole('button', {name: 'Export', exact: true}).click()
  const dialog = page.getByRole('dialog', {name: /^Export/})
  await dialog.getByRole('button', {name: 'Measurements (CSV)'}).click()
  await dialog.getByRole('button', {name: 'Export', exact: true}).click()
  await dialog.locator('[data-saved-file]').waitFor({timeout: 120_000})
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', {name: /Download/}).click(),
  ])
  let body = ''
  for await (const chunk of await download.createReadStream()) body += chunk
  assert.ok(body.split('\n').length > 3, 'the CSV has rows')

  // An old sign-in link below /next/ still signs in, and lands at /.
  const old = await exh(['--session', S, 'ui', '--no-open'])
  const second = await browser.newContext({viewport: {width: 1280, height: 800}})
  const tab = await second.newPage()
  tab.on('pageerror', e => failures.push(e.message))
  await tab.goto(old.url.replace(`${origin}/#`, `${origin}/next/#`))
  await tab.locator('img[alt^="Character preview"]').waitFor({timeout: 60_000})
  assert.equal(new URL(tab.url()).pathname, `/s/${S}/body`)
  await second.close()

  assert.deepEqual(failures, [])
  await context.close()
})
