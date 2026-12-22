// Live integration test for the daemon <-> page Effect RPC transport: state requests, engine commands,
// binary payloads (.exhuman ZIP, PNG render, GLB/CSV export), typed errors and disconnect cleanup.
// Skips cleanly without assets or Chrome.
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {ENGINE_PROTOCOL} from '@exhuman/contracts'
import {beforeAll, test} from 'vite-plus/test'
import {EngineHost} from '../../src/daemon/engine.ts'
import {Session} from '../../src/daemon/session.ts'
import {ExhError} from '../../src/errors.ts'
import {inspectGlb} from '../../src/glb.ts'
import {inPage} from '../support/page.ts'

let skip: string | false = false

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

test('the engine RPC runs real state, binary, error propagation and cleanup round trips', async t => {
  if (skip) return t.skip(skip)

  const engine = new EngineHost(() => {})
  try {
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

    const probe = await inPage<{
      path: string
      entry: string | null
      shellChromeCount: number
      bootstrapRemoved: boolean
      urlHasToken: boolean
    }>(session, () => {
      const win = window as unknown as {__EXH_ENGINE_RPC__?: unknown}
      return {
        path: location.pathname,
        entry: document.querySelector('#app')?.getAttribute('data-entry') ?? null,
        shellChromeCount: document.querySelectorAll('.pg-panel-chrome, .pg-scene-head').length,
        bootstrapRemoved: win.__EXH_ENGINE_RPC__ === undefined,
        urlHasToken: location.search.includes('token'),
      }
    })
    assert.ok(probe.path.endsWith('/index.html'), `expected shell-free index.html, got ${probe.path}`)
    assert.equal(probe.entry, 'headless')
    assert.equal(probe.shellChromeCount, 0)
    assert.equal(probe.bootstrapRemoved, true)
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
      () => session.runCommand('body.set', {values: {waist: 1}}),
      (error: unknown) =>
        error instanceof ExhError && error.code === 'invalid_input' && /must be within/.test(error.message),
    )
    const params = (await session.runCommand('body.params', {detail: false})) as {controls: Array<{key: string}>}
    assert.ok(params.controls.some(control => control.key === 'waist'))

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
    await inPage(crashSession, async () => {
      const win = window as unknown as {exhHost?: {disconnect?: () => Promise<void>}}
      await win.exhHost?.disconnect?.()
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
    await engine.stop()
  }
})
