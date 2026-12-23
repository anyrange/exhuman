// `exh run character.js` end to end, and that a declared character comes back as it was written.
// Needs the character assets and Chrome; skips cleanly without them. Run with `vp run test:exh`.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll, beforeAll, test} from 'vite-plus/test'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
let skip: string | false = false
let dir = ''

const exh = (...args: Array<string>): Promise<any> => call('--session', 'hero', ...args)
const call = (...args: Array<string>): Promise<any> =>
  new Promise((resolve, reject) => {
    execFile(process.execPath, [bin, '--json', ...args], {cwd: dir}, (_error, stdout) => {
      try {
        resolve(JSON.parse(stdout))
      } catch {
        reject(new Error(`exh ${args.join(' ')} answered ${stdout}`))
      }
    })
  })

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
    const {launchChrome} = await import('../../src/daemon/chrome.ts')
    const {browser} = await launchChrome()
    await browser.close()
  } catch (error) {
    skip = `Chrome or setup is not available: ${(error as Error).message.split('\n')[0]}`
    return
  }
  dir = await mkdtemp(join(tmpdir(), 'exh-script-'))
})

afterAll(async () => {
  if (dir) await rm(dir, {recursive: true, force: true})
})

// Something in every section, with both sides, regions and values that have to survive a round trip.
const SCRIPT = `
character({
  preset: 'neutral',
  name: 'Script',
  body: {height: 180, waist: args.waist, breasts: {size: 5, left: {lift: 10}}},
  face: {noseLength: 12, browInnerY: 10, left: {apple: 20}, smooth: {chin: 30}},
  skin: {tone: 5, finish: 'Dewy', skinFreckles: 30},
  eyes: {eyeColor: '#3b6a8a', left: {eyePupil: 50}},
  brows: {density: 80},
  lashes: {shape: 'LongCurl'},
  lips: {lipTint: 30},
  makeup: {Lips: {Type: 'Natural', Color: '#8a2b35', Opacity: 0.6}, Foundation: {Color: '#d0a080'}},
  hair: {style: 'bob', color: '#3b2417', rootColor: '#111111', groom: {length: 90}, fringe: {length: 80}},
  beard: {style: 'goatee', length: 9},
  stubble: {amount: 20},
  outfit: [
    {garment: 'plainTee', color: '#224466', fabric: 'wool', fit: {ease: 10}, regions: {sleeves: '#ffffff'}},
    'trousers',
    {garment: 'buttonClip', side: 'left'},
    {garment: 'buttonClip', side: 'right'},
  ],
  pose: {pose: 'relaxed', amount: 90, joints: {head: [0, 10, 0]}},
  hands: {preset: 'point', polish: '#b3123a', nails: {length: 4}, left: {grip: 20}},
  feet: {polish: '#112233'},
  expression: {preset: 'smile', gaze: [0.2, 0]},
  scene: {light: 'daylight', backdrop: '#202020', exposure: 0.2},
})
log(typeof process)
`

test('makes a character from nothing, once, and gives it back as a script', async t => {
  if (skip) return t.skip(skip)
  await writeFile(join(dir, 'hero.js'), SCRIPT)
  const run = ['run', 'hero.js', '--args', '{"waist":80}']
  const first = await exh(...run, '--views', 'front', '--size', '256', '--out', '.', '--save', 'hero.exhuman')
  assert.ok(first.opened && first.changes.length > 20, JSON.stringify(first))
  assert.deepEqual(first.log, ['undefined'])
  assert.equal(first.revision, 1)
  assert.equal(first.sheet.height > 256, true)
  assert.ok((await stat(join(dir, 'hero.png'))).size > 1000 && (await stat(join(dir, 'hero.exhuman'))).size > 1000)

  const again = await exh(...run)
  assert.deepEqual([again.changes, again.revision, again.notes], [[], 1, undefined], JSON.stringify(again))

  const written = await exh('character.get', '--out', 'copy.js')
  assert.equal(written.notes, undefined)
  const same = await exh('run', 'copy.js')
  assert.deepEqual([same.changes, same.notes], [[], undefined], JSON.stringify(same))
  // From nothing the copy makes the same character.
  const {character} = await exh('character.get')
  await exh('run', 'copy.js', '--fresh', '--preset', 'neutral')
  assert.deepEqual((await exh('character.get')).character, character)
}, 300_000)

test('an error leaves the character as it was', async t => {
  if (skip) return t.skip(skip)
  const before = await exh('character.get')
  await writeFile(join(dir, 'broken.js'), `character({body: {waist: 90}, outfit: []})\nhair.set('no such style')\n`)
  const {error} = await exh('run', 'broken.js')
  assert.match(error.message, /^broken\.js:2:\d+ hair\.set: /)
  assert.deepEqual(await exh('character.get'), before)
}, 120_000)

test('commands without a session name go on with the character that a run made', async t => {
  if (skip) return t.skip(skip)
  assert.equal((await call('session.info')).error.code, 'no_session')
  await writeFile(join(dir, 'short.js'), "character({preset: 'neutral', name: 'Short', pose: 'relaxed'})")
  assert.equal((await call('run', 'short.js')).session, 'default')
  assert.equal((await call('session.info')).name, 'default')
}, 300_000)
