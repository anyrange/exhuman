import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import * as Effect from 'effect/Effect'
import {scan} from '../../../../scripts/port/specifiers.mjs'
import * as EngineClock from '../../src/host/EngineClock.ts'
import {createHeadlessEyePlayback} from '../../src/host/boot.ts'

const engineRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')

test('index.html boots the shell-free host entry without editor shell assets', () => {
  const html = readFileSync(join(engineRoot, 'index.html'), 'utf8')
  assert.match(html, /data-entry="headless"/)
  assert.match(html, /src="\.\/src\/host\/boot\.ts"/)
  for (const forbidden of ['start.js', 'editor.ts', 'shell.js', 'editor.css', 'loading.css', 'widgets.css', 'licenses.css']) {
    assert.ok(!html.includes(forbidden), `index.html must not reference ${forbidden}`)
  }
})

test('boot.ts wires M3 host services without editor shell or static epic/tables imports', () => {
  const bootPath = join(engineRoot, 'src/host/boot.ts')
  const {specifiers} = scan(bootPath)
  const staticImports = specifiers.filter(s => s.kind === 'static').map(s => s.value)
  assert.ok(!staticImports.some(s => s.includes('tables.ts')), 'boot.ts must not statically import epic/tables.ts')
  assert.ok(!staticImports.some(s => s.includes('/app/')), 'boot.ts must not statically import app/ modules before catalog check')
  for (const required of [
    './Document.ts',
    './BodySolver.ts',
    './Stage.ts',
    './Groom.ts',
    './EngineSession.ts',
    './Capture.ts',
  ]) {
    assert.ok(staticImports.includes(required), `boot.ts must import ${required}`)
  }

  const allImports = specifiers.map(s => s.value)
  for (const forbidden of [
    'app/editor.ts',
    'app/shell.js',
    'app/frame.js',
    'app/dialogs.js',
    'app/projects.js',
    'app/overlay.js',
    'app/parts.js',
    'app/inspector.js',
    'app/eye-playback.ts',
    'app/measurement-preview.ts',
    'app/photo.ts',
    'app/reset.ts',
    'studio/stage.ts',
    'studio/view.ts',
    'hair-studio/epic-grooms.ts',
    'rig/schema.ts',
    'epic/identity-files.ts',
    'app/nixie/',
  ]) {
    assert.ok(!allImports.some(s => s.includes(forbidden)), `boot.ts must not import ${forbidden}`)
  }

  const source = readFileSync(bootPath, 'utf8')
  assert.ok(!source.includes('bindRuntime('), 'boot.ts must delegate solver/runtime operations to BodySolver, not bindRuntime')
  assert.ok(!source.includes('createStage('), 'boot.ts must delegate stage creation to Stage service')
  assert.ok(!source.includes('cameraTools('), 'boot.ts must delegate camera tools creation to Stage service')
})

test('createHeadlessEyePlayback uses EngineClock, supports nested still suspension and cancels on disposal', async t => {
  const frames = []
  const canceled = []
  globalThis.requestAnimationFrame = fn => frames.push(fn)
  globalThis.cancelAnimationFrame = id => canceled.push(id)
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })

  const samples = []
  await Effect.runPromise(
    Effect.gen(function* () {
      const clock = yield* EngineClock.EngineClock
      const eyes = createHeadlessEyePlayback(clock, sample => samples.push(sample))
      eyes.seed(() => 0.25)
      assert.equal(eyes.mode, 'off')

      // Off mode still() executes directly without scheduling frames.
      const direct = yield* Effect.promise(() => eyes.still(() => 'ok'))
      assert.equal(direct, 'ok')
      assert.equal(frames.length, 0)

      // Enabling idle mode schedules through EngineClock.
      eyes.set('idle')
      assert.equal(eyes.mode, 'idle')
      assert.equal(frames.length, 1)
      frames[0](16)
      assert.equal(samples.length, 1)
      assert.equal(typeof samples[0].x, 'number')
      assert.equal(frames.length, 2)

      // Nested still() suspends playback (draw(null)) and resumes only when outermost exits.
      yield* Effect.promise(() =>
        eyes.still(async () => {
          assert.equal(samples.at(-1), null)
          await eyes.still(async () => {
            assert.equal(samples.at(-1), null)
          })
          // Inner still exited, outer still holds suspension.
          assert.equal(frames.length, 2)
        }),
      )
      assert.equal(frames.length, 3)

      // Throwing inside still() still restores playback.
      yield* Effect.promise(() =>
        assert.rejects(
          () =>
            eyes.still(async () => {
              throw Error('still boom')
            }),
          /still boom/,
        ),
      )
      assert.equal(frames.length, 4)
    }).pipe(Effect.provide(EngineClock.layer)),
  )

  // Disposal of EngineClock cancels the last active frame handle (4).
  assert.ok(canceled.includes(4), `expected handle 4 to be canceled on disposal, got ${JSON.stringify(canceled)}`)
})
