// Proves real engine operations work identically through both the default editor.html path
// and the flagged EXH_ENGINE_HOST=1 shell-free headless boot (index.html). Skips cleanly
// without installed character assets or Chrome.
import assert from 'node:assert/strict'
import {execFile, execFileSync} from 'node:child_process'
import {EventEmitter} from 'node:events'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {inflateRawSync} from 'node:zlib'
import {afterAll, beforeAll, test} from 'vite-plus/test'
import {EngineHost} from '../../src/daemon/engine.ts'
import {Session} from '../../src/daemon/session.ts'
import {inspectGlb} from '../../src/glb.ts'

const bin = fileURLToPath(new URL('../../bin/exh.mjs', import.meta.url))
let skip: string | false = false
const tempDirs: string[] = []
const daemonEnvs: NodeJS.ProcessEnv[] = []

function exh(
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<{code: number; json: Record<string, unknown>}> {
  return new Promise(resolve => {
    execFile(process.execPath, [bin, '--json', ...args], {maxBuffer: 64 << 20, cwd, env}, (error, stdout) => {
      let json: Record<string, unknown>
      try {
        json = JSON.parse(stdout) as Record<string, unknown>
      } catch {
        json = {raw: stdout}
      }
      resolve({code: error ? Number((error as NodeJS.ErrnoException).code ?? 1) : 0, json})
    })
  })
}

async function ok(args: string[], env: NodeJS.ProcessEnv, cwd: string) {
  const {code, json} = await exh(args, env, cwd)
  assert.equal(code, 0, `exh ${args.join(' ')} failed: ${JSON.stringify(json)}`)
  return json
}

async function makeIsolatedEnv(flag: '0' | '1'): Promise<{env: NodeJS.ProcessEnv; dir: string}> {
  const home = await mkdtemp(join(tmpdir(), `exh-host-boot-${flag}-`))
  const work = await mkdtemp(join(tmpdir(), `exh-host-work-${flag}-`))
  tempDirs.push(home, work)
  const env: NodeJS.ProcessEnv = {...process.env, EXH_HOME: home}
  for (const name of ['EXH_PORT', 'EXH_VITE_PORT', 'EXH_SESSION']) delete env[name]
  if (flag === '1') env.EXH_ENGINE_HOST = '1'
  else delete env.EXH_ENGINE_HOST
  daemonEnvs.push(env)
  return {env, dir: work}
}

function normalizeState(state: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(state)
  if (typeof copy.hairHistoryId === 'string') copy.hairHistoryId = '<normalized>'
  return copy
}

function readProjectJson(zipBytes: Buffer): Record<string, unknown> {
  let end = zipBytes.length - 22
  while (end >= 0 && zipBytes.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a ZIP archive')
  const count = zipBytes.readUInt16LE(end + 10)
  let offset = zipBytes.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    const method = zipBytes.readUInt16LE(offset + 10)
    const compressed = zipBytes.readUInt32LE(offset + 20)
    const nameLen = zipBytes.readUInt16LE(offset + 28)
    const extraLen = zipBytes.readUInt16LE(offset + 30)
    const commentLen = zipBytes.readUInt16LE(offset + 32)
    const local = zipBytes.readUInt32LE(offset + 42)
    const name = zipBytes.toString('utf8', offset + 46, offset + 46 + nameLen)
    offset += 46 + nameLen + extraLen + commentLen
    if (name !== 'project.json') continue
    const start = local + 30 + zipBytes.readUInt16LE(local + 26) + zipBytes.readUInt16LE(local + 28)
    const payload = zipBytes.subarray(start, start + compressed)
    const raw = method === 0 ? payload : inflateRawSync(payload)
    return JSON.parse(raw.toString('utf8')) as Record<string, unknown>
  }
  throw new Error('project.json missing from archive')
}

async function exercisePath(flag: '0' | '1') {
  const {env, dir} = await makeIsolatedEnv(flag)
  const session = `parity-${flag}-${process.pid}`
  const opened = await ok(['session.open', session, '--preset', 'neutral', '--replace'], env, dir)
  assert.equal(opened.status, 'ready')

  await ok(['-s', session, 'body.set', 'waist=62', '--pin', 'height'], env, dir)
  await ok(['-s', session, 'face.expression', 'smile=0.6'], env, dir)
  await ok(['-s', session, 'hair.set', 'Hair_S_Casual', '--color', '#7b4731'], env, dir)

  // Save a project before any render or animated pose-reframe tween runs to
  // verify deterministic pre-render initial saved viewpoint parity.
  const preRenderPath = join(dir, 'pre-render.exhuman')
  await ok(['-s', session, 'session.save', preRenderPath], env, dir)
  const preRenderProject = readProjectJson(await readFile(preRenderPath)) as {viewpoint?: unknown}
  assert.ok(preRenderProject.viewpoint, 'pre-render saved project must include viewpoint')

  await ok(['-s', session, 'pose.set', 'contrapposto'], env, dir)

  const measured = await ok(['-s', session, 'body.measure'], env, dir)
  const state = await ok(['-s', session, 'state.get'], env, dir)

  const pngPath = join(dir, 'front.png')
  const rendered = await ok(['-s', session, 'render', '--width', '256', '--height', '340', '--out', pngPath], env, dir)
  const png = await readFile(pngPath)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')

  const glbPath = join(dir, 'character.glb')
  await ok(['-s', session, 'export', 'glb', '--out', glbPath, '--resolution', '512'], env, dir)
  const glb = inspectGlb(await readFile(glbPath))
  assert.ok(glb.meshes > 0 && glb.nodes > 0)

  const projectPath = join(dir, 'character.exhuman')
  await ok(['-s', session, 'session.save', projectPath], env, dir)
  const reopened = `reopen-${flag}-${process.pid}`
  await ok(['session.open', reopened, '--path', projectPath, '--replace'], env, dir)
  const reopenedState = await ok(['-s', reopened, 'state.get'], env, dir)
  assert.deepEqual(
    normalizeState(reopenedState.value as Record<string, unknown>),
    normalizeState(state.value as Record<string, unknown>),
  )

  await ok(['-s', session, 'session.close', '--forget'], env, dir)
  await ok(['-s', reopened, 'session.close', '--forget'], env, dir)

  return {
    measured,
    state: normalizeState(state.value as Record<string, unknown>),
    preRenderViewpoint: preRenderProject.viewpoint,
    renderSize: {width: rendered.width, height: rendered.height},
    png,
    glb: {meshes: glb.meshes, nodes: glb.nodes, skins: glb.skins},
  }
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
  }
})

