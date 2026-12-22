import {knitLength} from './preview-layout.ts'
import type {
  EncodedFrame,
  PreviewAttribute,
  PreviewKey,
  PreviewLayout,
  PreviewMeshEntry,
  PreviewMeshLayout,
} from '../types/motion.ts'

function describe({id, mesh}: PreviewMeshEntry): PreviewMeshLayout {
  const {geometry: g, renderOrder, castShadow} = mesh
  const attributes: Record<string, PreviewAttribute> = {}
  for (const [name, a] of Object.entries(g.attributes)) {
    if (name === 'position' || name === 'normal' || name === 'waleStrain' || name === 'knitMagnitude') continue
    attributes[name] = {array: a.array, itemSize: a.itemSize}
  }
  const waleIndices = g.userData?.waleIndices
  if (!!waleIndices !== !!g.attributes.waleStrain || !!waleIndices !== !!g.attributes.knitMagnitude)
    throw Error('Incomplete knit preview layout')
  // Preserve the actual material slots carrying a blended cloth dye.
  // A single continuous sheet can cross several garment regions.
  const dyed = attributes.color
    ? mesh.material.filter(m => m.vertexColors && m.color.getHex() === 0xffffff).map(m => m.name)
    : undefined
  const tearIds = mesh.knitShell?.tearRuns?.filter(r => r.pattern).map(r => r.id)
  return {
    id,
    renderOrder,
    castShadow,
    attributes,
    dyed,
    index: g.index.array,
    groups: g.groups,
    waleIndices,
    ...(mesh.userData?.preSettled ? {preSettled: true} : {}),
    ...(tearIds?.length ? {tearIds} : {}),
    regions: mesh.material.map(m => m.name),
    count: g.attributes.position.count,
  }
}

// The short standing loop fits in memory at full precision. Copy only
// changing channels. Everything else is shared for a given mesh layout.
export function encodePreview(): (
  frame: EncodedFrame,
  meshes: PreviewMeshEntry[],
  motion?: Float32Array,
) => PreviewKey {
  let patch: EncodedFrame['refinement'],
    layout: PreviewLayout,
    sources: {
      geometry: PreviewMeshEntry['mesh']['geometry']
      index: {version: number}
      version: number
      waleIndices: Uint32Array | undefined
    }[],
    width: number
  function changed({mesh, id}: PreviewMeshEntry, i: number): boolean {
    const {geometry: g} = mesh,
      s = sources[i]
    return (
      s.geometry !== g ||
      id !== layout.meshes[i].id ||
      s.index !== g.index ||
      s.version !== g.index.version ||
      s.waleIndices !== g.userData?.waleIndices
    )
  }
  return (frame, meshes, motion) => {
    const {head, refinement: r} = frame
    if (!layout || patch !== r || sources.length !== meshes.length || meshes.some(changed)) {
      patch = r
      sources = meshes.map(({mesh: {geometry: g}}) => ({
        geometry: g,
        index: g.index,
        version: g.index.version,
        waleIndices: g.userData?.waleIndices,
      }))
      layout = structuredClone({
        mask: r?.mask,
        weights: r?.weights.slice(0, r.base),
        meshes: meshes.map(describe),
      }) as PreviewLayout
      width = knitLength(layout)
    }
    const positions = [(r ?? frame).positions, head.anchor, head.teeth, head.eyeLeft, head.eyeRight, head.lashes]
    const strain: (Float32Array | undefined)[] = [],
      knit = width ? new Float32Array(width) : undefined
    let offset = 0
    for (let i = 0; i < sources.length; i++) {
      const a = sources[i].geometry.attributes
      positions.push(a.position.array)
      strain.push(a.strain?.array.slice())
      const {waleIndices, count} = layout.meshes[i]
      if (waleIndices) {
        knit!.set(a.knitMagnitude.array, offset)
        offset += count
        for (const id of waleIndices) knit![offset++] = a.waleStrain.array[id]
      }
    }
    return {
      layout,
      positions: positions.map(a => a.slice()),
      strain,
      knit,
      motion,
      pupil: frame.pupil,
      joints: frame.joints.slice(),
      rotations: frame.rotations.slice(),
      raw: head.raw.slice(),
      loads: frame.dynamics.loads.slice(),
    }
  }
}
