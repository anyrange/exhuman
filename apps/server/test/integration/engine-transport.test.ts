// Live integration test for the opt-in daemon <-> page Effect RPC transport (EXH_ENGINE_RPC=1).
// Verifies real round trips on the shell-free host (index.html), including state requests,
// binary payload transfers (.exhuman ZIP, PNG render, GLB/CSV export), typed error propagation,
// disconnect cleanup, and parity with the default editor.html path. Skips cleanly without assets or Chrome.
import assert from 'node:assert/strict'
import {execFile, execFileSync} from 'node:child_process'
import {EventEmitter} from 'node:events'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {ENGINE_PROTOCOL} from '@exhuman/contracts'
import {afterAll, beforeAll, test} from 'vite-plus/test'
import {EngineHost} from '../../src/daemon/engine.ts'
import {Session} from '../../src/daemon/session.ts'
import {ExhError} from '../../src/errors.ts'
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

async function makeIsolatedEnv(rpcFlag: '0' | '1'): Promise<{env: NodeJS.ProcessEnv; dir: string}> {
  const home = await mkdtemp(join(tmpdir(), `exh-rpc-transport-${rpcFlag}-`))
  const work = await mkdtemp(join(tmpdir(), `exh-rpc-work-${rpcFlag}-`))
  tempDirs.push(home, work)
  const env: NodeJS.ProcessEnv = {...process.env, EXH_HOME: home}
  for (const name of ['EXH_PORT', 'EXH_VITE_PORT', 'EXH_SESSION', 'EXH_ENGINE_HOST', 'EXH_ENGINE_RPC']) {
    delete env[name]
  }
  if (rpcFlag === '1') env.EXH_ENGINE_RPC = '1'
  daemonEnvs.push(env)
  return {env, dir: work}
}

