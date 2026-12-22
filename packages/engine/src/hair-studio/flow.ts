import {alignFlow} from './line-field.ts'
import {N, stride, guides, sampleFibers, region, smoothLongLocks} from './curves.ts'
import {smooth} from '../portrait/surface.ts'
import {groupTracks} from './locks/cluster.ts'
import type {GroomFit, GroupedFibers, RawGroom} from '../types/strands.ts'

export function followMesh(groom: RawGroom, fit: Pick<GroomFit, 'longLocks'>): GroupedFibers {
  const {fibers, renderLockId} = sampleFibers(groom)
  if (fit.longLocks) smoothLongLocks(fibers)
  alignFlow(fibers, N)
  return groupFibers(fibers, renderLockId)
}

// Choose one actual strand near each cluster centre as the editing guide.
// Keep every render path and its source label, including rare or short locks.
export function groupFibers(fibers: Float32Array, renderLockId: Int32Array | undefined): GroupedFibers {
  const ids = Uint16Array.from({length: fibers.length / stride}, (_, i) => i)
  const zones = Uint8Array.from(ids, i => region(fibers[i * stride + 15], fibers[i * stride + 17]))
  const holds = new Float32Array(ids.length)
  const {nodes} = groupTracks({out: fibers, ids, zones, holds, keys: ids, sourceLocks: renderLockId}, guides)
  const src = new Float32Array(nodes.length * stride),
    links = new Uint16Array(ids.length)
  for (let i = 0; i < nodes.length; i++) {
    const {rep, members} = nodes[i]
    src.set(fibers.subarray(rep * stride, (rep + 1) * stride), i * stride)
    for (const id of members) links[id] = i
  }
  const result: GroupedFibers = {src, links, fibers}
  if (renderLockId) {
    result.renderLockId = renderLockId
    result.guideLockId = Int32Array.from(nodes, (node: {rep: number}) => renderLockId[node.rep])
  }
  return result
}

// Estimate the portion supported by the head, weighting by length so a
// cloud of short flyaways cannot dominate a long, hanging style. This sets
// the initial slider only. The artist can still pin or release any region.
export function rootHold(paths: ArrayLike<number>): number {
  let total = 0,
    supported = 0
  for (let i = 0; i < paths.length; i += stride)
    for (let k = i + 3; k < i + stride; k += 3) {
      const x = paths[k],
        y = paths[k + 1],
        z = paths[k + 2]
      const length = Math.hypot(x - paths[k - 3], y - paths[k - 2], z - paths[k - 1])
      const radius = Math.hypot(x / 0.09, (z - 0.01) / 0.109)
      const support = smooth(-0.075, 0.015, y - 1.61) * (1 - smooth(1.1, 1.58, radius))
      total += length
      supported += support * length
    }
  return Math.round(100 * Math.max(0.4, Math.min(0.75, supported / (total || 1))))
}
