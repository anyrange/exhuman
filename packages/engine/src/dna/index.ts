import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {BodyExportOptions, DNAInput, DNARoot, DNAVariant, HeadOptions, ImportedBody} from '../types/rig.ts'
// Offline body DNA assembly. All skin, pose and shape data are
// generated locally from the matching body rig. No upload or native bridge.
import {projectedState} from '../epic/projection.ts'
import {assembly} from './archive.ts'
import {Reader, assemble, directory, descriptor, writeDescriptor, fileBytes, requireDNA, equalBytes} from './format.ts'
import {readDefinition, writeDefinition, writeBehavior, checkBehavior} from './rig.ts'
import {writeGeometry, readGeometry} from './geometry.ts'
import {metadata, restore, displayName} from './state.ts'
import {createIdentity, retainNative, preservedLayers, exportedSkin} from './identity.ts'
import {fixedIdentity} from './compatibility.ts'
import {compatiblePosedRBF} from '../conform/custom/posed-rbf.ts'
import {readPosedBehavior} from './posed-rig.ts'

// Cheap routing check before loading either assembly archive. The actual
// importers still verify every layer, hierarchy and topology independently.
export async function sniffDNA(file: DNAInput): Promise<'face' | DNAVariant> {
  const bytes = await fileBytes(file)
  const {layers} = directory(bytes)
  const meshes = new Reader(layers.get('geom')!.payload)
  const count = meshes.u32()
  const first = new Reader(meshes.take(meshes.u32()))
  const n = first.u32()
  const variant =
    count === 50 && n === 24049
      ? 'face'
      : count === 4 && n === 54412
        ? 'combined'
        : count === 4 && n === 30455
          ? 'body'
          : null
  requireDNA(variant, 'Choose a matching MetaHuman body or face DNA file.')
  descriptor(layers.get('desc')!.payload, variant === 'face' ? 8 : 4)
  for (let axis = 0; axis < 3; axis++) {
    if (axis) first.expect(n, 'position')
    first.take(n * 4)
  }
  return variant
}

function requireBody(b: DNARoot | null | undefined): asserts b is EpicEngine {
  requireDNA(
    b?.engine === 'epic' && b.vertexCount === 54412 && b.jointNames?.length === 342 && b.parents?.[0] === -1,
    'Open the MetaHuman body editor to use DNA files.',
  )
}
export async function exportBodyDNA(
  b: DNARoot,
  m: EpicFrame,
  {variant = 'combined', name, state, includeMetadata = true}: BodyExportOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  requireBody(b)
  requireDNA(variant === 'body' || variant === 'combined', 'Select a combined or separate body mesh.')
  // Copy the mutable skin before any await. The viewport may change pose
  // or switch identities while the local assembly archive loads.
  const skin = m?.skin
  requireDNA(skin && m.restPositions && m.restJoints && m.restRotations, 'Export requires the neutral fit.')
  const native = preservedLayers(m, variant)
  const selected = exportedSkin(m, native)
  const snapshot = {
    ...m,
    skin: {offsets: selected.offsets.slice(), weights: selected.weights.slice(), jointIds: selected.jointIds.slice()},
  }
  const settings = state && structuredClone(state)
  const table = await assembly()
  const layers: Record<string, unknown> = {...table}
  if (native) for (const key of ['rbfb', 'rbfe', 'jbmd', 'twsw', 'mlbh'] as const) layers[key] = native[key]
  layers.defn = native?.defn ?? writeDefinition(b, snapshot, table[variant + 'Def'] as Uint8Array)
  layers.geom = native?.geom ?? writeGeometry(b, snapshot, table, variant)
  layers.bhvr =
    native?.bhvr ?? writeBehavior(table.bhvr as Uint8Array, snapshot.globals, snapshot.balancedShoulders ? b : null)
  const meta = includeMetadata ? await metadata(b, snapshot, settings, layers) : new Map<string, string>()
  layers.desc = writeDescriptor(table.desc as Uint8Array, displayName(name ?? settings?.name), meta)
  return assemble(table.parts, layers as Record<string, Uint8Array>)
}

export async function importBodyDNA(
  b: DNARoot,
  file: DNAInput,
  {headOptions}: {headOptions?: HeadOptions} = {},
): Promise<ImportedBody> {
  requireBody(b)
  const bytes = await fileBytes(file)
  const {version, layers} = directory(bytes)
  const desc = descriptor(layers.get('desc')!.payload)
  const table = await assembly()
  const fixed = layers.get('defn')!.payload.length === 19828 ? await fixedIdentity(layers, table) : null
  const rig = readDefinition(b, layers.get('defn')!.payload, table, fixed)
  const {variant} = rig
  let posed = false
  if (!fixed)
    for (const key of ['mlbh', 'rbfb', 'rbfe', 'jbmd', 'twsw']) {
      const layer = layers.get(key)
      requireDNA(layer?.revision === table.parts[key], 'Expected matching MetaHuman body solvers.')
      if (equalBytes(layer.payload, table[key] as Uint8Array)) continue
      requireDNA(
        variant === 'combined' && key === 'rbfb' && compatiblePosedRBF(layer.payload, table[key] as Uint8Array),
        'Expected matching MetaHuman body solvers.',
      )
      posed = true
    }
  if (!fixed) checkBehavior(layers.get('bhvr')!.payload, table.bhvr as Uint8Array)
  if (posed) rig.corrections = readPosedBehavior(layers, table)
  const meshes = readGeometry(layers.get('geom')!.payload, table, variant, fixed)
  const editor = await restore(b, desc, layers)
  if (editor.state?.head && !b.head && b.enableHead) {
    if (headOptions !== undefined || typeof window !== 'undefined') await b.enableHead(headOptions)
  }
  const info = {
    version,
    variant,
    fixed,
    ...(posed ? {posed} : {}),
    mesh: variant + '_lod0_mesh',
    vertices: meshes[0].positions.length / 3,
    joints: b.jointNames.length,
    lods: meshes.length,
    counts: meshes.map(m => m.positions.length / 3),
    database: desc.database,
    solvers: 72,
    hasState: !!editor.state,
  }
  const name = displayName(desc.name || file?.name?.replace(/\.dna$/i, ''))
  const scale = (editor.state?.scale as number | undefined) ?? 1
  const model = scale === 1 ? b : projectedState(b, {scale, floor: true, head: editor.state?.head})
  const identity = retainNative(
    {...createIdentity(model, rig, meshes[0], table, editor), fixed, scale},
    variant,
    layers,
  )
  return {name, info, ...identity}
}
