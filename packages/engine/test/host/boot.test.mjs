import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {scan} from '../../../../scripts/specifiers/scan.mjs'

const engineRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')

test('index.html boots the host entry', () => {
  const html = readFileSync(join(engineRoot, 'index.html'), 'utf8')
  assert.match(html, /data-entry="headless"/)
  assert.match(html, /src="\.\/src\/host\/boot\.ts"/)
})

test('boot.ts wires the host services and loads the engine modules only after the catalog check', () => {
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
  for (const forbidden of ['app/photo.ts', 'studio/stage.ts', 'studio/view.ts', 'hair-studio/epic-grooms.ts', 'rig/schema.ts']) {
    assert.ok(!allImports.some(s => s.includes(forbidden)), `boot.ts must leave ${forbidden} to its service`)
  }

  const source = readFileSync(bootPath, 'utf8')
  assert.ok(!source.includes('bindRuntime('), 'boot.ts must delegate solver/runtime operations to BodySolver, not bindRuntime')
  assert.ok(!source.includes('createStage('), 'boot.ts must delegate stage creation to Stage service')
  assert.ok(!source.includes('cameraTools('), 'boot.ts must delegate camera tools creation to Stage service')
})
