import {solveDrape, packDrape} from '../clothing/drape.ts'
import {createTailored} from '../clothing/tailored.ts'
import {encode, decodeMotion} from '../clothing/nedo.ts'
import {requestBake} from '../clothing/bake-request.ts'
import {usesPulloverGrid} from '../clothing/definitions.ts'
import {supportsPullover, contactPanels} from '../clothing/pullover-contact.ts'
import type {
  PreviewInput,
  PreviewItem,
  PreviewStats,
  PreviewKey,
  PreviewLayout,
  PreviewMeshLayout,
  SweaterRequest,
} from '../types/motion.ts'
import type {BakeMessage} from '../types/wardrobe.ts'

// Dynamic can be requested before an automatic fit completes. In that case
// settle once, before creating the parallel sections. The input belongs to
// the worker, so this never changes the project or a manual bake.
export async function prepareSweater(
  {body, model, rebuild}: Pick<PreviewInput, 'body' | 'model' | 'rebuild'>,
  item: PreviewItem,
  progress: (fraction: number) => void,
): Promise<void> {
  const piece = createTailored(body, item)
  try {
    piece.update(model, item, 0)
    if (!piece.rest!.needed) return
    const job = piece.bakeInput!()
    const {positions} = await solveDrape(job.input, undefined, progress, rebuild)
    item.drape = packDrape(job, positions)
  } finally {
    piece.dispose()
  }
}

// Keep all 50 body and garment samples inside the local request limit.
// The character origin is at floor level. Center Y before quantization.
function trajectory(frames: Float32Array[]) {
  const size = frames[0].length
  const data = new Int16Array(size * frames.length)
  for (const [k, p] of frames.entries()) {
    if (p.length !== size) throw Error('Sweater layout changed during motion.')
    for (let i = 0; i < size; i++) {
      const value = Math.round((p[i] - (i % 3 === 1 ? 1 : 0)) * 20000)
      if (!Number.isFinite(value) || Math.abs(value) > 32767) throw Error('Sweater motion outside the fitting range.')
      data[k * size + i] = value
    }
  }
  return encode(data)
}

const panelGroups = (mesh: PreviewMeshLayout) =>
  mesh.groups.map(({start, count, materialIndex}) => ({start, count, name: mesh.regions[materialIndex!]}))

export function movingSupports(
  items: PreviewItem[],
  item: PreviewItem,
  samples: PreviewKey[],
  layouts: PreviewLayout[],
) {
  const supports: NonNullable<SweaterRequest['supports']> = []
  for (const layer of items.slice(items.indexOf(item) + 1).reverse()) {
    if (!supportsPullover(layer.type)) continue
    const slots = layouts.map(l => l.meshes.findIndex(m => m.id === layer.id))
    if (slots.includes(-1)) throw Error('Missing lower layer during motion.')
    const mesh = layouts[0].meshes[slots[0]]
    const panels = contactPanels(layer.type, mesh.index, panelGroups(mesh))
    const frames = samples.map(s => panels.sample(s.positions[6 + slots[s.id!]]))
    supports.push({indices: panels.indices, motion: trajectory(frames)})
  }
  return supports
}

export async function previewSweater(
  {body, rebuild, items}: Pick<PreviewInput, 'body' | 'rebuild' | 'items'>,
  item: PreviewItem,
  samples: PreviewKey[],
  layouts: PreviewLayout[],
  progress: (fraction: number) => void,
): Promise<PreviewStats> {
  const slots = layouts.map(l => l.meshes.findIndex(m => m.id === item.id))
  if (slots.includes(-1)) throw Error('Missing sweater mesh during motion.')
  const mesh = layouts[0].meshes[slots[0]]
  const poses = samples.map(s => s.positions[6 + slots[s.id!]])
  const input: SweaterRequest = {
    type: item.type,
    motion: trajectory(poses),
    indices: Array.from(mesh.index),
    groups: panelGroups(mesh),
    physical: Object.fromEntries(Object.entries(item.regions).map(([name, r]) => [name, r.physical])),
    body: trajectory(samples.map(s => s.positions[0].subarray(0, body.anchor.length))),
    bodyIndices: Array.from(body.triangles),
  }
  if (usesPulloverGrid(item.type)) {
    input.supports = movingSupports(items, item, samples, layouts)
    if (mesh.preSettled) input.preSettled = true
  }
  const stride = mesh.count * 3
  const {xyz, stats} = await requestBake(
    '/api/clothing/bake',
    input,
    undefined,
    progress,
    rebuild,
    (msg: BakeMessage) => {
      const xyz = decodeMotion(msg.result!)
      if (xyz.length !== poses.length * stride || !xyz.every(Number.isFinite))
        throw Error('Invalid sweater trajectory.')
      return {xyz, stats: msg.stats as PreviewStats}
    },
  )
  poses.forEach((p, i) => p.set(xyz.subarray(i * stride, (i + 1) * stride)))
  return stats
}
