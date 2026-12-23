// Offline consistency check for historical production records and live pins.
// Run with node packages/setup/character/verify.ts. No private installation needed.
import assert from 'node:assert/strict'
import {posix} from 'node:path'
import catalog from './provenance.json' with {type: 'json'}
import files from '../pack-files.json' with {type: 'json'}
import pins from '../character-pins.json' with {type: 'json'}
import type {PackFile, Pin, PinnedSource} from '../types.ts'

interface Provenance {
  inputs: Record<string, Pin & {kind: string; path: string; sha1: string}>
  outputs: Record<string, {recipe: string; inputs: string[]; dependsOn?: string[]}>
  recipes: Record<string, unknown>
}

const {inputs, outputs, recipes} = catalog as unknown as Provenance
assert.equal(catalog.revision, pins.revision)
assert.equal(catalog.manifest.sha256, pins.manifestSha256)
const keys = Object.keys(files).filter(key => (files as Record<string, PackFile>)[key]!.group === 'character')
assert.deepEqual(Object.keys(outputs).sort(), keys.sort(), 'Character inventory differs from the pack manifest')

const used = new Set(),
  seen = new Set(),
  pending = new Set()
function visit(key: string) {
  if (seen.has(key)) return
  assert(!pending.has(key), 'Circular production dependency at ' + key)
  assert(Object.hasOwn(outputs, key), 'Unknown output ' + key)
  pending.add(key)
  const row = outputs[key]!
  assert(Object.hasOwn(recipes, row.recipe), 'Missing recipe for ' + key)
  assert(row.inputs.length || row.dependsOn?.length, 'Missing dependencies for ' + key)
  for (const name of row.inputs) {
    assert(Object.hasOwn(inputs, name), 'Unknown input ' + name + ' for ' + key)
    used.add(name)
  }
  for (const dependency of row.dependsOn ?? []) visit(dependency)
  pending.delete(key)
  seen.add(key)
}
keys.forEach(visit)
assert.deepEqual(used, new Set(Object.keys(inputs)), 'Unreferenced character inputs')

for (const [name, row] of Object.entries(inputs)) {
  assert(['source', 'gitdeps'].includes(row.kind), name)
  assert.equal(posix.basename(row.path), name)
  assert(!posix.isAbsolute(row.path) && !row.path.includes('\\') && !row.path.split('/').includes('..'), name)
  assert(Number.isSafeInteger(row.bytes) && row.bytes > 0, name)
  assert.match(row.sha256, /^[a-f0-9]{64}$/, name)
  assert.match(row.sha1, /^[a-f0-9]{40}$/, name)
  // New local readers can replace historical steps and omit their inputs.
  const pin = (pins.inputs as Record<string, PinnedSource>)[name]
  if (!pin) continue
  for (const field of ['path', 'bytes', 'sha256'] as const) assert.equal(row[field], pin[field], name + ' ' + field)
  if (row.kind === 'gitdeps') assert.equal(row.sha1, pin.blob, name + ' blob')
}
assert.ok(keys.every(key => !key.endsWith('.wasm')))
console.log('Verified character inventory for', seen.size, 'outputs and', used.size, 'direct inputs')
