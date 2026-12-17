// Browser smoke test of the web UI against the real daemon: sign in through
// `exh ui`, edit from the inspector, see a CLI edit arrive live, undo, run a
// palette command and download an export. Needs the character assets and
// Chrome; skips cleanly without them. Run with `vp run test:ui`.
// Nothing it produces is written inside the repository.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {afterAll, beforeAll, test} from 'vite-plus/test'
import {fileURLToPath} from 'node:url'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
const S = `uitest-${process.pid}`
let skip: string | false = false
let browser: any

function exh(args: string[]): Promise<any> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [bin, '--json', ...args], {maxBuffer: 64 << 20}, (error, stdout) => {
      let json: any = null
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
  if (process.env.EXH_SKIP_INTEGRATION) {
    skip = 'EXH_SKIP_INTEGRATION is set'
    return
  }
  try {
    const {checkSetup} = await import('../../src/setup.ts')
    if (!(await checkSetup()).ready) {
      skip = 'character assets are not installed (exh setup)'
      return
    }
    const {launchChrome} = await import('../../src/daemon/engine.ts')
    browser = (await launchChrome()).browser
  } catch (error) {
    skip = `Chrome or setup is not available: ${(error as Error).message.split('\n')[0]}`
  }
})

afterAll(async () => {
  await browser?.close()
  if (!skip) await exh(['session.close', S, '--forget']).catch(() => {})
})

test('the web UI edits, follows the CLI, undoes and exports', {timeout: 600_000}, async t => {
  if (skip) return t.skip(skip)
  await exh(['session.open', S, '--preset', 'asian', '--replace'])
  // `exh ui` builds the UI when needed and hands back a one-time sign-in link.
  const {url} = await exh(['--session', S, 'ui', '--no-open'])
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/#login=[\w-]+&session=/)

  const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true})
  const page = await context.newPage()
  const failures: string[] = []
  page.on('pageerror', (e: Error) => failures.push(e.message))
  await page.goto(url)
  await page.waitForSelector('.viewport-img[src]', {timeout: 60_000})
  assert.ok(!page.url().includes('login='), 'the sign-in code is removed from the address bar')
  const quiet = () => page.waitForFunction(() => !document.querySelector('.topbar-busy'), null, {timeout: 60_000})

  // Inspector edit → journal entry attributed to the web client.
  await page.getByRole('tab', {name: 'Body', exact: true}).click()
  const height = page.getByLabel('Height value', {exact: true})
  await height.fill('160')
  await height.press('Enter')
  await quiet()
  const history = await exh(['--session', S, 'history', '--limit', '1'])
  assert.equal(history.undo[0].command, 'body.set')
  assert.equal(history.undo[0].client, 'web')

  // CLI edit → inspector and activity update without a reload.
  await page.getByRole('tab', {name: 'Hair', exact: true}).click()
  await page.getByRole('radio', {name: 'Short Casual'}).click()
  await quiet()
  const src = await page.locator('.viewport-img').getAttribute('src')
  await exh(['--session', S, 'hair.color', '#6b3b2a'])
  await page.waitForFunction(
    () => [...document.querySelectorAll<HTMLInputElement>('.field-color input.mono')].some(i => i.value === '#6b3b2a'),
    null,
    {timeout: 30_000},
  )
  await page.waitForFunction(
    (before: string) => document.querySelector('.viewport-img')?.getAttribute('src') !== before,
    src,
    {timeout: 30_000},
  )
  assert.match(await page.locator('.act').first().innerText(), /CLI\s+hair\.color/)

  // Undo from the top bar reverts the CLI edit.
  await page.getByRole('button', {name: 'Undo (⌘Z)'}).click()
  await quiet()
  const color = await exh(['--session', S, 'state.get', '--path', 'look.hairColor'])
  assert.notEqual(color.value, '#6b3b2a')

  // Palette: a generated form runs a command.
  await page.getByRole('button', {name: /Commands/}).click()
  await page.getByLabel('Search commands').fill('session.info')
  await page.locator('#cmd-session\\.info').click()
  await page.getByRole('button', {name: 'Run', exact: true}).click()
  await page.waitForSelector('.runner-result')
  assert.match(await page.locator('.runner-result').innerText(), /"revision"/)
  await page.keyboard.press('Escape')

  // Export a measurements CSV (fast, no textures) and download it.
  await page.getByRole('tab', {name: 'Export', exact: true}).click()
  await page.getByRole('radio', {name: /Measurements/}).click()
  await page.getByRole('button', {name: 'Export', exact: true}).click()
  await page.waitForSelector('.export-result', {timeout: 120_000})
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', {name: 'Download'}).click(),
  ])
  const stream = await download.createReadStream()
  let body = ''
  for await (const chunk of stream) body += chunk
  assert.ok(body.split('\n').length > 3, 'the CSV has rows')

  assert.deepEqual(failures, [])
  await context.close()
})
