// Renders a character with known measurements, matches a fresh one to the pictures and compares the two.
// Needs the assets and Chrome; skips cleanly without. The pictures go to the OS temp folder.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {afterAll, beforeAll, test} from 'vite-plus/test'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
let skip: string | false = false
let dir = ''

interface Answer {
  readonly code: number
  readonly json: Record<string, unknown>
}

const exh = (...args: string[]) =>
  new Promise<Answer>(resolve => {
    execFile(process.execPath, [bin, '--json', ...args], {maxBuffer: 64 << 20, cwd: dir}, (error, stdout) => {
      let json: Record<string, unknown> = {raw: stdout}
      try {
        json = JSON.parse(stdout) as Record<string, unknown>
      } catch {
        // The raw text says what went wrong.
      }
      resolve({code: error ? 1 : 0, json})
    })
  })

async function ok(...args: string[]) {
  const {code, json} = await exh(...args)
  assert.equal(code, 0, `exh ${args.join(' ')} failed: ${JSON.stringify(json)}`)
  return json
}

/** Every `{key, value}` in the answer of body.params. */
async function measurements(session: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  const walk = (value: unknown) => {
    if (typeof value !== 'object' || value === null) return
    if ('key' in value && 'value' in value && typeof value.key === 'string' && typeof value.value === 'number')
      out[value.key] = value.value
    for (const inner of Object.values(value)) walk(inner)
  }
  walk(await ok('-s', session, 'body.params'))
  return out
}

const hashOf = async (session: string) => (await ok('-s', session, 'session.info')).stateHash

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
    skip = `Chrome is not available: ${(error as Error).message.split('\n')[0]}`
    return
  }
  dir = await mkdtemp(join(tmpdir(), 'exh-match-'))
})

afterAll(async () => {
  if (dir) await rm(dir, {recursive: true, force: true})
})

test('finds the measurements of a known character in its pictures, as one undo step', async t => {
  if (skip) return t.skip(skip)
  await ok('session.open', 'known')
  await ok(
    '-s',
    'known',
    'body.set',
    'height=172',
    'chest=94',
    'waist=74',
    'hip=103',
    'thigh=59',
    'calf=37',
    '--force',
    'true',
  )
  const views = ['front', 'left', 'back'] as const
  for (const view of views)
    await ok('-s', 'known', 'render', view, '--width', '600', '--height', '800', '--out', join(dir, `${view}.png`))
  await ok('-s', 'known', 'render', 'face', '--width', '700', '--height', '700', '--out', join(dir, 'face.png'))

  await ok('session.open', 'fresh')
  const [wanted, start, untouched] = [await measurements('known'), await measurements('fresh'), await hashOf('fresh')]
  const pictures = [...views, 'face'].flatMap(view => [`--${view}`, join(dir, `${view}.png`)])
  const found = await ok('-s', 'fresh', 'match', ...pictures, '--height', '172', '--out', join(dir, 'sheet.png'))
  const got = await measurements('fresh')

  for (const key of ['chest', 'waist', 'high-hip', 'hip', 'thigh', 'calf', 'inseam']) {
    const off = (values: Record<string, number>) => Math.abs(values[key]! / wanted[key]! - 1)
    assert.ok(off(got) < 0.05, `${key}: ${got[key]} instead of ${wanted[key]}, from ${start[key]}`)
  }
  const [before, after] = found.score as [number, number]
  assert.ok(after > before && after > 0.9, `score ${before} -> ${after}`)
  assert.deepEqual([...(await readFile(join(dir, 'sheet.png'))).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])

  await ok('-s', 'fresh', 'undo')
  assert.equal(await hashOf('fresh'), untouched)
}, 240_000)

test('a picture without a person leaves the character alone and says why', async t => {
  if (skip) return t.skip(skip)
  await ok('session.open', 'alone')
  const before = await hashOf('alone')
  await writeFile(join(dir, 'text.png'), 'no picture')
  const {code, json} = await exh('-s', 'alone', 'match', join(dir, 'text.png'))
  assert.equal(code, 1)
  assert.match(JSON.stringify(json), /not a picture/)
  assert.equal(await hashOf('alone'), before)
}, 120_000)

test('takes the skin from a portrait as one step, keeps it in a script, and refuses a picture without a face', async t => {
  if (skip) return t.skip(skip)
  const face = join(dir, 'moles.png')
  await ok('session.open', 'spotted')
  await ok('-s', 'spotted', 'skin.set', '--marks', '[{"x":-38,"y":-32,"size":4,"depth":90}]')
  await ok('-s', 'spotted', 'render', 'face', '--width', '900', '--height', '900', '--out', face)

  await ok('session.open', 'plain')
  const untouched = await hashOf('plain')
  const {photo} = await ok('-s', 'plain', 'skin.photo', face)
  assert.deepEqual(photo, {from: [face], strength: 100})
  const worn = await hashOf('plain')
  assert.notEqual(worn, untouched)
  await writeFile(join(dir, 'plain.js'), `character({skin: {photo: 'moles.png'}})`)
  await ok('-s', 'plain', 'run', join(dir, 'plain.js'))
  assert.equal(await hashOf('plain'), worn)

  const back = join(dir, 'nobody.png')
  await ok('-s', 'spotted', 'render', 'back', '--width', '600', '--height', '800', '--out', back)
  const {code, json} = await exh('-s', 'plain', 'skin.photo', back)
  assert.equal(code, 1, JSON.stringify(json))
  assert.equal(await hashOf('plain'), worn)
  await ok('-s', 'plain', 'undo')
  assert.equal(await hashOf('plain'), untouched)
}, 240_000)

