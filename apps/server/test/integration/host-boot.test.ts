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

// These tests compare editor.html with EXH_ENGINE_HOST=1. EXH_ENGINE_RPC=1 also selects index.html, so
// an inherited value would make them compare the new page with itself.
delete process.env.EXH_ENGINE_RPC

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

    // Direct in-page parity for edit, in-page undo/redo (ctx.travel / EngineSession), replace, and restore.
    const runInPageLifecycle = async (flag: '0' | '1') => {
      if (flag === '1') process.env.EXH_ENGINE_HOST = '1'
      else delete process.env.EXH_ENGINE_HOST
      const sess = new Session(
        `inpage-${flag}`,
        {name: `inpage-${flag}`, preset: 'neutral', createdAt: new Date().toISOString()},
        engine,
        new EventEmitter(),
        () => {},
      )
      await sess.openPage('neutral')
      try {
        return await sess.evaluate<{
          hasServices: boolean
          afterEdit: Record<string, unknown>
          afterUndo: Record<string, unknown>
          afterRedo: Record<string, unknown>
          afterReplace: Record<string, unknown>
          afterRestore: Record<string, unknown>
          afterEffectUndo: Record<string, unknown> | null
          afterEffectRedo: Record<string, unknown> | null
          historyDepth: {undo: number; redo: number}
        }>(async () => {
          const w = window as unknown as {
            exh: {
              s: Record<string, unknown>
              undo: unknown[]
              redo: unknown[]
              travel: (dir: number) => Promise<void> | undefined
            }
            exhHost?: {
              document?: unknown
              bodySolver?: unknown
              session?: {
                edit: (write: (s: Record<string, unknown>) => void) => unknown
                undo: unknown
                redo: unknown
                status: unknown
              }
              runEffect?: <T>(eff: unknown) => Promise<T>
            }
            exhuman: {
              snapshot: () => Record<string, unknown>
              edit: (write: (s: Record<string, unknown>) => void, opts?: Record<string, unknown>) => Promise<void>
              replace: (state: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<unknown>
              restore: (state: Record<string, unknown>) => Promise<void>
              modules: {
                engineFor: (k: string) => Promise<{library: unknown}>
                stateFor: (id: string, engine: string, lib: unknown) => Record<string, unknown>
              }
            }
          }
          const h = w.exhuman
          const base = h.snapshot()

          await h.edit(
            s => {
              ;(s.targets as Record<string, number>)[1] = 63
            },
            {measure: true},
          )
          await h.edit(s => {
            ;(s.look as Record<string, unknown>).exposure = 0.25
          })
          const afterEdit = h.snapshot()

          await w.exh.travel(-1)
          const afterUndo = h.snapshot()

          await w.exh.travel(1)
          const afterRedo = h.snapshot()

          const eng = await h.modules.engineFor('epic')
          const asian = h.modules.stateFor('asian', 'epic', eng.library)
          await h.replace(asian, {fit: true, keep: false})
          const afterReplace = h.snapshot()

          await h.restore(base)
          const afterRestore = h.snapshot()

          let afterEffectUndo: Record<string, unknown> | null = null
          let afterEffectRedo: Record<string, unknown> | null = null
          const hasServices = Boolean(w.exhHost?.document && w.exhHost?.bodySolver && w.exhHost?.session)
          if (w.exhHost?.session && w.exhHost.runEffect) {
            const status = await w.exhHost.runEffect<{ready: boolean; busy: boolean}>(w.exhHost.session.status)
            if (!status.ready || status.busy) throw Error('EngineSession status not ready/idle')
            await w.exhHost.runEffect(
              w.exhHost.session.edit(s => {
                ;(s.look as Record<string, unknown>).exposure = -0.2
              }),
            )
            await w.exhHost.runEffect(w.exhHost.session.undo)
            afterEffectUndo = h.snapshot()
            await w.exhHost.runEffect(w.exhHost.session.redo)
            afterEffectRedo = h.snapshot()
          }

          return {
            hasServices,
            afterEdit,
            afterUndo,
            afterRedo,
            afterReplace,
            afterRestore,
            afterEffectUndo,
            afterEffectRedo,
            historyDepth: {undo: w.exh.undo.length, redo: w.exh.redo.length},
          }
        })
      } finally {
        await sess.close()
      }
    }

    const defaultLife = await runInPageLifecycle('0')
    const hostLife = await runInPageLifecycle('1')
    assert.equal(defaultLife.hasServices, false)
    assert.equal(hostLife.hasServices, true)
    assert.deepEqual(normalizeState(hostLife.afterEdit), normalizeState(defaultLife.afterEdit))
    assert.deepEqual(normalizeState(hostLife.afterUndo), normalizeState(defaultLife.afterUndo))
    assert.deepEqual(normalizeState(hostLife.afterRedo), normalizeState(defaultLife.afterRedo))
    assert.deepEqual(normalizeState(hostLife.afterReplace), normalizeState(defaultLife.afterReplace))
    assert.deepEqual(normalizeState(hostLife.afterRestore), normalizeState(defaultLife.afterRestore))
    assert.deepEqual(normalizeState(hostLife.afterEffectUndo!), normalizeState(hostLife.afterRestore))
    assert.equal((hostLife.afterEffectRedo!.look as Record<string, unknown>).exposure, -0.2)
  } finally {
    if (prevFlag === undefined) delete process.env.EXH_ENGINE_HOST
    else process.env.EXH_ENGINE_HOST = prevFlag
    await engine.stop()
  }
})