function normalizeState(state: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(state)
  if (typeof copy.hairHistoryId === 'string') copy.hairHistoryId = '<normalized>'
  const wardrobe = copy.wardrobe as {items?: Array<{id?: unknown}> | string; selected?: unknown} | undefined
  if (wardrobe && typeof wardrobe === 'object') {
    const idMap = new Map<string, string>()
    if (Array.isArray(wardrobe.items)) {
      for (const [index, item] of wardrobe.items.entries()) {
        if (typeof item.id === 'string') {
          const normalized = `<garment-${index}>`
          idMap.set(item.id, normalized)
          item.id = normalized
        }
      }
    }
    if (typeof wardrobe.selected === 'string') {
      wardrobe.selected = idMap.get(wardrobe.selected) ?? '<garment-selected>'
    }
  }
  return copy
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

test('EXH_ENGINE_RPC=1 runs real state, binary, error propagation and cleanup round trips on shell-free host', async t => {
  if (skip) return t.skip(skip)

  const engine = new EngineHost(() => {})
  const prevRpc = process.env.EXH_ENGINE_RPC
  const prevHost = process.env.EXH_ENGINE_HOST
  try {
    delete process.env.EXH_ENGINE_HOST
    process.env.EXH_ENGINE_RPC = '1'

    const session = new Session(
      'rpc-live',
      {name: 'rpc-live', preset: 'neutral', createdAt: new Date().toISOString()},
      engine,
      new EventEmitter(),
      () => {},
    )
    await session.openPage('neutral')

    // 1. Verify authenticated shell-free host connection and zero lingering bootstrap secrets.
    assert.equal(session.hasEngineRpc, true)
    assert.equal(session.engineHello?.protocol, ENGINE_PROTOCOL)
    assert.ok((session.engineHello?.renderer ?? '').length > 0)

    const probe = await session.evaluate<{
      path: string
      entry: string | null
      shellFree: boolean
      shellChromeCount: number
      bootstrapRemoved: boolean
      transportConnected: boolean
      transportHasToken: boolean
      urlHasToken: boolean
    }>(() => {
      const win = window as unknown as {
        __EXH_ENGINE_RPC__?: unknown
        exhHost?: {shellFree?: boolean}
        exhTransport?: Record<string, unknown>
      }
      return {
        path: location.pathname,
        entry: document.querySelector('#app')?.getAttribute('data-entry') ?? null,
        shellFree: Boolean(win.exhHost?.shellFree),
        shellChromeCount: document.querySelectorAll('.pg-panel-chrome, .pg-scene-head').length,
        bootstrapRemoved: win.__EXH_ENGINE_RPC__ === undefined,
        transportConnected: win.exhTransport?.connected === true,
        transportHasToken: Boolean(win.exhTransport && 'token' in win.exhTransport),
        urlHasToken: location.search.includes('token'),
      }
    })
    assert.ok(probe.path.endsWith('/index.html'), `expected shell-free index.html, got ${probe.path}`)
    assert.equal(probe.entry, 'headless')
    assert.equal(probe.shellFree, true)
    assert.equal(probe.shellChromeCount, 0)
    assert.equal(probe.bootstrapRemoved, true)
    assert.equal(probe.transportConnected, true)
    assert.equal(probe.transportHasToken, false)
    assert.equal(probe.urlHasToken, false)

    // 2. Real Engine.Idle + Document.Get (state request) over Effect RPC.
    await session.waitIdle()
    const doc = await session.callEngineRpc(c => c['Document.Get']())
    assert.equal(doc.state.engine, 'epic')
    assert.equal(doc.state.preset, 'neutral')
    assert.equal(doc.state.version, 3)

    // 3. Real binary payload transfer: Project.Save -> raw ZIP bytes -> mutate -> Project.Open -> exact restore.
    const saved = await session.saveProject()
    assert.ok(saved.name.endsWith('.exhuman'))
    assert.ok(saved.bytes instanceof Uint8Array && saved.bytes.byteLength > 256)
    // ZIP local file header magic: PK\x03\x04
    assert.deepEqual(Array.from(saved.bytes.subarray(0, 4)), [0x50, 0x4b, 0x03, 0x04])

    await session.resetPreset('asian')
    const afterReset = await session.readState()
    assert.equal(afterReset.preset, 'asian')

    await session.openProject(saved.bytes)
    const afterOpen = await session.readState()
    assert.equal(afterOpen.preset, 'neutral')

    // 4. Real Document.Restore over Effect RPC.
    await session.restoreState(afterReset)
    assert.equal((await session.readState()).preset, 'asian')
    await session.restoreState(doc.state)
    assert.equal((await session.readState()).preset, 'neutral')

    // 5. Real binary render over Effect RPC (PNG magic + camera).
    await session.setViewport(256, 340)
    const rendered = await session.renderStill({
      view: 'front',
      crop: 'full',
      width: 256,
      height: 340,
      transparent: false,
      format: 'png',
    })
    assert.equal(rendered.image.width, 256)
    assert.equal(rendered.image.height, 340)
    assert.equal(Buffer.from(rendered.image.bytes).subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(rendered.camera.crop, 'full')

    // 6. Real binary export over Effect RPC (GLB + CSV).
    const csv = await session.exportFile('csv')
    assert.ok(csv.name.endsWith('.csv'))
    assert.ok(csv.bytes.byteLength > 64)

    const glb = await session.exportFile('glb', 512)
    assert.ok(glb.name.endsWith('.glb'))
    const glbInfo = inspectGlb(Buffer.from(glb.bytes))
    assert.ok(glbInfo.meshes > 0 && glbInfo.nodes > 0)

    // 7. Real typed error propagation over live browser Effect RPC.
    await assert.rejects(
      () => session.exportFile('animation'),
      (error: unknown) => error instanceof ExhError && error.code === 'unavailable',
    )
    await assert.rejects(
      () => session.callEngineRpc(c => c['Command.Run']({command: 'body.set', input: {}})),
      (error: unknown) => error instanceof ExhError && error.code === 'unavailable',
    )

    // 8. Clean session close tears down RPC connection with zero leaked connections.
    const transport = await engine.ensureTransport()
    assert.deepEqual(await transport.counts(), {active: 1, pending: 0})
    await session.close()
    assert.equal(session.hasEngineRpc, false)
    assert.deepEqual(await transport.counts(), {active: 0, pending: 0})

    // 9. Unexpected page-side RPC disconnect transitions a live session to crashed (page_crashed) and cleans up.
    const crashSession = new Session(
      'rpc-disconnect',
      {name: 'rpc-disconnect', preset: 'neutral', createdAt: new Date().toISOString()},
      engine,
      new EventEmitter(),
      () => {},
    )
    await crashSession.openPage('neutral')
    assert.equal(crashSession.hasEngineRpc, true)
    await crashSession.evaluate(async () => {
      const win = window as unknown as {exhTransport?: {close: () => Promise<void>}}
      await win.exhTransport?.close()
    })
    for (let i = 0; i < 40 && crashSession.status === 'ready'; i++) {
      await new Promise(r => setTimeout(r, 25))
    }
    assert.equal(crashSession.status, 'crashed')
    await assert.rejects(
      () => crashSession.readState(),
      (error: unknown) => error instanceof ExhError && error.code === 'page_crashed',
    )
    await crashSession.close()
    assert.deepEqual(await transport.counts(), {active: 0, pending: 0})
  } finally {
    if (prevRpc === undefined) delete process.env.EXH_ENGINE_RPC
    else process.env.EXH_ENGINE_RPC = prevRpc
    if (prevHost === undefined) delete process.env.EXH_ENGINE_HOST
    else process.env.EXH_ENGINE_HOST = prevHost
    await engine.stop()
  }
})

test('CLI/daemon workflow with EXH_ENGINE_RPC=1 matches default editor.html path', async t => {
  if (skip) return t.skip(skip)

  async function runWorkflow(rpcFlag: '0' | '1') {
    const {env, dir} = await makeIsolatedEnv(rpcFlag)
    const session = `rpc-parity-${rpcFlag}-${process.pid}`
    const opened = await ok(['session.open', session, '--preset', 'neutral', '--replace'], env, dir)
    assert.equal(opened.status, 'ready')

    await ok(['-s', session, 'body.set', 'waist=62', '--pin', 'height'], env, dir)
    await ok(['-s', session, 'face.expression', 'smile=0.6'], env, dir)
    await ok(['-s', session, 'hair.set', 'Hair_S_Casual', '--color', '#7b4731'], env, dir)
    await ok(['-s', session, 'snapshot.create', 'checkpoint'], env, dir)
    await ok(['-s', session, 'pose.set', 'contrapposto'], env, dir)

    // Undo/redo & snapshot.restore exercise Document.Restore over RPC when enabled.
    await ok(['-s', session, 'undo'], env, dir)
    await ok(['-s', session, 'redo'], env, dir)

    const state = await ok(['-s', session, 'state.get'], env, dir)
    const pngPath = join(dir, 'front.png')
    const rendered = await ok(
      ['-s', session, 'render', '--width', '256', '--height', '340', '--out', pngPath],
      env,
      dir,
    )
    const png = await readFile(pngPath)
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')

    const glbPath = join(dir, 'character.glb')
    await ok(['-s', session, 'export', 'glb', '--out', glbPath, '--resolution', '512'], env, dir)
    const glb = inspectGlb(await readFile(glbPath))
    assert.ok(glb.meshes > 0 && glb.nodes > 0)

    const projectPath = join(dir, 'character.exhuman')
    await ok(['-s', session, 'session.save', projectPath], env, dir)
    const reopened = `reopen-${rpcFlag}-${process.pid}`
    await ok(['session.open', reopened, '--path', projectPath, '--replace'], env, dir)
    const reopenedState = await ok(['-s', reopened, 'state.get'], env, dir)
    assert.deepEqual(
      normalizeState(reopenedState.value as Record<string, unknown>),
      normalizeState(state.value as Record<string, unknown>),
    )

    await ok(['-s', session, 'session.close', '--forget'], env, dir)
    await ok(['-s', reopened, 'session.close', '--forget'], env, dir)
    return {
      state: normalizeState(state.value as Record<string, unknown>),
      renderSize: {width: rendered.width, height: rendered.height},
      png,
      glb: {meshes: glb.meshes, nodes: glb.nodes, skins: glb.skins},
    }
  }

  const baseline = await runWorkflow('0')
  const overRpc = await runWorkflow('1')

  assert.deepEqual(overRpc.state, baseline.state)
  assert.deepEqual(overRpc.renderSize, baseline.renderSize)
  assert.equal(
    Buffer.compare(overRpc.png, baseline.png),
    0,
    'EXH_ENGINE_RPC=1 PNG pixels must match default editor.html',
  )
  assert.deepEqual(overRpc.glb, baseline.glb)
})
