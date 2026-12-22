// End-to-end through the real `exh` binary and daemon. Needs the installed
// character assets (`exh setup --accept-terms`) and Chrome; skips cleanly when
// either is missing, so it is safe to run anywhere. Run with `vp run test:exh`.
// Nothing it produces is written inside the repository.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterAll, beforeAll, test} from 'vite-plus/test'
import {fileURLToPath} from 'node:url'
import {runRemote} from '../../src/client.ts'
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
    const {launchChrome} = await import('../../src/daemon/chrome.ts')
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
  assert.equal('imageBase64' in render, false)
  const bytes = await readFile(png)
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  assert.equal(bytes.readUInt32BE(16), 320)
  assert.equal(bytes.readUInt32BE(20), 240)

  // Batch render: writes the requested PNG and omits inline base64 from CLI stdout.
  const batchPng = join(dir, 'batch-front.png')
  const batchRender = await ok(['-s', A, 'run', '-'], {
    stdin: JSON.stringify([{command: 'render', input: {view: 'front', width: 256, height: 256, out: batchPng}}]),
  })
  const batchStep = batchRender.results[0].result
  assert.equal(batchStep.path, batchPng)
  assert.equal('imageBase64' in batchStep, false)
  assert.ok(JSON.stringify(batchRender).length < 4096, 'batch render stdout should contain metadata only')
  const batchBytes = await readFile(batchPng)
  assert.equal(batchBytes.subarray(1, 4).toString(), 'PNG')
  assert.equal(batchBytes.readUInt32BE(16), 256)
  assert.equal(batchBytes.readUInt32BE(20), 256)

  // Explicit includeImage: true preserves imageBase64 for both direct and batched renders.
  const inlinePng = join(dir, 'inline-batch.png')
  const inlineBatch = (await runRemote(
    'run',
    {commands: [{command: 'render', input: {view: 'front', width: 128, height: 128, out: inlinePng}}]},
    {session: A, includeImage: true},
  )) as {results: Array<{result: {path: string; imageBase64?: string}}>}
  assert.equal(inlineBatch.results[0]!.result.path, inlinePng)
  assert.equal(inlineBatch.results[0]!.result.imageBase64, (await readFile(inlinePng)).toString('base64'))

  // Export: rigged GLB with skins.
  const glbPath = join(dir, 'a.glb')
  const exported = await ok(['-s', A, 'export', 'glb', '--out', glbPath, '--resolution', '512'])
  assert.ok(exported.notices.some((n: string) => /Epic|Unreal/i.test(n)))
  const glb = inspectGlb(await readFile(glbPath))
  assert.ok(glb.meshes > 0)
  assert.ok(glb.skins > 0)
  assert.ok(glb.joints[0]! > 100)

  // A game export: one checked file per level, with every bone, expression and texture in place.
  const levels = await ok([
    '-s',
    A,
    'export',
    'game',
    '--bones',
    'godot',
    '--lod',
    '1,0.25',
    '--resolution',
    '512',
    '--out',
    glbPath,
  ])
  assert.deepEqual(levels.game.problems, [])
  assert.equal(levels.game.expressions.length, 51)
  assert.deepEqual(
    levels.game.lods.map((lod: {path: string; bones: number}) => [lod.path, lod.bones]),
    [
      [join(dir, 'a_LOD0.glb'), 52],
      [join(dir, 'a_LOD1.glb'), 52],
    ],
  )
  assert.ok(levels.game.lods[1].triangles < levels.game.lods[0].triangles * 0.27)

  const csv = join(dir, 'm.csv')
  await ok(['-s', A, 'body.measure', '--format', 'csv', '--out', csv])
  assert.match(await readFile(csv, 'utf8'), /waist/i)
  await writeFile(join(dir, 'done'), '')
})

test('two agents edit one character at once, and undo only their own steps', async t => {
  if (skip) return t.skip(skip)
  await ok(['session.open', A, '--preset', 'neutral', '--replace'])
  const as = (agent: string, ...args: string[]) => ok(['-s', A, '--as', agent, ...args])
  const face = async () => {
    for (const width of [5, 10, 15]) await as('face', 'face.set', `noseWidth=${width}`)
    await as('face', 'undo')
  }
  const body = async () => {
    for (const height of [166, 167, 168]) await as('body', 'body.set', `height=${height}`)
  }
  await Promise.all([face(), body()])
  assert.equal((await ok(['-s', A, 'state.get', 'head.values.noseWidth'])).value, 10)
  assert.equal((await ok(['-s', A, 'state.get', 'targets.0'])).value, 168)
  await as('face', 'redo')
  assert.equal((await ok(['-s', A, 'state.get', 'head.values.noseWidth'])).value, 15)

  await as('other', 'face.set', 'noseWidth=20')
  const refused = await exh(['-s', A, '--as', 'face', 'undo'])
  assert.equal(refused.json.error.code, 'invalid_input')
  assert.match(refused.json.error.message, /agent\.other/)
})

test('errors are structured', async t => {
  if (skip) return t.skip(skip)
  const bad = await exh(['-s', A, 'hair.color', 'brown'])
  assert.equal(bad.code, 2)
  assert.equal(bad.json.error.code, 'invalid_input')
  const missing = await exh(['-s', A, 'snapshot.restore', 'nope'])
  assert.equal(missing.json.error.code, 'not_found')
})

test('daemon recovers from stale records, works in long EXH_HOME paths, and cleans up on stop', async t => {
  if (skip) return t.skip(skip)
  const root = await mkdtemp(join(tmpdir(), 'exh-lifecycle-'))
  const longHome = join(root, 'nested-dir-'.repeat(8), 'home')
  assert.ok(Buffer.byteLength(longHome) > 104, 'path should exceed Unix socket sun_path limit')
  const env = {...process.env, EXH_HOME: longHome}
  const runInHome = (args: string[]): Promise<{code: number; json: any}> =>
    new Promise(resolve => {
      execFile(process.execPath, [bin, '--json', ...args], {env}, (error, stdout) => {
        let json: any = null
        try {
          json = JSON.parse(stdout)
        } catch {
          json = {raw: stdout}
        }
        resolve({code: error ? ((error as any).code ?? 1) : 0, json})
      })
    })
  try {
    await mkdir(longHome, {recursive: true, mode: 0o700})
    const daemonFile = join(longHome, 'daemon.json')
    // Seed a stale daemon.json pointing to a non-existent PID and closed port.
    await writeFile(
      daemonFile,
      JSON.stringify({pid: 999999, port: 1, token: 'stale', url: 'http://127.0.0.1:1', api: 1, startedAt: ''}),
      {mode: 0o600},
    )
    const status = await runInHome(['daemon.status', '--no-gpu'])
    assert.equal(status.code, 0, JSON.stringify(status.json))
    assert.notEqual(status.json.pid, 999999)
    assert.equal((await stat(daemonFile)).mode & 0o777, 0o600)

    const stopped = await runInHome(['daemon.stop'])
    assert.equal(stopped.code, 0, JSON.stringify(stopped.json))
    assert.equal(stopped.json.stopping, true)
    for (let i = 0; i < 150 && existsSync(daemonFile); i++) await new Promise(r => setTimeout(r, 20))
    assert.equal(existsSync(daemonFile), false, 'daemon.json should be removed on shutdown')
  } finally {
    await runInHome(['daemon.stop']).catch(() => {})
    await rm(root, {recursive: true, force: true})
  }
})
