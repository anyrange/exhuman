// The pins, recipes and catalogs name the same files. This needs no private installation.
import {posix} from 'node:path'
import {describe, expect, it} from 'vite-plus/test'
import {characterPackages, generatedKeys, missingCharacter, requiredKeys, sourceHost} from '../character-catalog.ts'
import handles from '../character-dna/handles.json' with {type: 'json'}
import dna from '../character-dna/recipe.json' with {type: 'json'}
import decoder from '../character-grooms/decoder-pins.json' with {type: 'json'}
import materials from '../character-materials/recipe.json' with {type: 'json'}
import motion from '../character-motion/recipe.json' with {type: 'json'}
import pins from '../character-pins.json' with {type: 'json'}
import rig from '../character-rig/recipe.json' with {type: 'json'}
import surfaces from '../character-surfaces/recipe.json' with {type: 'json'}
import provenance from '../character/provenance.json' with {type: 'json'}
import {bodyInput} from '../character-body/dna.ts'
import grooms from '../epic-grooms.json' with {type: 'json'}
import {packFile, packFiles} from '../pack-files.ts'
import {sourcePin, sourcePins} from '../source-pins.ts'
import type {Pin} from '../types.ts'

const sha256 = /^[a-f0-9]{64}$/
const groups = Object.values(characterPackages)

it('the groups build in dependency order and make everything a character needs', () => {
  expect(groups[0]?.id).toBe('body')
  expect(generatedKeys.size).toBe(114)
  expect(requiredKeys).toHaveLength(112)
  expect(missingCharacter(generatedKeys.keys())).toEqual([])
  expect(missingCharacter(requiredKeys.slice(1))).toEqual(requiredKeys.slice(0, 1))
  expect(new Set(groups.flatMap(({sources}) => sources.map(({pack}) => pack))).size).toBe(99)
})

it('every publisher file is pinned by size and hash', () => {
  for (const {name, bytes, sha256: hash, path} of groups.flatMap(({sources}) => sources)) {
    expect(posix.basename(path), name).toBe(name)
    expect(bytes, name).toBeGreaterThan(0)
    expect(hash, name).toMatch(sha256)
  }
  expect(sourceHost).toMatch(/^https:/)
})

describe.each([
  ['dna', dna.inputs, dna.outputs],
  ['handles', handles.inputs, handles.outputs],
  ['rig', rig.inputs, rig.outputs],
  ['motion', motion.inputs, motion.outputs],
  ['surfaces', surfaces.inputs, surfaces.outputs],
  ['materials', [...materials.inputs, ...materials.direct], materials.outputs],
])('the %s recipe', (id, inputs, outputs) => {
  const group = Reflect.get(pins.groups, id) as {inputs: string[]; outputs: string[]}
  it('reads the pinned publisher files of its group', () => {
    const names = inputs.map(path => posix.basename(path))
    expect(names.toSorted()).toEqual(group.inputs.toSorted())
    expect(names.map(name => sourcePin(name).path)).toEqual(inputs)
  })
  it('makes the character files of its group', () => {
    expect(outputs.toSorted()).toEqual(group.outputs.toSorted())
    for (const key of outputs) expect(packFile(key).group, key).toBe('character')
  })
})

it('only the files listed as direct come straight from the source tree', () => {
  for (const path of [...materials.inputs, ...materials.direct])
    expect(!!sourcePin(posix.basename(path)).direct, path).toBe(materials.direct.includes(path))
})

it('the surfaces are all eye, makeup and head material files', () => {
  const expected = Object.keys(packFiles).filter(
    key => /^Runtime\/epic\/(eyes|head-material|makeup)\//.test(key) || key === 'Tables/portrait/head-textures.json',
  )
  expect(surfaces.outputs.toSorted()).toEqual(expected.toSorted())
})

it('every studio hairstyle has one source and one output', () => {
  const cuts = Object.keys(grooms)
  expect(pins.groups.grooms.inputs.toSorted()).toEqual(cuts.map(cut => cut + '.uasset').toSorted())
  expect(pins.groups.grooms.outputs.toSorted()).toEqual(cuts.map(cut => `Runtime/epic/grooms/${cut}.bin`).toSorted())
})

it('the body reader and the catalog pin one identical input', () => {
  const {bytes, sha256: hash} = sourcePin('body_model.dna')
  expect({bytes, sha256: hash}).toEqual(bodyInput)
  expect(characterPackages.maps).toMatchObject({sources: [], bytes: 0})
})

it('the decoders come from the release of the character files', () => {
  expect(decoder.manifestSha256).toBe(pins.manifestSha256)
  for (const [os, target] of [
    ['darwin', 'osx-arm64'],
    ['win32', 'win-x64'],
    ['linux', 'linux-x64'],
  ] as const) {
    const item = decoder.inputs[os]
    expect(item.path).toContain(`/${decoder.version}/runtimes/${target}/native/`)
    expect(item.sha256).toMatch(sha256)
    expect(item.offset + item.bytes).toBeLessThanOrEqual(item.expanded)
  }
})

/** The historical production records (character/provenance.json) against the live pins. */
describe('provenance', () => {
  const inputs: Readonly<Record<string, Pin & {kind: string; path: string; sha1: string}>> = provenance.inputs
  const outputs: Readonly<Record<string, {recipe: string; inputs: string[]; dependsOn?: string[]}>> = provenance.outputs

  it('is of the pinned revision and covers every character file', () => {
    expect(provenance.revision).toBe(pins.revision)
    expect(provenance.manifest.sha256).toBe(pins.manifestSha256)
    const keys = Object.keys(packFiles).filter(key => packFile(key).group === 'character')
    expect(Object.keys(outputs).toSorted()).toEqual(keys.toSorted())
    expect(keys.filter(key => key.endsWith('.wasm'))).toEqual([])
  })

  it('traces every output to known inputs, without a circle', () => {
    const seen = new Set<string>()
    const visit = (key: string, path: readonly string[]) => {
      expect(path, 'circular dependency').not.toContain(key)
      if (seen.has(key)) return
      seen.add(key)
      const row = outputs[key]
      if (!row) throw Error('Unknown output ' + key)
      expect(provenance.recipes, key).toHaveProperty([row.recipe])
      expect(row.inputs.length + (row.dependsOn?.length ?? 0), key).toBeGreaterThan(0)
      for (const dependency of row.dependsOn ?? []) visit(dependency, [...path, key])
    }
    for (const key of Object.keys(outputs)) visit(key, [])
    const used = new Set(Object.values(outputs).flatMap(row => row.inputs))
    expect([...used].toSorted()).toEqual(Object.keys(inputs).toSorted())
  })

  it('describes the inputs as they are pinned', () => {
    for (const [name, row] of Object.entries(inputs)) {
      expect(['source', 'gitdeps'], name).toContain(row.kind)
      expect(posix.basename(row.path), name).toBe(name)
      expect(posix.isAbsolute(row.path) || row.path.includes('\\') || row.path.split('/').includes('..')).toBe(false)
      expect(row.bytes, name).toBeGreaterThan(0)
      expect(row.sha256, name).toMatch(sha256)
      expect(row.sha1, name).toMatch(/^[a-f0-9]{40}$/)
      // New local readers can replace historical steps and omit their inputs.
      const pin = sourcePins[name]
      if (!pin) continue
      expect({path: row.path, bytes: row.bytes, sha256: row.sha256}, name).toEqual({
        path: pin.path,
        bytes: pin.bytes,
        sha256: pin.sha256,
      })
      if (row.kind === 'gitdeps') expect(row.sha1, name).toBe(pin.blob)
    }
  })
})
