// Runs real engine operations through the daemon and directly in the engine page. The goldens
// (`vp run golden:check`) compare the pixels; these tests check behaviour. Skips cleanly without
// installed character assets or Chrome.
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

async function makeIsolatedEnv(): Promise<{env: NodeJS.ProcessEnv; dir: string}> {
  const home = await mkdtemp(join(tmpdir(), 'exh-page-'))
  const work = await mkdtemp(join(tmpdir(), 'exh-page-work-'))
  tempDirs.push(home, work)
  const env: NodeJS.ProcessEnv = {...process.env, EXH_HOME: home}
  for (const name of ['EXH_PORT', 'EXH_VITE_PORT', 'EXH_SESSION']) delete env[name]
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

async function exercisePath() {
  const {env, dir} = await makeIsolatedEnv()
  const session = `parity-${process.pid}`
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
  const reopened = `reopen-${process.pid}`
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

test('the engine page boots, edits, undoes and restores', async t => {
  if (skip) return t.skip(skip)

  const engine = new EngineHost(() => {})
  try {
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
      canvasWidth: number
      canvasHeight: number
      viewpoint: unknown
    }>(() => {
      const host = document.querySelector('#view')
      return {
        path: location.pathname,
        entry: document.querySelector('#app')?.getAttribute('data-entry') ?? null,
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
    assert.equal(hostProbe.canvasWidth, 1024)
    assert.equal(hostProbe.canvasHeight, 1024)
    assert.ok(hostProbe.viewpoint)

    // Edit, undo and redo in the page (ctx.travel and EngineSession), replace and restore.
    const runInPageLifecycle = async () => {
      const sess = new Session(
        'inpage',
        {name: 'inpage', preset: 'neutral', createdAt: new Date().toISOString()},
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

    const life = await runInPageLifecycle()
    assert.equal(life.hasServices, true)
    const targets = (state: Record<string, unknown>) => state.targets as Record<string, number>
    const exposure = (state: Record<string, unknown> | null) =>
      (state?.look as {exposure?: number} | undefined)?.exposure
    assert.equal(targets(life.afterEdit)[1], 63)
    assert.equal(exposure(life.afterEdit), 0.25)
    assert.notEqual(exposure(life.afterUndo), 0.25)
    assert.equal(targets(life.afterUndo)[1], 63)
    assert.deepEqual(normalizeState(life.afterRedo), normalizeState(life.afterEdit))
    assert.equal(life.afterReplace.preset, 'asian')
    assert.equal(life.afterRestore.preset, 'neutral')
    assert.deepEqual(normalizeState(life.afterEffectUndo!), normalizeState(life.afterRestore))
    assert.equal(exposure(life.afterEffectRedo), -0.2)
  } finally {
    await engine.stop()
  }
})

async function exerciseEditUndoRestorePath() {
  const {env, dir} = await makeIsolatedEnv()
  const session = `history-${process.pid}`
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

test('edit, undo, redo, reset and restore through the daemon', async t => {
  if (skip) return t.skip(skip)
  const run = await exerciseEditUndoRestorePath()
  assert.notDeepEqual(run.editedMeasure, run.afterUndo2Measure)
  assert.notDeepEqual(run.afterUndo2State, run.afterRedo1State)
  assert.equal(run.resetState.preset, 'asian')
  assert.notEqual(Buffer.compare(run.editedPng, run.restoredPng), 0, 'the edits must change the picture')
})

test('measure, render, export, save and reopen through the daemon', async t => {
  if (skip) return t.skip(skip)
  const run = await exercisePath()
  assert.deepEqual(run.renderSize, {width: 256, height: 340})
  assert.ok(run.glb.skins > 0)
})

async function exerciseStageCaptureGroomPath() {
  const {env, dir} = await makeIsolatedEnv()
  const session = `m3-parity-${process.pid}`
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

test('stage framing, stills, sheets, hair settling and teardown', async t => {
  if (skip) return t.skip(skip)

  // 1) The services in the page:
  //    Stage framing, Groom.settle (lock bake + deterministic strand settle), Capture.still/sheet,
  //    and scoped teardown via exhHost.dispose().
  const engine = new EngineHost(() => {})
  try {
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
    await engine.stop()
  }

  // 2) The same through the CLI.
  const run = await exerciseStageCaptureGroomPath()
  const pictures = [run.transparentFace, run.bgThreeQuarter, run.explicitCam, run.sheet]
  for (const png of pictures) assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(new Set(pictures.map(png => png.toString('base64'))).size, pictures.length)
})

async function exerciseWardrobeMotionPath() {
  const {env, dir} = await makeIsolatedEnv()
  const session = `m4-parity-${process.pid}`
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

test('wardrobe, motion and foot lift, without cloth settling requests', async t => {
  if (skip) return t.skip(skip)

  // 1) The services in the page, and a foot lift.
  const engine = new EngineHost(() => {})
  try {
    const runFootLiftPath = async () => {
      const sess = new Session(
        'm4-footlift',
        {name: 'm4-footlift', preset: 'asian', createdAt: new Date().toISOString()},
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

            // Trigger foot lift under prefers-reduced-motion:reduce so it steps to phase=1 at once.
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

    const hostFoot = await runFootLiftPath()
    assert.equal(hostFoot.hasM4Services, true)
    assert.equal(hostFoot.hoodieFitStatus, 'Settling unavailable')
    assert.equal(hostFoot.bakeRejectedUnavailable, true)
    assert.deepEqual(hostFoot.clothFetchUrls, [], 'the page must not ask for cloth settling')
    assert.equal(hostFoot.liftedActive, true)
    assert.equal(hostFoot.liftedSide, 'left')
    assert.notEqual(
      hostFoot.liftedPng,
      hostFoot.restoredPng,
      'foot-lift render must visibly differ from the restored unlifted pose',
    )
    assert.equal(hostFoot.restoredActive, false)
  } finally {
    await engine.stop()
  }

  // 2) The same through the CLI.
  const run = await exerciseWardrobeMotionPath()
  assert.equal(run.listAfterLook.items.find(i => i.type === 'knitCrew')?.fit, 'Settling unavailable')
  assert.ok(
    !run.daemonLog.includes('http 503 /api/clothing/'),
    `the daemon log must contain no cloth settling requests:\n${run.daemonLog}`,
  )
  // Every step changes the picture.
  const steps = [run.addPng, run.dyePng, run.fitPng, run.removePng, run.animPlayPng, run.animStopPng, run.lookPng]
  for (const [i, png] of steps.entries()) {
    if (i) assert.notEqual(Buffer.compare(png, steps[i - 1]!), 0, `step ${i} must change the picture`)
  }
  assert.equal(Buffer.compare(run.animStopPng, run.removePng), 0, 'stopping restores the pose exactly')
})
