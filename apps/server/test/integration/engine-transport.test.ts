// Live integration test for the daemon <-> page Effect RPC transport: state requests, engine commands,
// binary payloads (.exhuman ZIP, PNG render, GLB/CSV export), typed errors and disconnect cleanup.
// Skips cleanly without assets or Chrome.
import assert from 'node:assert/strict'
import {ENGINE_PROTOCOL} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import {beforeAll, test} from 'vite-plus/test'
import {inspectGlb} from '../../src/glb.ts'
import * as EngineHost from '../../src/services/EngineHost.ts'
import type {SessionError} from '../../src/services/LiveSession.ts'
import {startServices} from '../support/daemon.ts'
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
    const {launchChrome} = await import('../../src/daemon/chrome.ts')
    const {browser} = await launchChrome()
    await browser.close()
  } catch (error) {
    skip = `Chrome is not available: ${(error as Error).message.split('\n')[0]}`
  }
})

test('the engine RPC runs real state, binary, error propagation and cleanup round trips', async t => {
  if (skip) return t.skip(skip)

  const engine = await startServices()
  const {run} = engine
  const refusal = <A>(call: Effect.Effect<A, SessionError>) => run(Effect.flip(call))
  try {
    const session = engine.session({meta: {name: 'rpc-live', preset: 'neutral', createdAt: new Date().toISOString()}})
    await run(session.openPage('neutral'))

    // 1. Verify authenticated shell-free host connection and zero lingering bootstrap secrets.
    assert.equal(session.hello() !== null, true)
    assert.equal(session.hello()?.protocol, ENGINE_PROTOCOL)
    assert.ok((session.hello()?.renderer ?? '').length > 0)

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
    await run(session.waitIdle)
    const doc = await run(session.call(c => c['Document.Get']()))
    assert.equal(doc.state.engine, 'epic')
    assert.equal(doc.state.preset, 'neutral')
    assert.equal(doc.state.version, 3)

    // 3. Real binary payload transfer: Project.Save -> raw ZIP bytes -> mutate -> Project.Open -> exact restore.
    const saved = await run(session.saveProject)
    assert.ok(saved.name.endsWith('.exhuman'))
    assert.ok(saved.bytes instanceof Uint8Array && saved.bytes.byteLength > 256)
    // ZIP local file header magic: PK\x03\x04
    assert.deepEqual(Array.from(saved.bytes.subarray(0, 4)), [0x50, 0x4b, 0x03, 0x04])

    await run(session.resetPreset('asian'))
    const afterReset = await run(session.readState)
    assert.equal(afterReset.preset, 'asian')

    await run(session.openProject(saved.bytes))
    const afterOpen = await run(session.readState)
    assert.equal(afterOpen.preset, 'neutral')

    // 4. Real Document.Restore over Effect RPC.
    await run(session.restoreState(afterReset))
    assert.equal((await run(session.readState)).preset, 'asian')
    await run(session.restoreState(doc.state))
    assert.equal((await run(session.readState)).preset, 'neutral')

    // 5. Real binary render over Effect RPC (PNG magic + camera).
    await run(session.setViewport(256, 340))
    const rendered = await run(
      session.renderStill({
        view: 'front',
        crop: 'full',
        width: 256,
        height: 340,
        transparent: false,
        format: 'png',
      }),
    )
    assert.equal(rendered.image.width, 256)
    assert.equal(rendered.image.height, 340)
    assert.equal(Buffer.from(rendered.image.bytes).subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(rendered.camera.crop, 'full')

    // 6. Real binary export over Effect RPC (GLB + CSV).
    const csv = await run(session.exportFile('csv'))
    assert.ok(csv.name.endsWith('.csv'))
    assert.ok(csv.bytes.byteLength > 64)

    const glb = await run(session.exportFile('glb', 512))
    assert.ok(glb.name.endsWith('.glb'))
    const glbInfo = inspectGlb(Buffer.from(glb.bytes))
    assert.ok(glbInfo.meshes > 0 && glbInfo.nodes > 0)

    const motion = await run(session.exportFile('animation', 512, ['wave']))
    assert.equal(inspectGlb(Buffer.from(motion.bytes)).animations, 1)

    // 7. Real typed error propagation over live browser Effect RPC.
    const refused = await refusal(session.runCommand('body.set', {values: {waist: 1}}))
    assert.equal(refused._tag, 'InvalidInput')
    assert.match(refused.message, /must be within/)
    const params = (await run(session.runCommand('body.params', {detail: false}))) as {controls: Array<{key: string}>}
    assert.ok(params.controls.some(control => control.key === 'waist'))

    // 8. Clean session close tears down RPC connection with zero leaked connections.
    const transport = await run(Context.get(engine.context, EngineHost.EngineHost).transport)
    const counts = () => run(Effect.all({active: transport.activeCount, pending: transport.pendingCount}))
    assert.deepEqual(await counts(), {active: 1, pending: 0})
    await run(session.close)
    assert.equal(session.hello() !== null, false)
    assert.deepEqual(await counts(), {active: 0, pending: 0})

    // 9. Unexpected page-side RPC disconnect transitions a live session to crashed (page_crashed) and cleans up.
    const crashSession = engine.session({
      meta: {name: 'rpc-disconnect', preset: 'neutral', createdAt: new Date().toISOString()},
    })
    await run(crashSession.openPage('neutral'))
    assert.equal(crashSession.hello() !== null, true)
    await inPage(crashSession, async () => {
      const win = window as unknown as {exhHost?: {disconnect?: () => Promise<void>}}
      await win.exhHost?.disconnect?.()
    })
    for (let i = 0; i < 40 && crashSession.status() === 'ready'; i++) {
      await new Promise(r => setTimeout(r, 25))
    }
    assert.equal(crashSession.status(), 'crashed')
    assert.equal((await refusal(crashSession.readState))._tag, 'EngineCrashed')
    await run(crashSession.close)
    assert.deepEqual(await counts(), {active: 0, pending: 0})
  } finally {
    await engine.stop()
  }
})
