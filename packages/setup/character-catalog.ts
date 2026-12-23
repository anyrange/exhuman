// Publisher paths and file hashes only. Never accept a URL or path from the UI.
import pins from './character-pins.json' with {type: 'json'}
import {packFile, packFiles} from './pack-files.ts'
import {sourcePin} from './source-pins.ts'
import type {NamedSource, PinnedSource} from './types.ts'

interface Group {
  inputs: string[]
  outputs: string[]
  digest?: string
}

export interface CharacterPackage {
  readonly id: string
  readonly title: string
  readonly use: string
  readonly publisher: string
  readonly license: string
  readonly terms: string
  readonly url: string
  readonly sources: readonly NamedSource[]
  readonly outputs: readonly string[]
  /** What it downloads. */
  readonly bytes: number
  readonly revision: string
}

export const characterBase = '/api/exh/packages/character'
export const sourceHost = 'https://cdn.unrealengine.com/dependencies'
export const revision = pins.revision
/** Where a publisher file or its archive is. No project, tab, environment override or manifest supplies a URL. */
export function characterSourceUrl(item: Pick<PinnedSource, 'direct' | 'path' | 'remote' | 'pack'>) {
  if (item.direct) {
    if (!/^Engine\/[\w+./ -]+$/.test(item.path) || item.path.includes('..')) throw Error('Invalid source path.')
    return (
      'https://raw.githubusercontent.com/UnrealEngine/UnrealEngine/' +
      revision +
      '/' +
      item.path.split('/').map(encodeURIComponent).join('/')
    )
  }
  if (!/^UnrealEngine-\d+$/.test(item.remote ?? '') || !/^\w{40}$/.test(item.pack))
    throw Error('Invalid dependency pack.')
  return sourceHost + '/' + item.remote + '/' + item.pack
}

const labels: Record<string, [title: string, use: string]> = {
  body: ['Body model', 'Prepare the body mesh, bone weights and shape controls from body DNA.'],
  head: ['Face model', 'Build the neutral head, expressions and surface detail. Requires Python with NumPy.'],
  rig: ['Rig and fitting', 'Build skinning, dental and fitting data. Requires Python with NumPy.'],
  dna: ['DNA and posing', 'Prepare DNA templates and posing data. Requires Python with NumPy.'],
  maps: ['Skin shading', 'Bake occlusion and skin detail locally from the body model.'],
  handles: ['Sculpt handles', 'Prepare editor handles with Python, NumPy and a licensed local Oodle decoder.'],
  surfaces: [
    'Materials and makeup',
    'Convert eye, face and makeup textures. Requires Python and a licensed local Oodle decoder.',
  ],
  motion: ['Standing motion', 'Prepare motion and retargeting data with Python and NumPy.'],
  materials: ['Material settings', 'Compile palette, eye and material parameters. Requires Python.'],
  grooms: [
    'Studio hairstyles',
    'Convert Bob Straight and Short Casual. Requires the body model, Python and a licensed local Oodle decoder.',
  ],
}
export const generatedKeys = new Map<string, string>()
/** Setup groups in dependency order: the body model comes first. */
export const characterPackages: Record<string, CharacterPackage> = {}
for (const [id, [title, use]] of Object.entries(labels)) {
  const spec = (pins.groups as Record<string, Group>)[id]
  if (!spec) continue
  const sources = spec.inputs.map(name => ({name, ...sourcePin(name)}))
  const packs = new Map(sources.map(s => [s.pack, s.compressed]))
  for (const key of spec.outputs) {
    if (!Object.hasOwn(packFiles, key) || generatedKeys.has(key)) throw Error('Invalid character package output ' + key)
    generatedKeys.set(key, id)
  }
  characterPackages[id] = Object.freeze({
    id,
    title,
    use,
    publisher: 'Epic Games',
    license: 'Unreal Engine EULA · 5.9',
    terms: './licenses/Unreal-Engine.txt',
    url: sourceHost,
    sources,
    outputs: spec.outputs,
    bytes: [...packs.values()].reduce((a, b) => a + b, 0),
    revision: 'ue59-v2-' + id + '-' + (spec.digest ?? revision),
  })
}
Object.freeze(characterPackages)
export const managedFolder = 'character-5.9'

// Only the character data produced by setup is needed to open the editor.
// Prepared packs may also contain decorative previews.
export const requiredKeys = [...generatedKeys.keys()].filter(key => packFile(key).group === 'character')
export const missingCharacter = (present: Iterable<string>) => {
  const seen = new Set(present)
  return requiredKeys.filter(key => !seen.has(key))
}
