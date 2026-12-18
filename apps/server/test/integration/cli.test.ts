// End-to-end through the real `exh` binary and daemon. Needs the installed
// character assets (`exh setup --accept-terms`) and Chrome; skips cleanly when
// either is missing, so it is safe to run anywhere. Run with `vp run test:exh`.
// Nothing it produces is written inside the repository.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, test} from 'vite-plus/test'
import {fileURLToPath} from 'node:url'
import {inspectGlb} from '../../src/glb.ts'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
const tag = `itest-${process.pid}`
const A = `${tag}-a`
const B = `${tag}-b`
let skip: string | false = false
let dir = ''

function exh(args: string[], {stdin}: {stdin?: string} = {}): Promise<{code: number; json: any}> {
  return new Promise(resolve => {
    const child = execFile(
      process.execPath,
      [bin, '--json', ...args],
      {maxBuffer: 64 << 20, cwd: dir || process.cwd()},
      (error, stdout) => {
        let json: any = null
        try {
          json = JSON.parse(stdout)
        } catch {
          json = {raw: stdout}
        }
        resolve({code: error ? ((error as any).code ?? 1) : 0, json})
      },
    )
    if (stdin !== undefined) {
      child.stdin!.write(stdin)
      child.stdin!.end()
    }
  })
}

async function ok(args: string[], options?: {stdin?: string}) {
  const {code, json} = await exh(args, options)
  assert.equal(code, 0, `exh ${args.join(' ')} failed: ${JSON.stringify(json)}`)
  return json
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
  } catch (error) {
    skip = `setup check failed: ${(error as Error).message}`
    return
  }
  try {
    const {launchChrome} = await import('../../src/daemon/engine.ts')
    const {browser} = await launchChrome()
    await browser.close()
  } catch (error) {
    skip = `Chrome is not available: ${(error as Error).message.split('\n')[0]}`
    return
  }
  dir = await mkdtemp(join(tmpdir(), 'exh-itest-'))
})

afterAll(async () => {
  if (skip) return
  await exh(['-s', A, 'session.close', '--forget'])
  await exh(['-s', B, 'session.close', '--forget'])
  if (dir) await rm(dir, {recursive: true, force: true})
})

test('edit, undo, snapshot, batch rollback, save/reopen, render and export', async t => {
  if (skip) return t.skip(skip)
  // Neutral, not the default preset, so a reopen that falls back to the default shows.
  const open = await ok(['session.open', A, '--preset', 'neutral', '--replace'])
  assert.equal(open.status, 'ready')

  const params = await ok(['-s', A, 'body.params'])
  assert.ok(JSON.stringify(params).includes('waist'))

  const start = (await ok(['-s', A, 'session.info'])).stateHash
  await ok(['-s', A, 'snapshot.create', 'start'])

  const set = await ok(['-s', A, 'body.set', 'waist=62', '--pin', 'height'])
  assert.ok(set.changed.length > 0)
  assert.ok(set.diff.length > 0)
  const hair = await ok(['-s', A, 'hair.set', 'Hair_S_Casual', '--color', '#7b4731'])
  assert.ok(hair.changed.length > 0)
  await ok(['-s', A, 'eyes.set', 'eyeColor=#3b6a8a'])
  const edited = (await ok(['-s', A, 'session.info'])).stateHash
  assert.notEqual(edited, start)

  // Undoing the three edits returns to the exact start; redoing them to the exact edit.
  assert.equal((await ok(['-s', A, 'undo', '--steps', '3'])).stateHash, start)
  assert.equal((await ok(['-s', A, 'redo', '--steps', '3'])).stateHash, edited)

  // A failing batch leaves the session untouched.
  const batch = JSON.stringify([
    {command: 'pose.set', input: {pose: 't'}},
    {command: 'hair.set', input: {style: 'No_Such_Hair'}},
  ])
  const failed = await exh(['-s', A, 'run', '-'], {stdin: batch})
  assert.notEqual(failed.code, 0)
  assert.ok(failed.json.error)
  assert.equal((await ok(['-s', A, 'session.info'])).stateHash, edited)

  // Snapshot restore is exact.
  const restored = await ok(['-s', A, 'snapshot.restore', 'start'])
  assert.equal(restored.exact, true)
  assert.equal(restored.stateHash, start)
  assert.equal((await ok(['-s', A, 'snapshot.diff', 'start'])).equal, true)
  await ok(['-s', A, 'undo']) // undo the restore
  assert.equal((await ok(['-s', A, 'session.info'])).stateHash, edited)

  // Save, reopen in another session, same state.
  const project = join(dir, 'look.exhuman')
  const saved = await ok(['-s', A, 'session.save', project])
  assert.equal(saved.stateHash, edited)
  const reopened = await ok(['session.open', B, '--path', project, '--replace'])
  assert.equal(reopened.stateHash, edited)
  assert.equal(reopened.preset, 'neutral')
  assert.equal(reopened.busy, false)
  assert.equal(reopened.queued, 0)

  // Render: a real PNG of the requested size.
  const png = join(dir, 'face.png')
  const render = await ok(['-s', A, 'render', 'face', '--width', '320', '--height', '240', '--out', png])
  assert.equal(render.width, 320)
  const bytes = await readFile(png)
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  assert.equal(bytes.readUInt32BE(16), 320)
  assert.equal(bytes.readUInt32BE(20), 240)

  // Export: rigged GLB with skins.
  const glbPath = join(dir, 'a.glb')
  const exported = await ok(['-s', A, 'export', 'glb', '--out', glbPath, '--resolution', '512'])
  assert.ok(exported.notices.some((n: string) => /Epic|Unreal/i.test(n)))
  const glb = inspectGlb(await readFile(glbPath))
  assert.ok(glb.meshes > 0)
  assert.ok(glb.skins > 0)
  assert.ok(glb.joints[0]! > 100)

  const csv = join(dir, 'm.csv')
  await ok(['-s', A, 'body.measure', '--format', 'csv', '--out', csv])
  assert.match(await readFile(csv, 'utf8'), /waist/i)
  await writeFile(join(dir, 'done'), '')
})

test('errors are structured', async t => {
  if (skip) return t.skip(skip)
  const bad = await exh(['-s', A, 'hair.color', 'brown'])
  assert.equal(bad.code, 2)
  assert.equal(bad.json.error.code, 'invalid_input')
  const missing = await exh(['-s', A, 'snapshot.restore', 'nope'])
  assert.equal(missing.json.error.code, 'not_found')
})