async function exerciseEditUndoRestorePath(flag: '0' | '1') {
  const {env, dir} = await makeIsolatedEnv(flag)
  const session = `history-${flag}-${process.pid}`
  const opened = await ok(['session.open', session, '--preset', 'neutral', '--replace'], env, dir)
  assert.equal(opened.status, 'ready')

  await ok(['-s', session, 'snapshot.create', 'base'], env, dir)
  const baseState = await ok(['-s', session, 'state.get'], env, dir)

  // Three distinct edits: measure edit, expression edit, low-level state.set edit.
  await ok(['-s', session, 'body.set', 'waist=64', '--pin', 'height'], env, dir)
  await ok(['-s', session, 'face.expression', 'smile=0.7'], env, dir)
  await ok(['-s', session, 'state.set', 'look.exposure', '0.35'], env, dir)
  await ok(['-s', session, 'snapshot.create', 'edited'], env, dir)

  const editedState = await ok(['-s', session, 'state.get'], env, dir)
  const editedMeasure = await ok(['-s', session, 'body.measure'], env, dir)
  const editedPngPath = join(dir, 'edited.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '340', '--out', editedPngPath], env, dir)
  const editedPng = await readFile(editedPngPath)

  // Multi-step undo -> verify state & measurements -> redo step by step -> verify exact render parity.
  const undo2 = await ok(['-s', session, 'undo', '2'], env, dir)
  assert.equal((undo2.undone as unknown[]).length, 2)
  const afterUndo2State = await ok(['-s', session, 'state.get'], env, dir)
  const afterUndo2Measure = await ok(['-s', session, 'body.measure'], env, dir)

  const redo1 = await ok(['-s', session, 'redo', '1'], env, dir)
  assert.equal((redo1.redone as unknown[]).length, 1)
  const afterRedo1State = await ok(['-s', session, 'state.get'], env, dir)

  await ok(['-s', session, 'redo', '1'], env, dir)
  const afterRedo2State = await ok(['-s', session, 'state.get'], env, dir)
  assert.deepEqual(
    normalizeState(afterRedo2State.value as Record<string, unknown>),
    normalizeState(editedState.value as Record<string, unknown>),
  )
  const redonePngPath = join(dir, 'redone.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '340', '--out', redonePngPath], env, dir)
  const redonePng = await readFile(redonePngPath)
  assert.equal(Buffer.compare(redonePng, editedPng), 0, 'redo must reproduce byte-identical render')

  // Replace via session.reset, then undo back to edited state.
  await ok(['-s', session, 'session.reset', '--preset', 'asian'], env, dir)
  const resetState = await ok(['-s', session, 'state.get'], env, dir)
  await ok(['-s', session, 'undo', '1'], env, dir)
  const afterResetUndoState = await ok(['-s', session, 'state.get'], env, dir)
  assert.deepEqual(
    normalizeState(afterResetUndoState.value as Record<string, unknown>),
    normalizeState(editedState.value as Record<string, unknown>),
  )

  // Exact restore to base snapshot, then verify atomic batch rollback preserves base state.
  const restored = await ok(['-s', session, 'snapshot.restore', 'base'], env, dir)
  assert.equal(restored.exact, true)
  const restoredState = await ok(['-s', session, 'state.get'], env, dir)
  assert.deepEqual(
    normalizeState(restoredState.value as Record<string, unknown>),
    normalizeState(baseState.value as Record<string, unknown>),
  )
  const restoredPngPath = join(dir, 'restored.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '340', '--out', restoredPngPath], env, dir)
  const restoredPng = await readFile(restoredPngPath)

  const failedBatch = await exh(
    [
      '-s',
      session,
      'run',
      '--input',
      JSON.stringify({
        commands: [
          {command: 'face.expression', input: {values: {smile: 0.9}}},
          {command: 'body.set', input: {values: {nonexistentControl: 99}}},
        ],
      }),
    ],
    env,
    dir,
  )
  assert.notEqual(failedBatch.code, 0)
  const afterRollbackState = await ok(['-s', session, 'state.get'], env, dir)
  assert.deepEqual(
    normalizeState(afterRollbackState.value as Record<string, unknown>),
    normalizeState(baseState.value as Record<string, unknown>),
  )

  await ok(['-s', session, 'session.close', '--forget'], env, dir)

  return {
    editedState: normalizeState(editedState.value as Record<string, unknown>),
    editedMeasure,
    afterUndo2State: normalizeState(afterUndo2State.value as Record<string, unknown>),
    afterUndo2Measure,
    afterRedo1State: normalizeState(afterRedo1State.value as Record<string, unknown>),
    resetState: normalizeState(resetState.value as Record<string, unknown>),
    restoredState: normalizeState(restoredState.value as Record<string, unknown>),
    editedPng,
    restoredPng,
  }
}

test('edit, undo/redo, replace, and restore match identically between default and EXH_ENGINE_HOST=1', async t => {
  if (skip) return t.skip(skip)
  const baseline = await exerciseEditUndoRestorePath('0')
  const flagged = await exerciseEditUndoRestorePath('1')

  assert.deepEqual(flagged.editedState, baseline.editedState)
  assert.deepEqual(flagged.editedMeasure, baseline.editedMeasure)
  assert.deepEqual(flagged.afterUndo2State, baseline.afterUndo2State)
  assert.deepEqual(flagged.afterUndo2Measure, baseline.afterUndo2Measure)
  assert.deepEqual(flagged.afterRedo1State, baseline.afterRedo1State)
  assert.deepEqual(flagged.resetState, baseline.resetState)
  assert.deepEqual(flagged.restoredState, baseline.restoredState)
  assert.equal(Buffer.compare(flagged.editedPng, baseline.editedPng), 0, 'edited PNG must match across both paths')
  assert.equal(
    Buffer.compare(flagged.restoredPng, baseline.restoredPng),
    0,
    'restored PNG must match across both paths',
  )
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

async function exerciseStageCaptureGroomPath(flag: '0' | '1') {
  const {env, dir} = await makeIsolatedEnv(flag)
  const session = `m3-parity-${flag}-${process.pid}`
  const opened = await ok(['session.open', session, '--preset', 'asian', '--replace'], env, dir)
  assert.equal(opened.status, 'ready')

  // Procedural hybrid hair (triggers lock bake) + tint + scene lighting + pose head turn (triggers shake).
  await ok(['-s', session, 'hair.set', 'waves', '--color', '#975b3d'], env, dir)
  await ok(['-s', session, 'scene.light', 'daylight', 'exposure=0.2'], env, dir)
  await ok(['-s', session, 'pose.set', 'contrapposto'], env, dir)

  // Transparent face close-up, solid-background three-quarter, explicit camera, and labelled contact sheet.
  const transparentFacePath = join(dir, 'face-transparent.png')
  await ok(
    [
      '-s',
      session,
      'render',
      'face',
      '--transparent',
      '--width',
      '256',
      '--height',
      '256',
      '--out',
      transparentFacePath,
    ],
    env,
    dir,
  )
  const bgThreeQuarterPath = join(dir, 'three-quarter-bg.png')
  await ok(
    [
      '-s',
      session,
      'render',
      'three-quarter',
      '--background',
      '#202020',
      '--width',
      '256',
      '--height',
      '320',
      '--out',
      bgThreeQuarterPath,
    ],
    env,
    dir,
  )
  const explicitCamPath = join(dir, 'explicit-cam.png')
  await ok(
    [
      '-s',
      session,
      'render',
      '--camera',
      JSON.stringify({position: [0.35, 1.52, 0.75], target: [0, 1.5, 0]}),
      '--width',
      '256',
      '--height',
      '256',
      '--out',
      explicitCamPath,
    ],
    env,
    dir,
  )
  const sheetPath = join(dir, 'sheet.png')
  await ok(
    [
      '-s',
      session,
      'render.sheet',
      '--views',
      'front,face,back',
      '--tileWidth',
      '160',
      '--tileHeight',
      '200',
      '--out',
      sheetPath,
    ],
    env,
    dir,
  )

  const state = await ok(['-s', session, 'state.get'], env, dir)
  await ok(['-s', session, 'session.close', '--forget'], env, dir)

  return {
    state: normalizeState(state.value as Record<string, unknown>),
    transparentFace: await readFile(transparentFacePath),
    bgThreeQuarter: await readFile(bgThreeQuarterPath),
    explicitCam: await readFile(explicitCamPath),
    sheet: await readFile(sheetPath),
  }
}

test('Stage framing, Capture stills/sheets, Groom.settle, and teardown match across default and EXH_ENGINE_HOST=1', async t => {
  if (skip) return t.skip(skip)

  // 1) Direct in-page M3 service verification on EXH_ENGINE_HOST=1:
  //    Stage framing, Groom.settle (lock bake + deterministic strand settle), Capture.still/sheet,
  //    and scoped teardown via exhHost.dispose().
  const engine = new EngineHost(() => {})
  const prevFlag = process.env.EXH_ENGINE_HOST
  try {
    process.env.EXH_ENGINE_HOST = '1'
    const sess = new Session(
      'm3-services-probe',
      {name: 'm3-services-probe', preset: 'neutral', createdAt: new Date().toISOString()},
      engine,
      new EventEmitter(),
      () => {},
    )
    await sess.openPage('neutral')
    try {
      const probe = await sess.evaluate<{
        hasM3Services: boolean
        installedCount: number
        wavesSettle: {settled: boolean; lockBaked: boolean; mode: string}
        casualSettle: {settled: boolean; steps: number; mode: string; ms: number}
        stillInfo: {format: string; width: number; height: number; settling: boolean; floorVisibleAfter: boolean}
        sheetInfo: {format: string; width: number; height: number}
        framedCrop: string
        mountedAfterDispose: boolean
        canvasCountAfterDispose: number
      }>(async () => {
        const w = window as unknown as {
          exh: {
            s: Record<string, unknown>
            stage: {floors: Array<{visible: boolean}>}
          }
          exhHost?: {
            stage?: {
              isMountedSync: () => boolean
              cropSync: () => string
              camera: {
                focus: (crop: string, opts?: {animated?: boolean}) => void
                orient: (view: string, animated?: boolean) => void
                save: () => {crop: string}
              }
            }
            groom?: {
              installed: unknown
              settle: (opts?: Record<string, unknown>) => unknown
              isSettlingSync: () => boolean
            }
            capture?: {
              still: (opts?: Record<string, unknown>) => unknown
              sheet: (tiles: unknown[], opts: Record<string, unknown>) => unknown
            }
            runEffect: <T>(eff: unknown) => Promise<T>
            dispose: () => Promise<void>
          }
          exhuman: {
            snapshot: () => Record<string, unknown>
            edit: (write: (s: Record<string, unknown>) => void) => Promise<void>
            replace: (state: Record<string, unknown>) => Promise<unknown>
            modules: {
              installedGrooms: () => Promise<Array<{cut: string; name: string; id: string}>>
              groomSettings: (cut: string) => Record<string, unknown>
            }
          }
        }
        const host = w.exhHost
        const hasM3Services = Boolean(host?.stage && host?.groom && host?.capture)
        if (!host?.stage || !host.groom || !host.capture) {
          throw Error('M3 Effect services missing from window.exhHost')
        }

        const installed = await host.runEffect<Array<{cut: string; name: string; id: string}>>(host.groom.installed)

        // Procedural hybrid hair -> Groom.settle drives lock bake directly without sleeps.
        const wavesNext = w.exhuman.snapshot()
        Object.assign(wavesNext.look as Record<string, unknown>, {
          hair: 'studio',
          groom: {...structuredClone(w.exhuman.modules.groomSettings('waves')), title: 'Waves'},
          hairColor: '#975b3d',
          showHair: true,
          head: 'none',
          shade: 'studio',
        })
        await w.exhuman.replace(wavesNext)
        const wavesSettle = await host.runEffect<{settled: boolean; lockBaked: boolean; mode: string}>(
          host.groom.settle(),
        )

        // Epic strand groom + head rotation -> Groom.settle settles synchronously from t=0.
        const casual = installed.find(g => g.cut === 'Hair_S_Casual')
        if (!casual) throw Error('Hair_S_Casual missing from installed grooms')
        const casualNext = w.exhuman.snapshot()
        Object.assign(casualNext.look as Record<string, unknown>, {
          hair: 'studio',
          groom: {
            ...structuredClone(w.exhuman.modules.groomSettings(casual.cut)),
            title: casual.name,
            libraryId: casual.id,
          },
          hairColor: '#7b4731',
          showHair: true,
          head: 'none',
          shade: 'studio',
        })
        await w.exhuman.replace(casualNext)
        await w.exhuman.edit(s => {
          s.pose = 'contrapposto'
        })
        const t0 = performance.now()
        const casualRes = await host.runEffect<{settled: boolean; steps: number; mode: string}>(host.groom.settle())
        const casualMs = Math.round(performance.now() - t0)

        // Stage framing + Capture.still (transparent hides & restores floors) + Capture.sheet.
        host.stage.camera.focus('head', {animated: false})
        host.stage.camera.orient('threeQuarter', false)
        const framedCrop = host.stage.cropSync()

        const still = await host.runEffect<{
          format: string
          width: number
          height: number
          base64: string
          settling: boolean
        }>(host.capture.still({view: 'front', crop: 'head', width: 192, height: 192, transparent: true}))
        const floorVisibleAfter = w.exh.stage.floors.every(f => f.visible)

        const sheet = await host.runEffect<{format: string; width: number; height: number}>(
          host.capture.sheet(
            [
              {label: 'head-1', base64: still.base64},
              {label: 'head-2', base64: still.base64},
            ],
            {columns: 2, tileWidth: 128, tileHeight: 128},
          ),
        )

        // Scoped disposal tears down the WebGL stage and removes its canvas cleanly.
        await host.dispose()
        const mountedAfterDispose = host.stage.isMountedSync()
        const canvasCountAfterDispose = document.querySelectorAll('#view canvas').length

        return {
          hasM3Services,
          installedCount: installed.length,
          wavesSettle,
          casualSettle: {...casualRes, ms: casualMs},
          stillInfo: {
            format: still.format,
            width: still.width,
            height: still.height,
            settling: still.settling,
            floorVisibleAfter,
          },
          sheetInfo: sheet,
          framedCrop,
          mountedAfterDispose,
          canvasCountAfterDispose,
        }
      })

      assert.equal(probe.hasM3Services, true)
      assert.ok(probe.installedCount >= 1)
      assert.equal(probe.wavesSettle.settled, true)
      assert.equal(probe.wavesSettle.lockBaked, true)
      assert.equal(probe.casualSettle.settled, true)
      assert.equal(probe.casualSettle.mode, 'strands')
      assert.equal(probe.casualSettle.steps, 432)
      assert.ok(
        probe.casualSettle.ms < 2000,
        `synchronous strand settle should beat 3.6s rAF, took ${probe.casualSettle.ms}ms`,
      )
      assert.equal(probe.framedCrop, 'head')
      assert.equal(probe.stillInfo.format, 'png')
      assert.equal(probe.stillInfo.settling, false)
      assert.equal(probe.stillInfo.floorVisibleAfter, true)
      assert.equal(probe.sheetInfo.format, 'png')
      assert.equal(probe.sheetInfo.width, 256)
      assert.equal(probe.mountedAfterDispose, false)
      assert.equal(probe.canvasCountAfterDispose, 0)
    } finally {
      await sess.close()
    }
  } finally {
    if (prevFlag === undefined) delete process.env.EXH_ENGINE_HOST
    else process.env.EXH_ENGINE_HOST = prevFlag
    await engine.stop()
  }

  // 2) Full CLI render/sheet/hair parity comparing default editor.html vs EXH_ENGINE_HOST=1.
  const baseline = await exerciseStageCaptureGroomPath('0')
  const flagged = await exerciseStageCaptureGroomPath('1')
  assert.deepEqual(flagged.state, baseline.state)
  assert.equal(
    Buffer.compare(flagged.transparentFace, baseline.transparentFace),
    0,
    'transparent face PNG must match across both boot paths',
  )
  assert.equal(
    Buffer.compare(flagged.bgThreeQuarter, baseline.bgThreeQuarter),
    0,
    'solid-background three-quarter PNG must match across both boot paths',
  )
  assert.equal(
    Buffer.compare(flagged.explicitCam, baseline.explicitCam),
    0,
    'explicit-camera PNG must match across both boot paths',
  )
  assert.equal(
    Buffer.compare(flagged.sheet, baseline.sheet),
    0,
    'labelled contact sheet PNG must match across both boot paths',
  )
})

async function exerciseWardrobeMotionPath(flag: '0' | '1') {
  const {env, dir} = await makeIsolatedEnv(flag)
  const session = `m4-parity-${flag}-${process.pid}`
  const opened = await ok(['session.open', session, '--preset', 'asian', '--replace'], env, dir)
  assert.equal(opened.status, 'ready')

  // 1) clothing.add + render
  await ok(['-s', session, 'clothing.add', 'hoodie', '--color', '#3d5a80'], env, dir)
  await ok(['-s', session, 'clothing.add', 'boots'], env, dir)
  const addPngPath = join(dir, 'after-add.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', addPngPath], env, dir)

  // 2) clothing.dye + render
  await ok(['-s', session, 'clothing.dye', 'boots', '#222222'], env, dir)
  const dyePngPath = join(dir, 'after-dye.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', dyePngPath], env, dir)

  // 3) clothing.fit + render
  await ok(['-s', session, 'clothing.fit', 'hoodie', 'ease=25'], env, dir)
  const fitPngPath = join(dir, 'after-fit.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', fitPngPath], env, dir)

  // 4) clothing.remove + render
  await ok(['-s', session, 'clothing.remove', 'boots'], env, dir)
  const removePngPath = join(dir, 'after-remove.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', removePngPath], env, dir)

  // 5) animation.play (with fitted hoodie still worn to exercise cloth playback baking) + render
  const played = await ok(['-s', session, 'animation.play', 'Idle', '--time', '1.5'], env, dir)
  assert.equal(played.clip, 'Idle')
  assert.equal(played.playing, false)
  const animPlayPngPath = join(dir, 'after-anim-play.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', animPlayPngPath], env, dir)

  // 6) animation.stop + render
  await ok(['-s', session, 'animation.stop'], env, dir)
  const animStopPngPath = join(dir, 'after-anim-stop.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', animStopPngPath], env, dir)

  // 7) clothing.look + clothing.list + render
  await ok(['-s', session, 'clothing.look', 'heather'], env, dir)
  const listAfterLook = await ok(['-s', session, 'clothing.list'], env, dir)
  const lookPngPath = join(dir, 'after-look.png')
  await ok(['-s', session, 'render', '--width', '256', '--height', '320', '--out', lookPngPath], env, dir)

  const state = await ok(['-s', session, 'state.get'], env, dir)
  await ok(['-s', session, 'session.close', '--forget'], env, dir)

  let daemonLog = ''
  try {
    daemonLog = await readFile(join(env.EXH_HOME!, 'daemon.log'), 'utf8')
  } catch {
    // Log file may not exist if daemon logged nothing.
  }

  return {
    state: normalizeState(state.value as Record<string, unknown>),
    listAfterLook: listAfterLook as {
      shown: boolean
      items: Array<{type: string; visible: boolean; fit: string | null}>
    },
    daemonLog,
    addPng: await readFile(addPngPath),
    dyePng: await readFile(dyePngPath),
    fitPng: await readFile(fitPngPath),
    removePng: await readFile(removePngPath),
    lookPng: await readFile(lookPngPath),
    animPlayPng: await readFile(animPlayPngPath),
    animStopPng: await readFile(animStopPngPath),
  }
}

