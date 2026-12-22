import assert from 'node:assert/strict'
import {readdirSync, readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {scan} from '../../../../scripts/port/specifiers.mjs'

const engineRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')

test('index.html boots the shell-free host entry without editor shell assets', () => {
  const html = readFileSync(join(engineRoot, 'index.html'), 'utf8')
  assert.match(html, /data-entry="headless"/)
  assert.match(html, /src="\.\/src\/host\/boot\.ts"/)
  for (const forbidden of [
    'start.js',
    'editor.ts',
    'shell.js',
    'editor.css',
    'loading.css',
    'widgets.css',
    'licenses.css',
  ]) {
    assert.ok(!html.includes(forbidden), `index.html must not reference ${forbidden}`)
  }
})

test('boot.ts wires M4 host services without editor shell, legacy clothing/motion/dynamics, or static epic/tables imports', () => {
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
    './Wardrobe.ts',
    './Motion.ts',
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
    'app/foot-lift.ts',
    'app/motion.ts',
    'app/dynamics.ts',
    'app/preview-bake.ts',
    'app/measurement-preview.ts',
    'app/photo.ts',
    'app/reset.ts',
    'clothing/workspace.ts',
    'clothing/library-prepare.ts',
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
  assert.ok(!source.includes('clothingWorkspace('), 'boot.ts must delegate wardrobe to Wardrobe service')
  assert.ok(!source.includes('motionPlayback('), 'boot.ts must delegate motion to Motion service')
  assert.ok(!source.includes('footLift('), 'boot.ts must delegate foot lift to Motion service')
  assert.ok(!source.includes('CaptureHooks'), 'boot.ts must not depend on CaptureHooks seam')
})

test('no file under src/host/ imports clothing/workspace.ts, app/motion.ts, app/dynamics.ts, or app/foot-lift.ts', () => {
  const hostDir = join(engineRoot, 'src/host')
  const hostFiles = readdirSync(hostDir).filter(name => name.endsWith('.ts'))
  const forbidden = ['clothing/workspace.ts', 'app/motion.ts', 'app/dynamics.ts', 'app/foot-lift.ts']
  for (const file of hostFiles) {
    const {specifiers} = scan(join(hostDir, file))
    for (const spec of specifiers) {
      for (const bad of forbidden) {
        assert.ok(!spec.value.includes(bad), `src/host/${file} must not import ${bad} (found ${spec.value})`)
      }
    }
  }
})