afterAll(async () => {
  for (const env of daemonEnvs) {
    try {
      execFileSync(process.execPath, [bin, 'daemon.stop'], {stdio: 'ignore', env})
    } catch {
      // Daemon already exited or never started.
    }
  }
  for (const dir of tempDirs) {
    await rm(dir, {recursive: true, force: true}).catch(() => {})
  }
})

test('flagged EXH_ENGINE_HOST=1 boots shell-free index.html and retains default editor.html path', async t => {
  if (skip) return t.skip(skip)

  const engine = new EngineHost(() => {})
  const prevFlag = process.env.EXH_ENGINE_HOST
  try {
    delete process.env.EXH_ENGINE_HOST
    const defaultSession = new Session(
      'boot-default',
      {name: 'boot-default', preset: 'neutral', createdAt: new Date().toISOString()},
      engine,
      new EventEmitter(),
      () => {},
    )
    await defaultSession.openPage('neutral')
    const defaultProbe = await defaultSession.evaluate<{
      path: string
      entry: string | null
      shellFree: boolean
      shellChromeCount: number
      canvasWidth: number
      canvasHeight: number
      viewpoint: unknown
    }>(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      const host = document.querySelector('#view')
      return {
        path: location.pathname,
        entry: document.querySelector('#app')?.getAttribute('data-entry') ?? null,
        shellFree: Boolean((window as unknown as {exhHost?: {shellFree?: boolean}}).exhHost?.shellFree),
        shellChromeCount: document.querySelectorAll('.pg-panel-chrome, .pg-scene-head').length,
        canvasWidth: host?.clientWidth ?? 0,
        canvasHeight: host?.clientHeight ?? 0,
        viewpoint: (window as unknown as {exhuman: {snapshot: (v: boolean) => {viewpoint: unknown}}}).exhuman.snapshot(
          true,
        ).viewpoint,
      }
    })
    await defaultSession.close()

    assert.ok(defaultProbe.path.endsWith('/editor.html'), `expected editor.html, got ${defaultProbe.path}`)
    assert.equal(defaultProbe.entry, 'editor')
    assert.equal(defaultProbe.shellFree, false)
    assert.ok(defaultProbe.shellChromeCount > 0)
    assert.equal(defaultProbe.canvasWidth, 1024)
    assert.equal(defaultProbe.canvasHeight, 1024)

    process.env.EXH_ENGINE_HOST = '1'
    const hostSession = new Session(
      'boot-headless',
      {name: 'boot-headless', preset: 'neutral', createdAt: new Date().toISOString()},
      engine,
      new EventEmitter(),
      () => {},
    )
    await hostSession.openPage('neutral')
    const hostProbe = await hostSession.evaluate<{
      path: string
      entry: string | null
      shellFree: boolean
      shellChromeCount: number
      canvasWidth: number
      canvasHeight: number
      viewpoint: unknown
    }>(() => {
      const host = document.querySelector('#view')
      return {
        path: location.pathname,
        entry: document.querySelector('#app')?.getAttribute('data-entry') ?? null,
        shellFree: Boolean((window as unknown as {exhHost?: {shellFree?: boolean}}).exhHost?.shellFree),
        shellChromeCount: document.querySelectorAll('.pg-panel-chrome, .pg-scene-head').length,
        canvasWidth: host?.clientWidth ?? 0,
        canvasHeight: host?.clientHeight ?? 0,
        viewpoint: (window as unknown as {exhuman: {snapshot: (v: boolean) => {viewpoint: unknown}}}).exhuman.snapshot(
          true,
        ).viewpoint,
      }
    })
    await hostSession.close()

    assert.ok(hostProbe.path.endsWith('/index.html'), `expected index.html, got ${hostProbe.path}`)
    assert.equal(hostProbe.entry, 'headless')
    assert.equal(hostProbe.shellFree, true)
    assert.equal(hostProbe.shellChromeCount, 0)
    assert.equal(hostProbe.canvasWidth, 1024)
    assert.equal(hostProbe.canvasHeight, 1024)
    assert.deepEqual(hostProbe.viewpoint, defaultProbe.viewpoint)
  } finally {
    if (prevFlag === undefined) delete process.env.EXH_ENGINE_HOST
    else process.env.EXH_ENGINE_HOST = prevFlag
    await engine.stop()
  }
})

test('real engine operations match identically between default and flagged EXH_ENGINE_HOST=1 paths', async t => {
  if (skip) return t.skip(skip)
  const baseline = await exercisePath('0')
  const flagged = await exercisePath('1')

  assert.deepEqual(flagged.state, baseline.state)
  assert.deepEqual(flagged.preRenderViewpoint, baseline.preRenderViewpoint)
  assert.deepEqual(flagged.measured, baseline.measured)
  assert.deepEqual(flagged.renderSize, baseline.renderSize)
  assert.deepEqual(flagged.glb, baseline.glb)
  assert.equal(Buffer.compare(flagged.png, baseline.png), 0, 'rendered PNG bytes must match across both boot paths')
})