test('Wardrobe, Motion, foot lift, and zero-503 cloth settling match across default and EXH_ENGINE_HOST=1', async t => {
  if (skip) return t.skip(skip)

  // 1) In-page M4 service probe + pose-with-foot-lift render parity across both boot paths.
  const engine = new EngineHost(() => {})
  const prevFlag = process.env.EXH_ENGINE_HOST
  try {
    const runFootLiftPath = async (flag: '0' | '1') => {
      if (flag === '1') process.env.EXH_ENGINE_HOST = '1'
      else delete process.env.EXH_ENGINE_HOST
      const sess = new Session(
        `m4-footlift-${flag}`,
        {name: `m4-footlift-${flag}`, preset: 'asian', createdAt: new Date().toISOString()},
        engine,
        new EventEmitter(),
        () => {},
      )
      await sess.openPage('asian')
      try {
        const result = await sess.evaluate<{
          hasM4Services: boolean
          hoodieFitStatus: string | null
          bakeRejectedUnavailable: boolean
          clothFetchUrls: string[]
          liftedActive: boolean
          liftedSide: string | null
          liftedPng: string
          restoredActive: boolean
          restoredPng: string
        }>(async () => {
          const origFetch = window.fetch
          const origMatchMedia = window.matchMedia
          const clothFetchUrls: string[] = []
          window.fetch = (input, init) => {
            const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
            if (url.includes('/api/clothing/bake') || url.includes('/api/clothing/nedo')) {
              clothFetchUrls.push(url)
            }
            return origFetch(input, init)
          }
          window.matchMedia = ((query: string) => ({
            matches: query.includes('prefers-reduced-motion'),
            media: query,
            onchange: null,
            addListener() {},
            removeListener() {},
            addEventListener() {},
            removeEventListener() {},
            dispatchEvent: () => false,
          })) as typeof window.matchMedia

          try {
            const w = window as unknown as {
              exh: {
                s: {wardrobe?: {items: Array<{id: string; type: string}>}}
                footLift: {
                  active: boolean
                  side: string | null
                  toggle: (side: 'left' | 'right') => void
                  cancel: (redraw?: boolean) => void
                }
                setPose: (id: string) => void
              }
              exhHost?: {
                wardrobe?: {
                  addGarment: (garment: string, opts?: Record<string, unknown>) => unknown
                  restStatusSync: (id: string) => string | undefined
                  bakeDrape: (id?: string) => unknown
                }
                motion?: {
                  setEyeMode: (mode: string) => unknown
                  eyeModeSync: () => string
                }
                runEffect: <T>(eff: unknown) => Promise<T>
              }
              exhuman: {
                idle: () => Promise<void>
                edit: (write: (s: Record<string, unknown>) => void) => Promise<void>
                render: (opts: Record<string, unknown>) => Promise<{base64: string}>
              }
            }

            const hasM4Services = Boolean(w.exhHost?.wardrobe && w.exhHost?.motion)

            await w.exhuman.idle()
            w.exh.setPose('contrapposto')
            await w.exhuman.idle()

            // Trigger foot lift under prefers-reduced-motion:reduce so both paths step deterministically to phase=1.
            w.exh.footLift.toggle('left')
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const liftedActive = w.exh.footLift.active
            const liftedSide = w.exh.footLift.side
            const lifted = await w.exhuman.render({view: 'front', crop: 'feet', width: 256, height: 256})

            w.exh.footLift.cancel(true)
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const restoredActive = w.exh.footLift.active
            const restored = await w.exhuman.render({view: 'front', crop: 'feet', width: 256, height: 256})

            // Verify direct M4 Effect services (Wardrobe zero-503 status/bake + Motion eye mode) after parity renders.
            let hoodieFitStatus: string | null = null
            let bakeRejectedUnavailable = false
            if (w.exhHost?.wardrobe && w.exhHost?.motion) {
              const added = await w.exhHost.runEffect<{id: string}>(
                w.exhHost.wardrobe.addGarment('hoodie', {color: '#3d5a80'}),
              )
              hoodieFitStatus = w.exhHost.wardrobe.restStatusSync(added.id) ?? null
              try {
                await w.exhHost.runEffect(w.exhHost.wardrobe.bakeDrape(added.id))
              } catch (error) {
                bakeRejectedUnavailable =
                  String(error).includes('settlingUnavailable') || String(error).includes('unavailable')
              }
              await w.exhHost.runEffect(w.exhHost.motion.setEyeMode('idle'))
              if (w.exhHost.motion.eyeModeSync() !== 'idle') throw Error('Motion eye mode failed to switch to idle')
              await w.exhHost.runEffect(w.exhHost.motion.setEyeMode('off'))
            }

            return {
              hasM4Services,
              hoodieFitStatus,
              bakeRejectedUnavailable,
              clothFetchUrls,
              liftedActive,
              liftedSide,
              liftedPng: lifted.base64,
              restoredActive,
              restoredPng: restored.base64,
            }
          } finally {
            window.fetch = origFetch
            window.matchMedia = origMatchMedia
          }
        })
        return result
      } finally {
        await sess.close()
      }
    }

    const defaultFoot = await runFootLiftPath('0')
    const hostFoot = await runFootLiftPath('1')
    assert.equal(defaultFoot.hasM4Services, false)
    assert.equal(hostFoot.hasM4Services, true)
    assert.equal(hostFoot.hoodieFitStatus, 'Settling unavailable')
    assert.equal(hostFoot.bakeRejectedUnavailable, true)
    assert.deepEqual(hostFoot.clothFetchUrls, [], 'EXH_ENGINE_HOST=1 must not send HTTP 503 cloth settling requests')
    assert.equal(hostFoot.liftedActive, true)
    assert.equal(hostFoot.liftedSide, 'left')
    assert.equal(defaultFoot.liftedActive, true)
    assert.equal(defaultFoot.liftedSide, 'left')
    assert.equal(
      Buffer.compare(Buffer.from(hostFoot.liftedPng, 'base64'), Buffer.from(defaultFoot.liftedPng, 'base64')),
      0,
      'foot-lift pose render must match identically across both boot paths',
    )
    assert.notEqual(
      hostFoot.liftedPng,
      hostFoot.restoredPng,
      'foot-lift render must visibly differ from the restored unlifted pose',
    )
    assert.equal(hostFoot.restoredActive, false)
    assert.equal(
      Buffer.compare(Buffer.from(hostFoot.restoredPng, 'base64'), Buffer.from(defaultFoot.restoredPng, 'base64')),
      0,
      'restored pose render after foot-lift cancel must match identically across both boot paths',
    )
  } finally {
    if (prevFlag === undefined) delete process.env.EXH_ENGINE_HOST
    else process.env.EXH_ENGINE_HOST = prevFlag
    await engine.stop()
  }

  // 2) Full CLI Wardrobe & Motion parity comparing default editor.html vs EXH_ENGINE_HOST=1.
  const baseline = await exerciseWardrobeMotionPath('0')
  const flagged = await exerciseWardrobeMotionPath('1')

  assert.deepEqual(flagged.state, baseline.state)
  assert.equal(
    flagged.listAfterLook.items.find(i => i.type === 'knitCrew')?.fit,
    'Settling unavailable',
    'EXH_ENGINE_HOST=1 must report Settling unavailable immediately for fitted garments',
  )
  assert.ok(
    !flagged.daemonLog.includes('http 503 /api/clothing/'),
    `EXH_ENGINE_HOST=1 daemon log must contain zero 503 cloth settling requests:\n${flagged.daemonLog}`,
  )
  assert.equal(Buffer.compare(flagged.addPng, baseline.addPng), 0, 'after-add PNG must match across both paths')
  assert.equal(Buffer.compare(flagged.dyePng, baseline.dyePng), 0, 'after-dye PNG must match across both paths')
  assert.equal(Buffer.compare(flagged.fitPng, baseline.fitPng), 0, 'after-fit PNG must match across both paths')
  assert.equal(
    Buffer.compare(flagged.removePng, baseline.removePng),
    0,
    'after-remove PNG must match across both paths',
  )
  assert.equal(Buffer.compare(flagged.lookPng, baseline.lookPng), 0, 'after-look PNG must match across both paths')
  assert.equal(
    Buffer.compare(flagged.animPlayPng, baseline.animPlayPng),
    0,
    'after-anim-play PNG must match across both paths',
  )
  assert.equal(
    Buffer.compare(flagged.animStopPng, baseline.animStopPng),
    0,
    'after-anim-stop PNG must match across both paths',
  )
  assert.notEqual(
    Buffer.compare(flagged.animPlayPng, flagged.animStopPng),
    0,
    'animation.play frame must differ from animation.stop restored pose',
  )
})