test('sculpts a face after a portrait, keeps it through a script and a project, and takes it off again', async t => {
  if (skip) return t.skip(skip)
  const face = join(dir, 'somebody.png')
  await ok('session.open', 'somebody')
  await ok('-s', 'somebody', 'face.set', 'noseWidth=95', 'mouthWidth=80', 'eyeSpace=70', 'jawWidth=80', 'noseLength=60')
  await ok('-s', 'somebody', 'render', 'face', '--width', '1600', '--height', '1600', '--out', face)

  await ok('session.open', 'sculpted')
  const untouched = await hashOf('sculpted')
  const {likeness} = (await ok('-s', 'sculpted', 'face.likeness', face)) as {
    likeness: {from: string[]; off: {front: Record<string, [number, number]>}}
  }
  assert.deepEqual(likeness.from, [face])
  const [before, after] = [0, 1].map(k => Object.values(likeness.off.front).reduce((sum, pair) => sum + pair[k]!, 0))
  assert.ok(after! < 0.7 * before!, `${before} mm to ${after} mm`)
  const worn = await hashOf('sculpted')
  assert.notEqual(worn, untouched)
  await writeFile(join(dir, 'sculpted.js'), `character({face: {photo: 'somebody.png'}})`)
  await ok('-s', 'sculpted', 'run', join(dir, 'sculpted.js'))
  assert.equal(await hashOf('sculpted'), worn)

  await ok('-s', 'sculpted', 'face.likeness', 'none')
  assert.notEqual(await hashOf('sculpted'), worn)
  await ok('-s', 'sculpted', 'undo')
  assert.equal(await hashOf('sculpted'), worn)
  await ok('-s', 'sculpted', 'undo')
  assert.equal(await hashOf('sculpted'), untouched)
}, 240_000)

test('compares a face with pictures, tells a worse one from a better one, and changes nothing', async t => {
  if (skip) return t.skip(skip)
  const face = join(dir, 'model.png'),
    out = join(dir, 'faces.png')
  await ok('session.open', 'model')
  await ok('-s', 'model', 'face.set', 'noseWidth=60', 'mouthWidth=50')
  await ok('-s', 'model', 'hair.set', 'lob')
  await ok('-s', 'model', 'clothing.add', 'glasses')
  await ok('-s', 'model', 'render', 'face', '--width', '1200', '--height', '1200', '--out', face)
  const before = await hashOf('model')
  const compare = async () =>
    (await ok('-s', 'model', 'face.compare', face, '--height', '256', '--out', out)) as {
      mean: number
      off: Record<string, Record<string, number>>
    }
  const same = await compare()
  assert.equal(await hashOf('model'), before)
  assert.deepEqual(Object.keys(same.off), ['model.png front'])
  assert.deepEqual(await compare(), same)
  const png = await readFile(out)
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [512, 256])

  await ok('-s', 'model', 'face.set', 'jawWidth=90', 'mouthWidth=-60', 'eyeSpace=80')
  const other = await compare()
  assert.ok(other.mean > same.mean + 0.3, `${same.mean} mm, then ${other.mean} mm`)

  const back = join(dir, 'behind.png')
  await ok('-s', 'model', 'render', 'back', '--width', '600', '--height', '800', '--out', back)
  const {code} = await exh('-s', 'model', 'face.compare', back)
  assert.equal(code, 1)
}, 240_000)

test('fits the head to a mesh, and refuses one without a face', async t => {
  if (skip) return t.skip(skip)
  const scan = join(dir, 'scan.glb')
  await ok('session.open', 'scanned')
  await ok('-s', 'scanned', 'face.set', 'noseWidth=95', 'mouthWidth=80', 'eyeSpace=70', 'jawWidth=80', 'noseLength=60')
  await ok('-s', 'scanned', 'export', 'glb', '--out', scan)

  await ok('session.open', 'fitted')
  const untouched = await hashOf('fitted')
  const {likeness} = (await ok('-s', 'fitted', 'face.likeness', scan)) as {
    likeness: {off: {scan: Record<string, [number, number]>}}
  }
  for (const region of ['nose', 'mouth', 'jaw', 'cheek'])
    assert.ok(likeness.off.scan[region]![1] < 0.6, `${region}: ${likeness.off.scan[region]!.join()} mm`)
  const worn = await hashOf('fitted')
  assert.notEqual(worn, untouched)

  const flat = join(dir, 'flat.obj')
  await writeFile(flat, 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0.2\nf 1 2 3\nf 1 3 4\n')
  const {code, json} = await exh('-s', 'fitted', 'face.likeness', flat)
  assert.equal(code, 1)
  assert.match(JSON.stringify(json), /No face was found/)
  assert.equal(await hashOf('fitted'), worn)
  await ok('-s', 'fitted', 'undo')
  assert.equal(await hashOf('fitted'), untouched)
}, 240_000)
